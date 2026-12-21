"""Original file persistence, migration, deduplication and portable exchange."""

import base64
import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image

from custom_components.garden_planner.models import ValidationError
from custom_components.garden_planner.storage.database import Database, encode


def photo(kind: str = "JPEG") -> tuple[str, bytes]:
    out = io.BytesIO()
    Image.new("RGB", (3000, 1500), (12, 144, 102)).save(out, kind, dpi=(300, 300))
    raw = out.getvalue()
    return f"data:image/{kind.lower()};base64," + base64.b64encode(raw).decode(), raw


class OriginalImages(unittest.TestCase):
    def test_original_preserved_migration_backup_and_archive(self) -> None:
        data, raw = photo()
        with (
            tempfile.TemporaryDirectory() as directory,
            tempfile.TemporaryDirectory() as new_directory,
        ):
            db = Database(Path(directory))
            target = Database(Path(new_directory))
            db.open()
            target.open()
            try:
                plant = db.create("plants", {"name": "Photo", "image_data": data})
                rid = plant["id"]
                disk = list(db.images.names())
                self.assertEqual(len(disk), 1)
                self.assertEqual(disk[0].read_bytes(), raw)
                self.assertEqual(db.original_image("plants", rid)["image_data"], data)
                self.assertEqual(db.snapshot()["plants"][0]["image_present"], True)
                self.assertNotIn("image_data", db.snapshot()["plants"][0]["data"])
                thumb = db.thumbnail("plants", rid)["image_data"]
                with Image.open(
                    io.BytesIO(base64.b64decode(thumb.split(",")[1]))
                ) as image:
                    self.assertLessEqual(max(image.size), 640)
                # Simulate the version-six database where the photo was in SQLite.
                db.db.execute(
                    "UPDATE plants SET data=? WHERE id=?", (encode(plant["data"]), rid)
                )
                db.db.execute("PRAGMA user_version=6")
                db.db.execute("DELETE FROM schema_migrations WHERE version=7")
                db.close()
                disk[0].unlink()
                db.open()
                stored = json.loads(
                    db.db.execute(
                        "SELECT data FROM plants WHERE id=?", (rid,)
                    ).fetchone()[0]
                )
                self.assertTrue(stored["image_data"].startswith("gp-image:"))
                self.assertEqual(db.get("plants", rid)["data"]["image_data"], data)
                self.assertTrue(
                    any(
                        name.startswith("before-migration-")
                        for name in db.list_backups()
                    )
                )
                backup = db.backup()
                with db.export_archive() as archive:
                    digest = hashlib.sha256(archive.read()).hexdigest()
                    archive.seek(0)
                    with zipfile.ZipFile(archive) as zipped:
                        self.assertEqual(zipped.read("images/" + disk[0].name), raw)
                    plan = target.preview_uploaded_json(
                        archive, "replace", digest, lambda *_: None, archive=True
                    )
                    target.apply_uploaded_json(
                        archive,
                        "replace",
                        digest,
                        plan["token"],
                        lambda *_: None,
                        archive=True,
                    )
                self.assertEqual(
                    target.original_image("plants", rid)["image_data"], data
                )
                db.update("plants", rid, {"image_data": None}, plant["revision"])
                self.assertFalse(disk[0].exists())
                plan = db.preview_restore(backup)
                db.restore(backup, plan["token"])
                self.assertEqual(db.original_image("plants", rid)["image_data"], data)
            finally:
                db.close()
                target.close()

    def test_image_free_exports_merge_and_replace(self) -> None:
        from custom_components.garden_planner.exchange import export_csv, import_csv

        data, _ = photo()
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            try:
                plant = db.create("plants", {"name": "Photo", "image_data": data})
                rid = plant["id"]
                culture = db.create(
                    "cultivations",
                    {"plant_id": rid, "date": "2026-03-01", "method": "indoors"},
                )
                journal = db.create(
                    "cultivation_journal",
                    {
                        "cultivation_id": culture["id"],
                        "date": "2026-03-02",
                        "entry_kind": "observation",
                        "image_data": data,
                    },
                )
                self.assertEqual(
                    db.export_data()["tables"]["plants"][0]["data"]["image_data"], data
                )
                payload = db.export_data(False)
                self.assertFalse(payload["images_included"])
                self.assertNotIn("image_data", payload["tables"]["plants"][0]["data"])
                self.assertEqual(payload["tables"]["cultivation_journal"], [])
                self.assertEqual(import_csv(export_csv(payload)), payload)
                plan = db.preview_import(payload)
                self.assertEqual(plan["conflicts"], [])
                db.import_data(payload, plan["token"])
                self.assertEqual(db.original_image("plants", rid)["image_data"], data)
                self.assertEqual(
                    db.get("cultivation_journal", journal["id"])["data"]["image_data"],
                    data,
                )
                payload["tables"]["plants"][0]["data"]["name"] = "Renamed"
                plan = db.preview_import(payload)
                self.assertEqual(len(plan["conflicts"]), 1)
                decisions = {f"plants/{rid}": "incoming"}
                resolved = db.preview_import(
                    payload, resolutions=decisions, previous_token=plan["token"]
                )
                db.import_data(payload, resolved["token"], resolutions=decisions)
                self.assertEqual(db.get("plants", rid)["data"]["name"], "Renamed")
                self.assertEqual(db.original_image("plants", rid)["image_data"], data)
                replace = db.preview_import(payload, "replace")
                self.assertFalse(replace["images_included"])
                db.import_data(payload, replace["token"], "replace")
                self.assertNotIn("image_data", db.get("plants", rid)["data"])
                self.assertEqual(db.list_records("cultivation_journal"), [])
            finally:
                db.close()

    def test_shared_blob_and_invalid_reference(self) -> None:
        data, _ = photo("WEBP")
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            try:
                first = db.create("plants", {"name": "First", "image_data": data})
                second = db.create("plants", {"name": "Second", "image_data": data})
                self.assertEqual(len(list(db.images.names())), 1)
                db.delete("plants", first["id"], first["revision"], confirm=True)
                self.assertEqual(
                    db.original_image("plants", second["id"])["image_data"], data
                )
                db.delete("plants", second["id"], second["revision"], confirm=True)
                self.assertEqual(list(db.images.names()), [])
                with self.assertRaises(ValidationError):
                    db.create(
                        "plants",
                        {"name": "Invalid", "image_data": "data:image/svg+xml,<svg/>"},
                    )
            finally:
                db.close()
