"""Real HA Pillow produces small derived previews without altering originals."""

import base64
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from custom_components.garden_planner.models import NotFoundError, ValidationError
from custom_components.garden_planner.storage import Database
from custom_components.garden_planner.thumbnails import MAX_BYTES, preview


def photo(color: str = "green") -> str:
    output = io.BytesIO()
    Image.new("RGB", (1600, 1000), color).save(output, format="PNG")
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode()


class ThumbnailTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.db = Database(self.directory)
        self.db.open()
        self.addCleanup(self.db.close)

    def test_existing_originals_derive_once_and_survive_cache_removal(self) -> None:
        original = photo()
        plant = self.db.create("plants", {"name": "Photo", "image_data": original})
        data = self.db.thumbnail("plants", plant["id"])
        raw = base64.b64decode(data["image_data"].split(",")[1])
        with Image.open(io.BytesIO(raw)) as image:
            self.assertEqual(image.size, (640, 400))
            self.assertEqual(image.format, "WEBP")
        self.assertLessEqual(len(raw), MAX_BYTES)
        self.assertEqual(self.db.get("plants", plant["id"]), plant)
        self.assertEqual(self.db.export_data()["tables"]["plants"], [plant])
        with patch("PIL.Image.open", side_effect=AssertionError("Must use disk cache")):
            self.assertEqual(self.db.thumbnail("plants", plant["id"]), data)
        changed = self.db.update(
            "plants", plant["id"], {"image_data": photo("red")}, plant["revision"]
        )
        self.assertNotEqual(
            self.db.thumbnail("plants", plant["id"])["image_data"], data["image_data"]
        )
        self.assertEqual(self.db.get("plants", plant["id"]), changed)
        for path in (self.directory / "thumbnails").glob("*.webp"):
            path.unlink()
        self.assertEqual(
            self.db.thumbnail("plants", plant["id"])["image_data"],
            self.db.thumbnail("plants", plant["id"])["image_data"],
        )

    def test_pruning_index_and_rejected_requests(self) -> None:
        plant = self.db.create("plants", {"name": "Pruning"})
        window = self.db.create(
            "growing_windows",
            {
                "plant_id": plant["id"],
                "activity": "prune",
                "environment": "outdoors",
                "start_month": 1,
                "start_day": 1,
                "end_month": 2,
                "end_day": 28,
                "pruning_images": [photo(), photo("red")],
            },
        )
        self.assertNotEqual(
            self.db.thumbnail("growing_windows", window["id"], 0),
            self.db.thumbnail("growing_windows", window["id"], 1),
        )
        for table, index in [
            ("plants", 1),
            ("growing_windows", -1),
            ("growing_windows", True),
            ("growing_windows", 3),
            ("tasks", 0),
        ]:
            with self.assertRaises(ValidationError):
                self.db.thumbnail(table, plant["id"], index)
        with self.assertRaises(NotFoundError):
            self.db.thumbnail("plants", plant["id"])
        with self.assertRaises(NotFoundError):
            self.db.thumbnail("growing_windows", window["id"], 2)
        with self.assertRaises(ValidationError):
            preview("https://example.invalid/photo.png", self.directory / "thumbnails")

    def test_cache_size_is_bounded_and_unwritable_cache_is_optional(self) -> None:
        cache = self.directory / "thumbnails"
        cache.mkdir()
        (cache / "stale.webp").write_bytes(b"old" * 1000)
        with patch("custom_components.garden_planner.thumbnails.CACHE_BYTES", 2500):
            result = preview(photo(), cache)
        self.assertFalse((cache / "stale.webp").exists())
        self.assertLess(sum(p.stat().st_size for p in cache.glob("*.webp")), 2500)
        blocked = self.directory / "not-a-directory"
        blocked.write_text("blocked")
        self.assertEqual(preview(photo(), blocked), result)
