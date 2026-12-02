"""Pruning image limits, activity restrictions, persistence and exchange."""

import tempfile
import unittest
from pathlib import Path

from custom_components.garden_planner.exchange import export_csv, import_csv
from custom_components.garden_planner.models import ValidationError
from custom_components.garden_planner.storage.database import Database
from tests.test_images import png


class PruningImageTests(unittest.TestCase):
    def test_roundtrip_lazy_lists_and_activity_change(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            plant = db.create("plants", {"name": "Pruning test"})
            data = dict(
                plant_id=plant["id"],
                activity="prune",
                environment="outdoors",
                start_month=1,
                start_day=15,
                end_month=2,
                end_day=28,
                pruning_images=[png(metadata=True)] * 3,
            )
            window = db.create("growing_windows", data)
            window_id = window["id"]
            self.assertEqual(len(window["data"]["pruning_images"]), 3)
            listed = db.list_records("growing_windows", include_images=False)[0]
            self.assertNotIn("pruning_images", listed["data"])
            self.assertEqual(listed["pruning_image_count"], 3)
            export = db.export_data()
            self.assertEqual(import_csv(export_csv(export))["tables"], export["tables"])
            with self.assertRaises(ValidationError):
                db.update(
                    "growing_windows",
                    window_id,
                    {"activity": "care"},
                    window["revision"],
                )
            db.close()
            db.open()
            window = db.get("growing_windows", window_id)
            self.assertEqual(len(window["data"]["pruning_images"]), 3)
            window = db.update(
                "growing_windows", window_id, {"pruning_images": []}, window["revision"]
            )
            self.assertEqual(window["data"]["pruning_images"], [])
            db.update(
                "growing_windows", window_id, {"activity": "care"}, window["revision"]
            )
            db.close()

    def test_rejects_bad_images_and_other_activities(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            plant = db.create("plants", {"name": "Limit test"})
            data = dict(
                plant_id=plant["id"],
                activity="prune",
                environment="outdoors",
                start_month=1,
                start_day=1,
                end_month=2,
                end_day=1,
            )
            for images in ([png()] * 4, ["https://example.com/image.png"], "invalid"):
                with self.assertRaises(ValidationError):
                    db.create("growing_windows", dict(data, pruning_images=images))
            for activity in ("care", "direct", "harvest", "fertilize"):
                with self.assertRaises(ValidationError):
                    db.create(
                        "growing_windows",
                        dict(data, activity=activity, pruning_images=[png()]),
                    )
            db.close()
