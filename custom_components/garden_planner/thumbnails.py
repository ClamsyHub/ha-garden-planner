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


def preview(source: str, directory: Path) -> str:
    """Generate once per image content, including existing photos."""
    from PIL import Image, UnidentifiedImageError

    if not source.startswith("data:image/png;base64,") or len(source) > 3 * 1024 * 1024:
        raise ValidationError("Image is not available for a preview.")
    digest = hashlib.sha256(("preview-v1-640-webp85:" + source).encode()).hexdigest()
    target = directory / (digest + ".webp")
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
        raw = base64.b64decode(source.split(",", 1)[1], validate=True)
        with Image.open(io.BytesIO(raw)) as original:
            if (
                original.format != "PNG"
                or not 1 <= min(original.size) <= max(original.size) <= 2048
            ):
                raise ValueError("Invalid image dimensions.")
            image = original.convert("RGBA")
        image.thumbnail((640, 640), Image.Resampling.LANCZOS)
        output = io.BytesIO()
        for quality in (85, 72, 60):
            output.seek(0)
            output.truncate()
            image.save(output, format="WEBP", quality=quality, method=4)
            if output.tell() <= MAX_BYTES:
                break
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
