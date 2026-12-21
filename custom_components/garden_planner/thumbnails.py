"""Derived, bounded WebP previews; originals and shared records stay unchanged.

Pillow is provided by Home Assistant itself. This runs only in the DB executor.
"""

import base64
import hashlib
import io
import os
import tempfile
from pathlib import Path

from .models import ValidationError

PREFIX = "data:image/webp;base64,"
MAX_BYTES = 96 * 1024
CACHE_BYTES = 64 * 1024 * 1024


def preview_cache_name(digest: str) -> str:
    return f"v3-{digest}.webp"


def preview(source: str | Path, directory: Path) -> str:
    """Use the content-addressed cache without reading full originals on a hit."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    raw: bytes | None = None
    if isinstance(source, Path):
        digest = source.stem
    else:
        if (
            not source.startswith(
                (
                    "data:image/png;base64,",
                    "data:image/jpeg;base64,",
                    "data:image/webp;base64,",
                )
            )
            or len(source) > 14 * 1024 * 1024
        ):
            raise ValidationError("Image is not available for a preview.")
        try:
            raw = base64.b64decode(source.split(",", 1)[1], validate=True)
        except ValueError as err:
            raise ValidationError("Image preview could not be generated.") from err
        digest = hashlib.sha256(raw).hexdigest()
    target = directory / preview_cache_name(digest)
    try:
        with target.open("rb") as handle:
            cached = handle.read(MAX_BYTES + 1)
        if (
            12 <= len(cached) <= MAX_BYTES
            and cached.startswith(b"RIFF")
            and cached[8:12] == b"WEBP"
            and int.from_bytes(cached[4:8], "little") + 8 == len(cached)
        ):
            os.utime(target, None)
            return PREFIX + base64.b64encode(cached).decode()
    except OSError:
        pass
    try:
        if raw is None:
            assert isinstance(source, Path)
            with source.open("rb") as handle:
                raw = handle.read(10 * 1024 * 1024 + 1)
            if len(raw) > 10 * 1024 * 1024 or hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError("Original image checksum mismatch.")
        with Image.open(io.BytesIO(raw)) as original:
            if (
                original.format not in {"PNG", "JPEG", "WEBP"}
                or original.width * original.height > 40_000_000
            ):
                raise ValueError("Invalid image dimensions.")
            image = ImageOps.exif_transpose(original).convert("RGBA")
        image.thumbnail((640, 640), Image.Resampling.LANCZOS)
        output = io.BytesIO()
        for quality in (85, 72, 60):
            output.seek(0)
            output.truncate()
            image.save(output, format="WEBP", quality=quality, method=4)
            if output.tell() <= MAX_BYTES:
                break
        data = output.getvalue()
        while len(data) > MAX_BYTES and max(image.size) > 64:
            image.thumbnail((max(image.size) * 3 // 4,) * 2, Image.Resampling.LANCZOS)
            output.seek(0)
            output.truncate()
            image.save(output, format="WEBP", quality=60, method=4)
            data = output.getvalue()
        if len(data) > MAX_BYTES:
            raise ValueError("Preview is too large.")
    except (
        ValueError,
        OSError,
        UnidentifiedImageError,
        Image.DecompressionBombError,
    ) as error:
        raise ValidationError("Image preview could not be generated.") from error
    temporary: str | None = None
    try:
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        files = sorted(directory.glob("*.webp"), key=lambda path: path.stat().st_mtime)
        size = sum(path.stat().st_size for path in files)
        for path in files:
            if size + len(data) <= CACHE_BYTES:
                break
            size -= path.stat().st_size
            path.unlink()
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as handle:
            temporary = handle.name
            handle.write(data)
        os.replace(temporary, target)
        temporary = None
    except OSError:
        pass  # A read-only/full preview cache must not prevent image display.
    finally:
        if temporary:
            Path(temporary).unlink(missing_ok=True)
    return PREFIX + base64.b64encode(data).decode()
