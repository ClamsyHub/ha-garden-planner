"""Private content-addressed original images and portable image references."""

import base64
import hashlib
import os
import re
import tempfile
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from .images import MAX_ORIGINAL_BYTES, original_parts
from .models import StorageError, ValidationError

MAX_ARCHIVE_BYTES = 4 * 1024**3
MAX_ARCHIVE_METADATA = 64 * 1024**2
REFERENCE = re.compile(r"gp-image:([0-9a-f]{64}\.(?:jpeg|png|webp))\Z")


def transform_images(data: Any, transform: Callable[[str], str]) -> Any:
    """Visit image fields, including historical cultivation snapshots."""
    if isinstance(data, dict):
        return {
            key: (
                transform(value)
                if key == "image_data" and isinstance(value, str)
                else [
                    transform(image) if isinstance(image, str) else image
                    for image in value
                ]
                if key == "pruning_images" and isinstance(value, list)
                else transform_images(value, transform)
            )
            for key, value in data.items()
        }
    if isinstance(data, list):
        return [transform_images(value, transform) for value in data]
    return data


def without_images(value: Any) -> Any:
    """Remove original and historical image fields without resolving files."""
    if isinstance(value, dict):
        return {
            key: without_images(child)
            for key, child in value.items()
            if key not in {"image_data", "pruning_images"}
        }
    if isinstance(value, list):
        return [without_images(child) for child in value]
    return value


def preserve_images(incoming: Any, current: Any) -> Any:
    """Reattach local images to matching records in expressly image-free merges."""
    if isinstance(incoming, (dict, list)) and without_images(
        incoming
    ) == without_images(current):
        return current
    if isinstance(incoming, dict) and isinstance(current, dict):
        result = {
            key: preserve_images(value, current.get(key))
            for key, value in incoming.items()
        }
        if "image_data" in current and "image_data" not in result:
            result["image_data"] = current["image_data"]
        if (
            "pruning_images" in current
            and "pruning_images" not in result
            and result.get("activity") == "prune"
        ):
            result["pruning_images"] = current["pruning_images"]
        return result
    if isinstance(incoming, list) and isinstance(current, list):
        # Historical windows can move or disappear; only reattach to identical
        # image-free entries, never by position alone.
        items: list[Any] = []
        for value in incoming:
            if not isinstance(value, dict):
                items.append(value)
                continue
            matches = [
                old for old in current if without_images(old) == without_images(value)
            ]
            items.append(
                preserve_images(value, matches[0]) if len(matches) == 1 else value
            )
        return items
    return incoming


def references(data: Any) -> set[str]:
    found: set[str] = set()

    def collect(value: str) -> str:
        if match := REFERENCE.fullmatch(value):
            found.add(match[1])
        return value

    transform_images(data, collect)
    return found


class ImageStore:
    def __init__(self, directory: Path) -> None:
        self.directory = directory

    def path(self, reference: str) -> Path:
        match = REFERENCE.fullmatch(reference)
        if match is None:
            raise ValidationError("Invalid image reference.")
        path = self.directory / match[1]
        if not path.is_file() or path.is_symlink():
            raise StorageError("Stored image is missing.")
        return path

    def put(self, value: str) -> str:
        if not isinstance(value, str):
            raise ValidationError("Expected an original image.")
        if REFERENCE.fullmatch(value):
            self.path(value)
            return value
        try:
            kind, raw = original_parts(value)
        except ValueError as err:
            raise ValidationError(str(err)) from err
        name = f"{hashlib.sha256(raw).hexdigest()}.{kind}"
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = self.directory / name
        if path.exists():
            if path.is_symlink() or path.read_bytes() != raw:
                raise StorageError("Stored image checksum mismatch.")
            os.utime(path, None)
            return "gp-image:" + name
        temporary: str | None = None
        try:
            with tempfile.NamedTemporaryFile(
                dir=self.directory, delete=False
            ) as handle:
                temporary = handle.name
                handle.write(raw)
                handle.flush()
                os.fsync(handle.fileno())
            if Path(temporary).read_bytes() != raw:
                raise StorageError("Stored image checksum mismatch.")
            os.replace(temporary, path)
            temporary = None
            descriptor = os.open(self.directory, os.O_RDONLY)
            try:
                os.fsync(descriptor)
            finally:
                os.close(descriptor)
        finally:
            if temporary:
                Path(temporary).unlink(missing_ok=True)
        return "gp-image:" + name

    def get(self, value: str) -> str:
        if not REFERENCE.fullmatch(value):
            return value
        path = self.path(value)
        with path.open("rb") as handle:
            raw = handle.read(MAX_ORIGINAL_BYTES + 1)
        if (
            len(raw) > MAX_ORIGINAL_BYTES
            or hashlib.sha256(raw).hexdigest() != path.stem
        ):
            raise StorageError("Stored image checksum mismatch.")
        return f"data:image/{path.suffix[1:]};base64," + base64.b64encode(raw).decode(
            "ascii"
        )

    def names(self) -> Iterator[Path]:
        if self.directory.exists():
            yield from (
                path
                for path in self.directory.iterdir()
                if REFERENCE.fullmatch("gp-image:" + path.name)
                and not path.is_symlink()
            )

    def collect(self, used: set[str], removed: set[str] | None = None) -> None:
        """Remove deleted originals and stale uncommitted uploads; never live images."""
        cutoff = time.time() - 3600
        for path in self.names():
            if path.name not in used and (
                path.name in (removed or set()) or path.stat().st_mtime < cutoff
            ):
                path.unlink(missing_ok=True)
                from .thumbnails import preview_cache_name

                (
                    self.directory.parent / "thumbnails" / preview_cache_name(path.stem)
                ).unlink(missing_ok=True)
