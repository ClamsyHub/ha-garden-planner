"""Shared categories retain stable assignments and reject unsafe deletions."""

import copy
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from custom_components.garden_planner.models import (
    CategoryInUseError,
    ConflictError,
    ValidationError,
)
from custom_components.garden_planner.storage import Database
from custom_components.garden_planner.storage.schema import MIGRATIONS


class CategoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Database(Path(self.temp.name))
        self.db.open()
        self.addCleanup(self.db.close)

    def test_create_rename_assign_delete_and_stale_clients(self) -> None:
        category = self.db.create("plant_categories", {"name": "Beerenobst"})
        value = category["data"]["category_value"]
        plant = self.db.create(
            "plants", {"name": "Josta", "category": value, "archived": True}
        )
        renamed = self.db.update(
            "plant_categories", category["id"], {"name": "Beeren & Sträucher"}, 1
        )
        self.assertEqual(self.db.get("plants", plant["id"]), plant)
        self.assertEqual(renamed["data"]["category_value"], value)
        with self.assertRaises(CategoryInUseError) as caught:
            self.db.delete("plant_categories", category["id"], 2, confirm=True)
        self.assertIn("Josta", caught.exception.plants)
        with self.assertRaises(ConflictError):
            self.db.update("plant_categories", category["id"], {"name": "Stale"}, 1)
        self.db.update("plants", plant["id"], {"category": "fruit"}, 1)
        self.db.delete("plant_categories", category["id"], 2, confirm=True)
        with self.assertRaises(ValidationError):
            self.db.create("plants", {"name": "Stale assignment", "category": value})
        self.db.close()
        self.db.open()
        self.assertFalse(
            any(
                c["id"] == category["id"]
                for c in self.db.list_records("plant_categories")
            )
        )

    def test_deleted_default_does_not_return_after_restart(self) -> None:
        category = self.db.get("plant_categories", "flowers")
        self.db.delete("plant_categories", category["id"], 1, confirm=True)
        self.db.close()
        self.db.open()
        self.assertNotIn(
            "flowers",
            [
                c["data"]["category_value"]
                for c in self.db.list_records("plant_categories")
            ],
        )
        with self.assertRaises(ValidationError):
            self.db.create("plants", {"name": "Old client", "category": "flowers"})

    def test_names_and_values_are_validated(self) -> None:
        cat = self.db.create("plant_categories", {"name": "Rosen"})
        for name in ("", "  ", None, 1, "x" * 201, " rosen ", "Gemüse", "VEGETABLES"):
            with self.assertRaises(ValidationError):
                self.db.create("plant_categories", {"name": name})
        for patch_data in ({"name": None}, {"category_value": "changed"}):
            with self.assertRaises(ValidationError):
                self.db.update("plant_categories", cat["id"], patch_data, 1)

    def test_export_import_preserves_empty_categories_and_labels(self) -> None:
        category = self.db.create("plant_categories", {"name": "Für nächstes Jahr"})
        payload = self.db.export_data()
        target = Database(Path(self.temp.name) / "target")
        target.open()
        self.addCleanup(target.close)
        plan = target.preview_import(payload)
        target.import_data(payload, plan["token"])
        self.assertEqual(target.get("plant_categories", category["id"]), category)
        broken = copy.deepcopy(payload)
        broken["tables"]["plants"].append(
            self.db.create(
                "plants",
                {"name": "Rosa", "category": category["data"]["category_value"]},
            )
        )
        broken["tables"]["plant_categories"] = [
            c for c in broken["tables"]["plant_categories"] if c["id"] != category["id"]
        ]
        with self.assertRaises(ValidationError):
            target.preview_import(broken, "replace")

    def test_schema_five_migration_is_atomic_and_keeps_custom_categories(self) -> None:
        plant = self.db.create(
            "plants", {"name": "Legacy plant", "category": "vegetables"}
        )
        self.db.close()
        with closing(sqlite3.connect(self.db.path)) as conn, conn:
            conn.execute(
                "UPDATE plants SET data=json_set(data,'$.category','Beerenobst') "
                "WHERE id=?",
                (plant["id"],),
            )
            conn.execute("DROP TABLE plant_categories")
            conn.execute("DELETE FROM schema_migrations WHERE version>=6")
            conn.execute("PRAGMA user_version=5")
        with patch.dict(
            MIGRATIONS, {6: ["CREATE TABLE broken_category(id)", "INVALID SQL"]}
        ):
            with self.assertRaises(sqlite3.Error):
                self.db.open()
        with closing(sqlite3.connect(self.db.path)) as conn:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 5)
            self.assertIsNone(
                conn.execute(
                    "SELECT name FROM sqlite_master WHERE name='broken_category'"
                ).fetchone()
            )
        self.db.open()
        self.assertEqual(
            self.db.get("plants", plant["id"])["data"]["category"], "Beerenobst"
        )
        self.assertIn(
            "Beerenobst",
            [
                c["data"]["category_value"]
                for c in self.db.list_records("plant_categories")
            ],
        )
        self.assertTrue(self.db.list_backups())

    def test_older_import_normalizes_default_labels_and_keeps_extra_labels(
        self,
    ) -> None:
        plant = self.db.create("plants", {"name": "Legacy", "category": "vegetables"})
        payload = self.db.export_data()
        payload["schema_version"] = 5
        del payload["tables"]["plant_categories"]
        payload["tables"]["plants"][0]["data"]["category"] = "Gemüse"
        plan = self.db.preview_import(payload, "replace")
        self.db.import_data(payload, plan["token"], "replace")
        self.assertEqual(
            self.db.get("plants", plant["id"])["data"]["category"], "vegetables"
        )
        self.assertEqual(len(self.db.list_records("plant_categories")), 5)
