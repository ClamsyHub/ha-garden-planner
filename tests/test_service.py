"""Authorization, confirmation and exchange tests at the application boundary."""

import asyncio
import base64
import json
import os
import tempfile
import unittest
import zlib
from pathlib import Path
from typing import Any

from custom_components.garden_planner.models import (
    ConflictError,
    ImportValidationError,
    ValidationError,
)
from custom_components.garden_planner.service import (
    Actor,
    AuthorizationError,
    PlannerService,
)
from custom_components.garden_planner.storage import PlannerWorker


class ServiceTests(unittest.IsolatedAsyncioTestCase):
    """Use real storage to verify denied actions do not mutate data."""

    async def asyncSetUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        worker = PlannerWorker(Path(self.temp.name))
        await worker.async_open()
        self.addAsyncCleanup(worker.async_close)
        self.service = PlannerService(worker, writers=frozenset({"editor"}))
        self.addAsyncCleanup(self.service.import_upload.close)
        self.admin = Actor("admin", is_admin=True)
        self.reader = Actor("reader")
        self.editor = Actor("editor")

    async def call(
        self,
        operation: str,
        params: dict[str, Any] | None = None,
        actor: Actor | None = None,
    ) -> Any:
        return await self.service.async_execute(
            operation, params or {}, actor or self.admin
        )

    async def test_backup_details_use_actual_timestamps_and_hide_partial_files(
        self,
    ) -> None:
        older = await self.call("backup")
        newer = await self.call("backup")
        folder = Path(self.temp.name) / "backups"
        os.utime(folder / older, (1700000000, 1700000000))
        os.utime(folder / newer, (1700000060, 1700000060))
        (folder / "interrupted.sqlite3.partial").touch()
        (folder / "incomplete.sqlite3").touch()
        (folder / "incomplete.sqlite3-journal").touch()
        self.assertEqual(set(await self.call("backups")), {older, newer})
        details = await self.call("backups", {"details": True})
        self.assertEqual([entry["name"] for entry in details], [newer, older])
        self.assertEqual(details[0]["created_at"], "2023-11-14T22:14:20+00:00")
        self.assertEqual(details[0]["size_bytes"], (folder / newer).stat().st_size)
        self.assertEqual(details[1]["size_bytes"], (folder / older).stat().st_size)

    async def test_staged_import_permissions_and_invalid_json(self) -> None:
        params = {"size": 2, "mode": "merge"}
        with self.assertRaises(AuthorizationError):
            await self.call("import_upload_begin", params, self.editor)
        upload_id = await self.call("import_upload_begin", params)
        request = {"id": upload_id, "offset": 1, "chunk": "eHg="}
        with self.assertRaises(ConflictError):
            await self.call(
                "import_upload_chunk", request, Actor("other", is_admin=True)
            )
        with self.assertRaises(ImportValidationError):
            await self.call("import_upload_chunk", request)
        request["offset"] = 0
        self.assertEqual(await self.call("import_upload_chunk", request), 2)
        with self.assertRaisesRegex(ImportValidationError, "not valid JSON"):
            await self.call("import_upload_preview", {"id": upload_id})
        await self.call("import_upload_cancel", {"id": upload_id})
        with self.assertRaises(ConflictError):
            await self.call("import_upload_status", {"id": upload_id})

    async def test_resumable_upload_and_background_preview(self) -> None:
        payload = json.dumps(await self.call("export")).encode()
        params = {"size": len(payload), "mode": "replace", "request_id": "a" * 32}
        upload_id = await self.call("import_upload_begin", params)
        self.assertEqual(await self.call("import_upload_begin", params), upload_id)
        first = payload[:20]
        second = payload[20:]
        request = {
            "id": upload_id,
            "offset": 0,
            "chunk": base64.b64encode(first).decode(),
        }
        self.assertEqual(await self.call("import_upload_chunk", request), len(first))
        # The response was lost after the chunk reached the server.
        self.assertEqual(await self.call("import_upload_chunk", request), len(first))
        self.assertEqual(
            await self.call("import_upload_position", {"id": upload_id}), len(first)
        )
        with self.assertRaises(ImportValidationError):
            await self.call(
                "import_upload_chunk",
                {**request, "chunk": base64.b64encode(b"x" * len(first)).decode()},
            )
        await self.call(
            "import_upload_chunk",
            {
                "id": upload_id,
                "offset": len(first),
                "chunk": base64.b64encode(second).decode(),
            },
        )
        with self.assertRaisesRegex(ImportValidationError, "checksum"):
            await self.call("import_upload_prepare", {"id": upload_id, "checksum": 0})
        await self.call(
            "import_upload_prepare", {"id": upload_id, "checksum": zlib.crc32(payload)}
        )
        # Background work completes without keeping the starting request open.
        job = self.service.import_upload.preview_job
        assert job is not None
        await asyncio.shield(job)
        await self.call(
            "import_upload_prepare", {"id": upload_id, "checksum": zlib.crc32(payload)}
        )
        self.assertIs(self.service.import_upload.preview_job, job)
        result = await self.call("import_upload_result", {"id": upload_id})
        self.assertTrue(result["done"])
        self.assertEqual(result["plan"]["conflicts"], [])
        with self.assertRaises(AuthorizationError):
            await self.call("import_upload_result", {"id": upload_id}, self.editor)
        self.assertEqual(
            await self.call("import_upload_result", {"id": upload_id}), result
        )
        await self.call("import_upload_cancel", {"id": upload_id})

    async def test_staged_apply_reports_real_processing_and_commit(self) -> None:
        await self.call("create", {"table": "plants", "data": {"name": "Basil"}})
        payload = json.dumps(await self.call("export")).encode()
        upload_id = await self.call(
            "import_upload_begin", {"size": len(payload), "mode": "replace"}
        )
        await self.call(
            "import_upload_chunk",
            {"id": upload_id, "offset": 0, "chunk": base64.b64encode(payload).decode()},
        )
        plan = await self.call("import_upload_preview", {"id": upload_id})
        stages: list[tuple[str, int, int]] = []
        original = self.service.worker.async_call

        async def capture(operation: str, *args: Any, **kwargs: Any) -> Any:
            if operation == "apply_uploaded_json":
                callback = args[-1]

                def report(stage: str, done: int, total: int) -> None:
                    stages.append((stage, done, total))
                    callback(stage, done, total)

                args = (*args[:-1], report)
            return await original(operation, *args, **kwargs)

        from unittest.mock import patch

        with patch.object(self.service.worker, "async_call", side_effect=capture):
            await self.call(
                "import_upload_apply",
                {"id": upload_id, "token": plan["token"], "confirm": True},
            )
        total = sum(len(records) for records in json.loads(payload)["tables"].values())
        self.assertIn(("apply_backup", 0, 0), stages)
        self.assertIn(("apply_records", 0, total), stages)
        self.assertIn(("apply_records", total, total), stages)
        self.assertEqual(stages[-1], ("apply_commit", total, total))

    async def test_staged_import_conflict_decisions(self) -> None:
        plant = await self.call(
            "create", {"table": "plants", "data": {"name": "Basil"}}
        )
        payload = await self.call("export")
        payload["tables"]["plants"][0]["data"]["name"] = "New basil"
        encoded = json.dumps(payload).encode()
        upload_id = await self.call(
            "import_upload_begin", {"size": len(encoded), "mode": "merge"}
        )
        await self.call(
            "import_upload_chunk",
            {"id": upload_id, "offset": 0, "chunk": base64.b64encode(encoded).decode()},
        )
        original = await self.call("import_upload_preview", {"id": upload_id})
        decisions = {f"plants/{plant['id']}": "keep"}
        plan = await self.call(
            "import_upload_preview",
            {
                "id": upload_id,
                "resolutions": decisions,
                "previous_token": original["token"],
            },
        )
        self.assertEqual(plan["conflicts"], [])
        with self.assertRaises(ConflictError):
            await self.call(
                "import_upload_apply",
                {"id": upload_id, "token": original["token"], "confirm": False},
            )
        await self.call(
            "import_upload_apply",
            {"id": upload_id, "token": plan["token"], "confirm": False},
        )
        saved = await self.call("get", {"table": "plants", "id": plant["id"]})
        self.assertEqual(saved, plant)

    async def test_import_error_identifies_failing_plant(self) -> None:
        await self.call("create", {"table": "plants", "data": {"name": "Basil"}})
        payload = await self.call("export")
        payload["tables"]["plants"][0]["data"]["category"] = []
        with self.assertRaisesRegex(ImportValidationError, r"plants\[1\] \(Basil\)"):
            await self.call("preview_import", {"payload": payload})

    async def test_default_deny_writes_and_explicit_editor_grant(self) -> None:
        params = {"table": "plants", "data": {"name": "Shared"}}
        with self.assertRaises(AuthorizationError):
            await self.call("create", params, self.reader)
        plant = await self.call("create", params, self.editor)
        self.assertEqual(plant["data"]["name"], "Shared")
        with self.assertRaises(AuthorizationError):
            await self.call("backup", actor=self.editor)
        self.assertEqual((await self.call("summary", actor=self.reader))["plants"], 1)

    async def test_shared_catalog_write_permissions(self) -> None:
        plant = await self.call(
            "create", {"table": "plants", "data": {"name": "Seed crop"}}
        )
        cases: list[tuple[str, dict[str, Any]]] = [
            (
                "set_seed_inventory",
                {"changes": [{"id": plant["id"], "revision": 1, "state": "buy"}]},
            ),
            (
                "set_neighbors",
                {
                    "plant_id": plant["id"],
                    "revision": 1,
                    "neighbors": {
                        "neighbor_good_ids": [],
                        "neighbor_bad_ids": [],
                        "neighbor_good_names": [],
                        "neighbor_bad_names": ["Fenchel"],
                    },
                },
            ),
        ]
        for operation, params in cases:
            with self.assertRaises(AuthorizationError):
                await self.call(operation, params, self.reader)
        result = await self.call(cases[0][0], cases[0][1], self.editor)
        self.assertEqual(result[0]["data"]["seed_state"], "buy")
        cases[1][1]["revision"] = result[0]["revision"]
        await self.call(cases[1][0], cases[1][1], self.editor)
        saved = await self.call(
            "get", {"table": "plants", "id": plant["id"]}, self.reader
        )
        self.assertEqual(saved["data"]["neighbor_bad_names"], ["Fenchel"])

    async def test_stock_and_journal_follow_shared_garden_permissions(self) -> None:
        plant = await self.call(
            "create", {"table": "plants", "data": {"name": "Shared stock"}}
        )
        culture = await self.call(
            "create",
            {
                "table": "cultivations",
                "data": {
                    "plant_id": plant["id"],
                    "date": "2026-04-01",
                    "method": "direct",
                },
            },
        )
        for table, data in (
            (
                "seed_lots",
                {
                    "plant_id": plant["id"],
                    "lot_label": "Packet",
                    "quantity": 5,
                    "unit": "seeds",
                },
            ),
            (
                "cultivation_journal",
                {
                    "cultivation_id": culture["id"],
                    "date": "2026-08-01",
                    "entry_kind": "harvest",
                    "amount": 2,
                    "unit": "kg",
                },
            ),
        ):
            with self.assertRaises(AuthorizationError):
                await self.call("create", {"table": table, "data": data}, self.reader)
            record = await self.call(
                "create", {"table": table, "data": data}, self.editor
            )
            self.assertEqual(
                (
                    await self.call(
                        "get", {"table": table, "id": record["id"]}, self.reader
                    )
                )["data"],
                record["data"],
            )
            with self.assertRaises(AuthorizationError):
                await self.call(
                    "delete",
                    {
                        "table": table,
                        "id": record["id"],
                        "revision": record["revision"],
                        "confirm": True,
                    },
                    self.reader,
                )

    async def test_inactive_and_unauthenticated_users_denied(self) -> None:
        for actor in (Actor(""), Actor("inactive", is_admin=True, is_active=False)):
            with self.assertRaises(AuthorizationError):
                await self.call("summary", actor=actor)

    async def test_view_revocation_is_enforced_on_every_data_request(self) -> None:
        self.service.readers = frozenset({"reader", "editor"})
        self.assertEqual((await self.call("summary", actor=self.reader))["plants"], 0)
        self.service.readers = frozenset({"editor"})
        for operation, params in (
            ("summary", {}),
            ("list", {"table": "plants"}),
            ("capabilities", {}),
        ):
            with self.assertRaises(AuthorizationError):
                await self.call(operation, params, self.reader)
        self.assertEqual((await self.call("summary", actor=self.admin))["plants"], 0)

    async def test_payload_cannot_override_actor(self) -> None:
        with self.assertRaises(ValidationError):
            await self.call("summary", {"actor": {"is_admin": True}}, self.reader)
        invalid: list[dict[str, Any]] = [
            {"table": []},
            {"table": "plants", "filters": []},
        ]
        for params in invalid:
            with self.assertRaises(ValidationError):
                await self.call("list", params)

    async def test_confirmed_restore_requires_fresh_preview(self) -> None:
        plant = await self.call(
            "create", {"table": "plants", "data": {"name": "Before"}}
        )
        name = await self.call("backup")
        await self.call(
            "update",
            {
                "table": "plants",
                "id": plant["id"],
                "data": {"name": "After"},
                "revision": 1,
            },
        )
        preview = await self.call("preview_restore", {"name": name})
        with self.assertRaises(ValidationError):
            await self.call(
                "restore", {"name": name, "token": preview["token"], "confirm": False}
            )
        await self.call(
            "restore", {"name": name, "token": preview["token"], "confirm": True}
        )
        self.assertEqual(
            (await self.call("get", {"table": "plants", "id": plant["id"]}))["data"][
                "name"
            ],
            "Before",
        )
        with self.assertRaises(ConflictError):
            await self.call(
                "restore", {"name": name, "token": preview["token"], "confirm": True}
            )

    async def test_csv_service_and_non_destructive_merge(self) -> None:
        await self.call("create", {"table": "plants", "data": {"name": "Example"}})
        files = await self.call("export", {"format": "csv"})
        preview = await self.call("preview_import", {"payload": files, "format": "csv"})
        self.assertEqual(preview["skipped"], 6)
        await self.call(
            "import", {"payload": files, "format": "csv", "token": preview["token"]}
        )
        self.assertEqual((await self.call("summary"))["plants"], 1)
        with self.assertRaises(ValidationError):
            await self.call(
                "preview_import", {"payload": {"../escape.csv": "bad"}, "format": "csv"}
            )
        preview = await self.call(
            "preview_import", {"payload": files, "format": "csv", "mode": "replace"}
        )
        with self.assertRaises(ValidationError):
            await self.call(
                "import",
                {
                    "payload": files,
                    "format": "csv",
                    "mode": "replace",
                    "token": preview["token"],
                },
            )


if __name__ == "__main__":
    unittest.main()
