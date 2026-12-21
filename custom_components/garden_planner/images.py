"""Bounded raster previews; no external URLs, SVG, metadata or new dependencies."""

import base64
import binascii
import struct
import zlib

MAX_IMAGE_BYTES = 80 * 1024
MAX_IMAGE_EDGE = 512
MAX_PHOTO_BYTES = 2 * 1024 * 1024
MAX_PHOTO_EDGE = 2048
MAX_PRUNING_BYTES = 768 * 1024
MAX_PRUNING_EDGE = 2048
PREFIX = "data:image/png;base64,"
SIGNATURE = b"\x89PNG\r\n\x1a\n"


def validate_image(value: object, *, photo: bool = False, pruning: bool = False) -> str:
    """Validate a small noninterlaced RGB/RGBA PNG and strip ancillary metadata.

    PNG layout: https://www.w3.org/TR/png/ . Only bounded canvas previews are
    accepted. Decompression is capped by dimensions before allocating pixels.
    """
    max_bytes = (
        MAX_PRUNING_BYTES if pruning else MAX_PHOTO_BYTES if photo else MAX_IMAGE_BYTES
    )
    max_edge = (
        MAX_PRUNING_EDGE if pruning else MAX_PHOTO_EDGE if photo else MAX_IMAGE_EDGE
    )
    if not isinstance(value, str) or not value.startswith(PREFIX):
        raise ValueError("Expected a PNG preview.")
    if len(value) > len(PREFIX) + ((max_bytes + 2) // 3) * 4:
        raise ValueError(f"Image preview exceeds {max_bytes // 1024} KiB.")
    try:
        raw = base64.b64decode(value[len(PREFIX) :], validate=True)
    except (ValueError, binascii.Error) as err:
        raise ValueError("Invalid image encoding.") from err
    if len(raw) > max_bytes or not raw.startswith(SIGNATURE):
        raise ValueError("Invalid PNG preview.")
    offset = 8
    header = b""
    pixels = bytearray()
    ended = False
    data_ended = False
    while offset < len(raw):
        if offset + 12 > len(raw):
            raise ValueError("Truncated PNG.")
        size = int.from_bytes(raw[offset : offset + 4])
        kind = raw[offset + 4 : offset + 8]
        stop = offset + 12 + size
        if stop > len(raw):
            raise ValueError("Truncated PNG chunk.")
        content = raw[offset + 8 : stop - 4]
        if zlib.crc32(kind + content) != int.from_bytes(raw[stop - 4 : stop]):
            raise ValueError("Invalid PNG checksum.")
        if offset == 8 and kind != b"IHDR":
            raise ValueError("Missing PNG header.")
        if kind == b"IHDR":
            if header or size != 13:
                raise ValueError("Invalid PNG header.")
            header = content
        elif kind == b"IDAT":
            if data_ended:
                raise ValueError("Noncontiguous image data.")
            pixels.extend(content)
        elif kind == b"IEND":
            if size or stop != len(raw):
                raise ValueError("Invalid PNG ending.")
            ended = True
        else:
            if kind in {b"acTL", b"fcTL", b"fdAT"} or not kind[0] & 32:
                raise ValueError("Unsupported PNG chunk.")
            if pixels:
                data_ended = True
        offset = stop
    if not header or not pixels or not ended:
        raise ValueError("Incomplete PNG.")
    width, height, depth, color, compression, filtering, interlace = struct.unpack(
        ">IIBBBBB", header
    )
    if not (1 <= width <= max_edge and 1 <= height <= max_edge):
        raise ValueError("Image dimensions exceed preview limits.")
    if depth != 8 or color not in {2, 6} or any((compression, filtering, interlace)):
        raise ValueError("Expected an 8-bit RGB/RGBA canvas preview.")
    stride = width * (3 if color == 2 else 4) + 1
    expected = height * stride
    try:
        decoder = zlib.decompressobj()
        decoded = decoder.decompress(bytes(pixels), expected + 1)
    except zlib.error as err:
        raise ValueError("Invalid PNG pixels.") from err
    if (
        len(decoded) != expected
        or not decoder.eof
        or decoder.unused_data
        or decoder.unconsumed_tail
        or any(decoded[i] > 4 for i in range(0, expected, stride))
    ):
        raise ValueError("Invalid PNG pixel layout.")

    def chunk(kind: bytes, content: bytes) -> bytes:
        return (
            len(content).to_bytes(4)
            + kind
            + content
            + zlib.crc32(kind + content).to_bytes(4)
        )

    clean = (
        SIGNATURE
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", bytes(pixels))
        + chunk(b"IEND", b"")
    )
    return PREFIX + base64.b64encode(clean).decode("ascii")


# New original images are preserved byte for byte. The legacy PNG validator above
# remains available for checking historical bounded previews.
MAX_ORIGINAL_BYTES = 10 * 1024 * 1024
MAX_ORIGINAL_PIXELS = 40_000_000
ORIGINAL_TYPES = {"jpeg": "JPEG", "png": "PNG", "webp": "WEBP"}


def original_parts(value: object) -> tuple[str, bytes]:
    """Decode only recognized, bounded raster data URLs and verify their content."""
    import io

    from PIL import Image, UnidentifiedImageError

    if not isinstance(value, str):
        raise ValueError("Expected an original image.")
    prefix, separator, encoded = value.partition(",")
    kind = prefix.removeprefix("data:image/").removesuffix(";base64")
    if (
        not separator
        or kind not in ORIGINAL_TYPES
        or prefix != f"data:image/{kind};base64"
    ):
        raise ValueError("Expected a JPEG, PNG or WebP image.")
    if len(encoded) > ((MAX_ORIGINAL_BYTES + 2) // 3) * 4:
        raise ValueError("Image exceeds 10 MiB.")
    try:
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > MAX_ORIGINAL_BYTES:
            raise ValueError("Image exceeds 10 MiB.")
        with Image.open(io.BytesIO(raw)) as image:
            if (
                image.format != ORIGINAL_TYPES[kind]
                or image.width * image.height > MAX_ORIGINAL_PIXELS
                or getattr(image, "n_frames", 1) != 1
            ):
                raise ValueError("Unsupported image format or dimensions.")
            image.verify()
        with Image.open(io.BytesIO(raw)) as image:
            image.load()
    except (
        OSError,
        ValueError,
        UnidentifiedImageError,
        Image.DecompressionBombError,
    ) as err:
        raise ValueError(
            "Invalid image data or dimensions (maximum 40 megapixels)."
        ) from err
    return kind, raw


def validate_original(value: object) -> str:
    """Validate original images or an internal content-addressed image reference."""
    import re

    if isinstance(value, str) and re.fullmatch(
        r"gp-image:[0-9a-f]{64}\.(?:jpeg|png|webp)", value
    ):
        return value
    original_parts(value)
    assert isinstance(value, str)
    return value
