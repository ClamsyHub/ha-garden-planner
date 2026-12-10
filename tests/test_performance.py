"""Large plant catalogs keep high-resolution photos out of metadata reads."""

import copy
import json
import random
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from custom_components.garden_planner.ai_plants import (
    compact_reports,
)
from custom_components.garden_planner.models import DuplicatePlantError
from custom_components.garden_planner.plant_identity import botanical_identity
from custom_components.garden_planner.storage import Database
from tests.test_images import png


class MetadataTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Database(Path(self.temp.name))
        self.db.open()
        self.addCleanup(self.db.close)

    def test_seventy_photos_are_lazy_but_retained_in_export(
        self,
    ) -> None:
        randomizer = random.Random(12)
        pixels = b"".join(b"\0" + randomizer.randbytes(128 * 4) for _ in range(128))
        image = png(128, 128, pixels)
        for i in range(70):
            self.db.create(
                "plants", {"name": f"Synthetic plant {i}", "image_data": image}
            )
        snapshot = self.db.snapshot()
        self.assertEqual(len(snapshot["plants"]), 70)
        self.assertTrue(
            all(
                p["image_present"] and "image_data" not in p["data"]
                for p in snapshot["plants"]
            )
        )
        full = self.db.export_data()
        self.assertLess(len(json.dumps(snapshot)), len(json.dumps(full)) / 50)
        first = snapshot["plants"][0]
        self.assertEqual(
            self.db.get("plants", first["id"])["data"]["image_data"], image
        )
        self.assertEqual(full["tables"]["plants"][0]["data"]["image_data"], image)

    def test_metadata_cache_handles_mutations_and_external_commits(
        self,
    ) -> None:
        plant = self.db.create("plants", {"name": "Before"})
        first = self.db.list_records("plants", include_images=False)
        first[0]["data"]["name"] = "Caller mutation"
        self.assertEqual(
            self.db.list_records("plants", include_images=False)[0]["data"]["name"],
            "Before",
        )
        current = self.db.update(
            "plants", plant["id"], {"name": "Local update"}, plant["revision"]
        )
        self.assertEqual(
            self.db.list_records("plants", include_images=False)[0]["data"]["name"],
            "Local update",
        )
        with closing(sqlite3.connect(self.db.path)) as other:
            data = copy.deepcopy(current["data"])
            data["name"] = "External update"
            other.execute(
                "UPDATE plants SET data=? WHERE id=?", (json.dumps(data), plant["id"])
            )
            other.commit()
        self.assertEqual(
            self.db.list_records("plants", include_images=False)[0]["data"]["name"],
            "External update",
        )

    def test_rolled_back_records_do_not_enter_the_metadata_cache(self) -> None:
        plant = self.db.create("plants", {"name": "Committed"})
        self.db.list_records("plants", include_images=False)
        self.db.db.execute("BEGIN")
        data = {**plant["data"], "name": "Uncommitted"}
        self.db.db.execute(
            "UPDATE plants SET data=? WHERE id=?", (json.dumps(data), plant["id"])
        )
        self.assertEqual(
            self.db.list_records("plants", include_images=False)[0]["data"]["name"],
            "Uncommitted",
        )
        self.db.db.execute("ROLLBACK")
        self.assertEqual(
            self.db.list_records("plants", include_images=False)[0]["data"]["name"],
            "Committed",
        )

    def test_botanical_author_suffixes_do_not_change_species_or_infraspecific_identity(
        self,
    ) -> None:
        self.assertEqual(
            botanical_identity("Galium odoratum"),
            botanical_identity("Galium odoratum (L.) Scop."),
        )
        self.assertEqual(
            botanical_identity("Apium graveolens L. var. rapaceum"),
            botanical_identity("Apium graveolens var. rapaceum"),
        )
        self.assertNotEqual(
            botanical_identity("Apium graveolens var. rapaceum"),
            botanical_identity("Apium graveolens var. dulce"),
        )
        self.assertNotEqual(
            botanical_identity("Galium odoratum"), botanical_identity("Galium aparine")
        )

    def test_duplicate_guards_name_existing_records_without_creating_periods(
        self,
    ) -> None:
        self.db.create(
            "plants",
            {"name": "Vorhanden", "botanical_name": "Galium odoratum (L.) Scop."},
        )
        with self.assertRaises(DuplicatePlantError) as manual:
            self.db.create("plants", {"name": " VORHANDEN "})
        self.assertEqual(manual.exception.name, "Vorhanden")
        with self.assertRaises(DuplicatePlantError) as ai:
            self.db.create_plant_profile(
                {"name": "Waldmeister", "botanical_name": "Galium odoratum"},
                [],
                {"good": [], "bad": []},
            )
        self.assertEqual(ai.exception.name, "Vorhanden")
        self.assertEqual(len(self.db.list_records("plants")), 1)
        self.assertEqual(self.db.list_records("growing_windows"), [])

    def test_distinct_botanical_forms_are_not_treated_as_duplicates(self) -> None:
        self.db.create(
            "plants",
            {
                "name": "Knollensellerie",
                "botanical_name": "Apium graveolens var. rapaceum",
            },
        )
        self.db.create_plant_profile(
            {
                "name": "Stangensellerie",
                "botanical_name": "Apium graveolens var. dulce",
            },
            [],
            {"good": [], "bad": []},
        )
        self.assertEqual(len(self.db.list_records("plants")), 2)

    def test_many_individually_valid_review_notes_fit_the_combined_budget(self) -> None:
        text = compact_reports(["Synthetic report " * 50 for _ in range(30)], "de")
        self.assertLessEqual(len(text), 10000)
        self.assertIn("gekürzt", text)
