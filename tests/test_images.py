"""Raster validation, bounded decompression and lossless data exchange."""

import base64
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from custom_components.garden_planner.exchange import export_csv, import_csv
from custom_components.garden_planner.images import PREFIX, SIGNATURE, validate_image
from custom_components.garden_planner.models import ValidationError
from custom_components.garden_planner.storage.database import Database


def chunk(kind: bytes, data: bytes) -> bytes:
    return len(data).to_bytes(4) + kind + data + zlib.crc32(kind + data).to_bytes(4)


def png(
    width: int = 2, height: int = 1, pixels: bytes | None = None, metadata: bool = False
) -> str:
    raw = (
        SIGNATURE
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + (chunk(b"tEXt", b"Comment\x00private metadata") if metadata else b"")
        + chunk(
            b"IDAT",
            zlib.compress(
                pixels if pixels is not None else b"\x00" + b"\x40\x80\x20\xff" * width
            ),
        )
        + chunk(b"IEND", b"")
    )
    return PREFIX + base64.b64encode(raw).decode()


class ImageTests(unittest.TestCase):
    def test_event_photos_persist_exchange_and_do_not_mutate_initial_status(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            try:
                plant = db.create("plants", {"name": "Event photo"})
                culture = db.create(
                    "cultivations",
                    {"plant_id": plant["id"], "date": "2026-04-01", "method": "direct"},
                )
                initial = db.list_records("cultivation_events")[0]
                initial = db.update(
                    "cultivation_events",
                    initial["id"],
                    {"image_data": png()},
                    initial["revision"],
                )
                with self.assertRaises(ValidationError):
                    db.update(
                        "cultivation_events",
                        initial["id"],
                        {"status": "completed"},
                        initial["revision"],
                    )
                event = db.create(
                    "cultivation_events",
                    {
                        "cultivation_id": culture["id"],
                        "date": "2026-04-15",
                        "status": "germinated",
                        "notes": "Photo event",
                        "image_data": png(metadata=True),
                    },
                )
                listed = db.list_records("cultivation_events", include_images=False)
                self.assertTrue(all(r["image_present"] for r in listed))
                self.assertTrue(all("image_data" not in r["data"] for r in listed))
                event = db.update(
                    "cultivation_events",
                    event["id"],
                    {"notes": "Edited notes"},
                    event["revision"],
                )
                self.assertEqual(event["data"]["image_data"], png(metadata=True))
                data = db.export_data()
                self.assertEqual(import_csv(export_csv(data))["tables"], data["tables"])
                # A pre-feature CSV omits the optional image column.
                import csv
                import io

                files = export_csv(data)
                rows = list(csv.reader(io.StringIO(files["cultivation_events.csv"])))
                index = rows[0].index("image_data")
                output = io.StringIO(newline="")
                csv.writer(output).writerows(
                    [row[:index] + row[index + 1 :] for row in rows]
                )
                files["cultivation_events.csv"] = output.getvalue()
                self.assertTrue(import_csv(files)["tables"]["cultivation_events"])
                db.close()
                db.open()
                self.assertEqual(
                    db.get("cultivation_events", event["id"])["data"]["image_data"],
                    png(metadata=True),
                )
                event = db.update(
                    "cultivation_events",
                    event["id"],
                    {"image_data": None},
                    event["revision"],
                )
                self.assertIsNone(event["data"]["image_data"])
                self.assertNotIn(
                    "image_data", db.get("cultivations", culture["id"])["data"]
                )
            finally:
                db.close()

    def test_preview_strips_metadata_and_is_idempotent(self) -> None:
        clean = validate_image(png(metadata=True))
        self.assertEqual(clean, png())
        self.assertEqual(validate_image(clean), clean)
        self.assertNotIn(b"private", base64.b64decode(clean[len(PREFIX) :]))

    def test_larger_plant_photos_keep_bounded_validation(self) -> None:
        image = png(2048, 1536, pixels=(b"\x00" + b"\x40\x80\x20\xff" * 2048) * 1536)
        self.assertEqual(validate_image(image, photo=True), image)
        with self.assertRaises(ValueError):
            validate_image(image)
        with self.assertRaises(ValueError):
            validate_image(png(2049), photo=True)
        with self.assertRaises(ValueError):
            validate_image(PREFIX + "A" * 2800000, photo=True)
        from custom_components.garden_planner.models import validate_data

        self.assertEqual(
            validate_data("plants", {"name": "Photo", "image_data": image})[
                "image_data"
            ],
            image,
        )
        self.assertEqual(validate_image(image, pruning=True), image)
        with self.assertRaises(ValueError):
            validate_image(PREFIX + "A" * 1050000, pruning=True)
        validate_data(
            "growing_windows",
            {
                "plant_id": "p",
                "activity": "prune",
                "environment": "outdoors",
                "start_month": 1,
                "start_day": 1,
                "end_month": 2,
                "end_day": 28,
                "pruning_images": [image],
            },
        )

    def test_invalid_formats_chunks_dimensions_and_pixel_bombs(self) -> None:
        cases = [
            "https://example.invalid/image.png",
            "data:image/svg+xml,<svg/>",
            PREFIX + "!",
            png(513),
            png(pixels=b"\x05" + b"\x00" * 8),
            png(pixels=b"\x00" * 1000000),
            png(pixels=b"\x00"),
            PREFIX + "A" * 200000,
            png()[:-4],
            PREFIX + base64.b64encode(SIGNATURE + chunk(b"IEND", b"")).decode(),
        ]
        for value in cases:
            with self.subTest(value=value[:50]), self.assertRaises(ValueError):
                validate_image(value)
        raw = bytearray(base64.b64decode(png()[len(PREFIX) :]))
        raw[30] ^= 1
        with self.assertRaises(ValueError):
            validate_image(PREFIX + base64.b64encode(raw).decode())

    def test_journal_lists_can_omit_images_without_mutating_get_or_exports(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            try:
                plant = db.create("plants", {"name": "Photo diary"})
                culture = db.create(
                    "cultivations",
                    {"plant_id": plant["id"], "date": "2026-04-01", "method": "direct"},
                )
                entry = db.create(
                    "cultivation_journal",
                    {
                        "cultivation_id": culture["id"],
                        "date": "2026-08-01",
                        "entry_kind": "observation",
                        "image_data": png(),
                    },
                )
                listed = db.list_records("cultivation_journal", include_images=False)
                self.assertTrue(listed[0]["image_present"])
                self.assertNotIn("image_data", listed[0]["data"])
                self.assertEqual(
                    db.get("cultivation_journal", entry["id"])["data"]["image_data"],
                    png(),
                )
                exported = db.export_data()["tables"]["cultivation_journal"][0]
                self.assertEqual(exported["data"]["image_data"], png())
                self.assertNotIn("image_present", exported)
            finally:
                db.close()

    def test_plant_and_variety_images_survive_restart_exchange_and_removal(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            try:
                plant = db.create(
                    "plants", {"name": "Photo plant", "image_data": png(metadata=True)}
                )
                variety = db.create(
                    "varieties",
                    {
                        "name": "Photo variety",
                        "plant_id": plant["id"],
                        "image_data": png(),
                    },
                )
                culture = db.create(
                    "cultivations",
                    {
                        "plant_id": plant["id"],
                        "variety_id": variety["id"],
                        "date": "2026-11-17",
                        "method": "indoors",
                    },
                )
                self.assertNotIn("image_data", culture["data"]["snapshot"]["plant"])
                self.assertNotIn("image_data", culture["data"]["snapshot"]["variety"])
                data = db.export_data()
                self.assertEqual(import_csv(export_csv(data))["tables"], data["tables"])
                backup = db.backup()
                self.assertTrue(backup)
                db.close()
                db.open()
                self.assertEqual(
                    db.get("varieties", variety["id"])["data"]["image_data"], png()
                )
                changed = db.update(
                    "plants", plant["id"], {"image_data": None}, plant["revision"]
                )
                self.assertIsNone(changed["data"]["image_data"])
                with self.assertRaises(ValidationError):
                    db.update(
                        "plants",
                        plant["id"],
                        {"image_data": "data:image/svg+xml,<svg/>"},
                        changed["revision"],
                    )
                plan = db.preview_restore(backup)
                db.restore(backup, plan["token"])
                self.assertEqual(
                    db.get("plants", plant["id"])["data"]["image_data"],
                    png(metadata=True),
                )
            finally:
                db.close()
