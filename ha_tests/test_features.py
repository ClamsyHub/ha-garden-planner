"""Real HA HTTP app, calendar entities, options, sensors and durable reminders."""

import asyncio
import base64
import hashlib
import io
import json
import unittest
import zipfile
import zlib
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

from aiohttp import ClientResponse, web
from aiohttp.test_utils import TestClient, TestServer
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.components.frontend import DATA_PANELS
from homeassistant.components.frontend.storage import UserStore, async_user_store
from homeassistant.components.http.auth import async_setup_auth
from homeassistant.components.http.const import KEY_HASS_USER
from homeassistant.core import ServiceCall
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.http import KEY_AUTHENTICATED, KEY_HASS
from homeassistant.util.file import WriteError

from custom_components.garden_planner.calendar import GardenCalendar
from custom_components.garden_planner.config_flow import GardenOptionsFlow
from custom_components.garden_planner.const import DOMAIN
from custom_components.garden_planner.integration import RUNTIME_KEY
from custom_components.garden_planner.models import DuplicatePlantError, StorageError
from custom_components.garden_planner.options import DEFAULT_OPTIONS
from custom_components.garden_planner.personal_tasks import PersonalTasks
from custom_components.garden_planner.reminder_preferences import (
    STORE_KEY,
    availability,
    selections,
)
from custom_components.garden_planner.reminders import Reminders, candidates
from custom_components.garden_planner.runtime import Runtime
from custom_components.garden_planner.sensor import GardenCount
from custom_components.garden_planner.service import Actor, AuthorizationError
from custom_components.garden_planner.storage import PlannerWorker
from custom_components.garden_planner.task_planning import reconcile, visible
from custom_components.garden_planner.websocket_api import SIGNAL_AI_PROGRESS
from ha_tests.test_integration import IntegrationHarness


class FeatureTests(IntegrationHarness):
    """Platform forwarding is covered separately in the official Docker image."""

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.owner = await self.hass.auth.async_create_user("Synthetic owner")
        self.editor = await self.hass.auth.async_create_user("Synthetic editor")
        self.hass.config_entries._entries[self.entry.entry_id] = self.entry
        self.hass.http.app[KEY_HASS] = self.hass
        self.delivered: list[str] = []

        async def notify(call: ServiceCall) -> None:
            self.delivered.append(call.data["message"])

        self.hass.services.async_register("notify", "test_local", notify)

    async def test_category_transport_lists_dependents_and_checks_write_access(
        self,
    ) -> None:
        admin = self.connection.user
        created = await self.request(
            "create", {"table": "plant_categories", "data": {"name": "Beeren"}}
        )
        self.assertTrue(created["success"], created)
        category = created["result"]
        await self.hass.data[DOMAIN].worker.async_call(
            "create",
            "plants",
            {
                "name": "Archivierte Josta",
                "category": category["data"]["category_value"],
                "archived": True,
            },
        )
        self.connection.user = self.editor
        self.assertFalse(
            (
                await self.request(
                    "create", {"table": "plant_categories", "data": {"name": "Denied"}}
                )
            )["success"]
        )
        self.assertTrue(
            (await self.request("list", {"table": "plant_categories"}))["success"]
        )
        self.connection.user = admin
        result = await self.request(
            "delete",
            {
                "table": "plant_categories",
                "id": category["id"],
                "revision": 1,
                "confirm": True,
            },
        )
        self.assertFalse(result["success"])
        self.assertEqual(result["error"]["code"], "category_in_use")
        self.assertIn(
            "Archivierte Josta", result["error"]["translation_placeholders"]["plants"]
        )

    async def test_thumbnail_transport_keeps_original_private_and_checks_access(
        self,
    ) -> None:
        from ha_tests.test_thumbnails import photo

        plant = await self.hass.data[DOMAIN].worker.async_call(
            "create", "plants", {"name": "Thumbnail transport", "image_data": photo()}
        )
        self.connection.user = self.editor
        response = await self.request(
            "thumbnail", {"table": "plants", "id": plant["id"]}
        )
        self.assertTrue(response["success"], response)
        self.assertEqual(set(response["result"]), {"image_data", "revision"})
        self.assertTrue(
            response["result"]["image_data"].startswith("data:image/webp;base64,")
        )
        self.hass.data[DOMAIN].readers = frozenset()
        self.assertFalse(
            (await self.request("thumbnail", {"table": "plants", "id": plant["id"]}))[
                "success"
            ]
        )

    async def test_concurrent_monthly_changes_preserve_both_ids(self) -> None:
        service = self.hass.data[DOMAIN]
        plant = await service.worker.async_call(
            "create", "plants", {"name": "Concurrent visibility"}
        )
        windows = [
            await service.worker.async_call(
                "create",
                "growing_windows",
                {
                    "plant_id": plant["id"],
                    "activity": activity,
                    "environment": "outdoors",
                    "start_month": 1,
                    "start_day": 1,
                    "end_month": 12,
                    "end_day": 31,
                },
            )
            for activity in ("care", "prune")
        ]
        actor = Actor(self.editor.id)
        await asyncio.gather(
            *(
                service.async_execute(
                    "set_monthly_visibility",
                    {"id": window["id"], "hidden": True},
                    actor,
                )
                for window in windows
            )
        )
        self.assertEqual(
            await service.async_execute("get_monthly_visibility", {}, actor),
            {"hidden": sorted(window["id"] for window in windows)},
        )

    async def test_monthly_visibility_is_private_and_readers_can_save(self) -> None:
        worker = self.hass.data[DOMAIN].worker
        plant = await worker.async_call(
            "create", "plants", {"name": "Visibility plant"}
        )
        window = await worker.async_call(
            "create",
            "growing_windows",
            {
                "plant_id": plant["id"],
                "activity": "prune",
                "environment": "outdoors",
                "start_month": 1,
                "start_day": 1,
                "end_month": 12,
                "end_day": 31,
            },
        )
        before = await worker.async_call("export_data")
        self.connection.user = self.editor
        self.assertEqual(
            (await self.request("get_monthly_visibility"))["result"], {"hidden": []}
        )
        result = await self.request(
            "set_monthly_visibility", {"id": window["id"], "hidden": True}
        )
        self.assertTrue(result["success"], result)
        self.assertEqual(result["result"], {"hidden": [window["id"]]})
        self.connection.user = self.owner
        self.assertEqual(
            (await self.request("get_monthly_visibility"))["result"], {"hidden": []}
        )
        self.connection.user = self.editor
        self.assertEqual(
            (await self.request("get_monthly_visibility"))["result"],
            {"hidden": [window["id"]]},
        )
        for parameters in [
            {"id": window["id"], "hidden": "true"},
            {"id": "missing", "hidden": True},
            {"id": window["id"], "hidden": True, "user_id": self.owner.id},
        ]:
            self.assertFalse(
                (await self.request("set_monthly_visibility", parameters))["success"]
            )
        self.assertEqual(
            (await worker.async_call("export_data"))["tables"], before["tables"]
        )
        reminders = (await self.request("get_user_reminders"))["result"]
        self.assertTrue(reminders["cells"][plant["id"]]["prune"])
        result = await self.request(
            "set_monthly_visibility", {"id": window["id"], "hidden": False}
        )
        self.assertEqual(result["result"], {"hidden": []})
        self.hass.data[DOMAIN].readers = frozenset()
        self.assertFalse((await self.request("get_monthly_visibility"))["success"])

    async def test_sidebar_revocation_restores_only_our_link_and_keeps_admin_access(
        self,
    ) -> None:
        outsider = await self.hass.auth.async_create_user("Synthetic outsider")
        editor_store = await async_user_store(self.hass, self.editor.id)
        outsider_store = await async_user_store(self.hass, outsider.id)
        owner_store = await async_user_store(self.hass, self.owner.id)
        original = {
            "hiddenPanels": ["map"],
            "panelOrder": ["history", "map"],
            "other": True,
        }
        await editor_store.async_set_item("sidebar", original)
        await outsider_store.async_set_item(
            "sidebar", {"hiddenPanels": ["garden-planner", "map"]}
        )
        changes: list[bool] = []
        unsubscribe = editor_store.async_subscribe(
            "sidebar", lambda: changes.append(True)
        )
        self.addCleanup(unsubscribe)

        result = await self.request(
            "set_settings",
            {"settings": {**DEFAULT_OPTIONS, "readers": []}, "confirm": True},
        )
        self.assertTrue(result["success"])
        self.assertEqual(
            editor_store.data["sidebar"],
            {**original, "hiddenPanels": ["map", "garden-planner"]},
        )
        self.assertNotIn(
            "garden-planner",
            owner_store.data.get("sidebar", {}).get("hiddenPanels", []),
        )
        self.assertTrue(self.hass.data[DATA_PANELS]["garden-planner"].require_admin)
        service = self.hass.data[DOMAIN]
        with self.assertRaises(AuthorizationError):
            await service.async_execute(
                "list", {"table": "plants"}, Actor(self.editor.id)
            )
        await service.async_execute(
            "list", {"table": "plants"}, Actor(self.owner.id, is_admin=True)
        )
        self.assertTrue(changes)

        result = await self.request(
            "set_settings",
            {
                "settings": {**DEFAULT_OPTIONS, "readers": [self.editor.id]},
                "confirm": True,
            },
        )
        self.assertTrue(result["success"])
        self.assertEqual(editor_store.data["sidebar"], original)
        self.assertEqual(
            outsider_store.data["sidebar"]["hiddenPanels"], ["garden-planner", "map"]
        )
        self.assertFalse(self.hass.data[DATA_PANELS]["garden-planner"].require_admin)
        await service.async_execute("list", {"table": "plants"}, Actor(self.editor.id))
        with self.assertRaises(AuthorizationError):
            await service.async_execute("list", {"table": "plants"}, Actor(outsider.id))

        # Selecting only administrators is also an administrator-only panel.
        result = await self.request(
            "set_settings",
            {
                "settings": {**DEFAULT_OPTIONS, "readers": [self.owner.id]},
                "confirm": True,
            },
        )
        self.assertTrue(result["success"])
        self.assertTrue(self.hass.data[DATA_PANELS]["garden-planner"].require_admin)

        # Returning to unrestricted viewing also restores only integration-owned hides.
        await self.request(
            "set_settings",
            {"settings": {**DEFAULT_OPTIONS, "readers": []}, "confirm": True},
        )
        await self.request(
            "set_settings", {"settings": DEFAULT_OPTIONS, "confirm": True}
        )
        self.assertEqual(editor_store.data["sidebar"], original)
        self.assertIn("garden-planner", outsider_store.data["sidebar"]["hiddenPanels"])

    async def test_sidebar_tracks_new_users_and_administrator_promotion(self) -> None:
        result = await self.request(
            "set_settings",
            {
                "settings": {**DEFAULT_OPTIONS, "readers": [self.editor.id]},
                "confirm": True,
            },
        )
        self.assertTrue(result["success"])
        late = await self.hass.auth.async_create_user("Synthetic later user")
        await self.hass.async_block_till_done(wait_background_tasks=True)
        store = await async_user_store(self.hass, late.id)
        self.assertIn("garden-planner", store.data["sidebar"]["hiddenPanels"])
        await self.hass.auth.async_update_user(late, group_ids=[GROUP_ID_ADMIN])
        await self.hass.async_block_till_done(wait_background_tasks=True)
        self.assertTrue(late.is_admin)
        self.assertNotIn("garden-planner", store.data["sidebar"]["hiddenPanels"])

    async def test_shared_neighbors_and_seed_choices_follow_garden_permissions(
        self,
    ) -> None:
        admin = self.connection.user
        plants = []
        for name in ("Synthetic bean", "Synthetic partner"):
            plants.append(
                (
                    await self.request(
                        "create", {"table": "plants", "data": {"name": name}}
                    )
                )["result"]
            )
        a, b = plants
        groups = {
            "neighbor_good_ids": [b["id"]],
            "neighbor_bad_ids": [],
            "neighbor_good_names": [],
            "neighbor_bad_names": ["Fenchel"],
        }
        response = await self.request(
            "set_neighbors",
            {"plant_id": a["id"], "revision": a["revision"], "neighbors": groups},
        )
        self.assertTrue(response["success"], response)
        linked = response["result"]
        other = (await self.request("get", {"table": "plants", "id": b["id"]}))[
            "result"
        ]
        self.assertEqual(other["data"]["neighbor_good_ids"], [a["id"]])
        changes = [{"id": a["id"], "revision": linked["revision"], "state": "buy"}]
        self.connection.user = self.editor
        self.assertFalse(
            (await self.request("set_seed_inventory", {"changes": changes}))["success"]
        )
        self.assertFalse(
            (
                await self.request(
                    "set_neighbors",
                    {
                        "plant_id": a["id"],
                        "revision": linked["revision"],
                        "neighbors": groups,
                    },
                )
            )["success"]
        )
        self.assertEqual(
            (await self.request("get", {"table": "plants", "id": a["id"]}))["result"][
                "data"
            ]["neighbor_bad_names"],
            ["Fenchel"],
        )
        self.connection.user = admin
        settings = await self.request(
            "set_settings",
            {
                "settings": {**DEFAULT_OPTIONS, "writers": [self.editor.id]},
                "confirm": True,
            },
        )
        self.assertTrue(settings["success"], settings)
        self.connection.user = self.editor
        result = await self.request("set_seed_inventory", {"changes": changes})
        self.assertTrue(result["success"], result)
        self.assertEqual(result["result"][0]["data"]["seed_state"], "buy")
        self.assertEqual(self.delivered, [])

    async def test_perennial_activity_preferences_tasks_and_push_email_delivery(
        self,
    ) -> None:
        instant = datetime(2026, 11, 6, 12, tzinfo=UTC)
        plant = (
            await self.request(
                "create", {"table": "plants", "data": {"name": "Synthetic fruit tree"}}
            )
        )["result"]
        for activity in ("fertilize", "prune"):
            response = await self.request(
                "create",
                {
                    "table": "growing_windows",
                    "data": {
                        "plant_id": plant["id"],
                        "activity": activity,
                        "environment": "outdoors",
                        "start_month": 11,
                        "start_day": 6,
                        "end_month": 11,
                        "end_day": 30,
                    },
                },
            )
            self.assertTrue(response["success"], response)
        settings = {
            **DEFAULT_OPTIONS,
            "reminders_enabled": True,
            "lead_days": 0,
            "notification_routes": [
                {
                    "user_id": self.editor.id,
                    "kind": kind,
                    "enabled": True,
                    "service": "notify.test_local",
                    "entity": "",
                    "target": "synthetic@example.invalid" if kind == "email" else "",
                }
                for kind in ("push", "email")
            ],
        }
        response = await self.request(
            "set_settings", {"settings": settings, "confirm": True}
        )
        self.assertTrue(response["success"], response)
        self.connection.user = self.editor
        cells = (await self.request("get_user_reminders"))["result"]["cells"][
            plant["id"]
        ]
        self.assertEqual(cells, {"fertilize": True, "prune": True})
        response = await self.request(
            "set_user_reminders",
            {
                "changes": [
                    {"plant_id": plant["id"], "activity": "prune", "enabled": False}
                ]
            },
        )
        self.assertTrue(response["success"], response)
        runtime: Runtime = self.hass.data[f"{DOMAIN}_runtime"]
        await runtime.reminders.async_check(instant)
        self.assertEqual(len(self.delivered), 2)
        self.assertTrue(all("Düngen" in message for message in self.delivered))
        response = await self.request(
            "set_user_reminder",
            {"plant_id": plant["id"], "activity": "prune", "enabled": True},
        )
        self.assertTrue(response["success"], response)
        await runtime.reminders.async_check(instant + timedelta(minutes=15))
        self.assertEqual(len(self.delivered), 4)
        self.assertTrue(all("Rückschnitt" in message for message in self.delivered[2:]))
        await runtime.reminders.async_check(instant + timedelta(minutes=30))
        self.assertEqual(len(self.delivered), 4)
        restored = PersonalTasks(self.hass, self.hass.data[DOMAIN].worker)
        records = await restored.async_tasks(self.editor.id, instant.date(), "de")
        self.assertEqual(
            {r["data"]["activity"] for r in records}, {"fertilize", "prune"}
        )
        exported = (await self.hass.data[DOMAIN].worker.async_call("export_data"))[
            "tables"
        ]
        self.assertEqual(
            {r["data"]["activity"] for r in exported["growing_windows"]},
            {"fertilize", "prune"},
        )

    async def test_batch_preferences_save_once_and_regenerate_once_for_reader(
        self,
    ) -> None:
        plant = (
            await self.request(
                "create", {"table": "plants", "data": {"name": "Batch plant"}}
            )
        )["result"]
        for activity in ("direct", "care"):
            response = await self.request(
                "create",
                {
                    "table": "growing_windows",
                    "data": {
                        "plant_id": plant["id"],
                        "activity": activity,
                        "environment": "outdoors",
                        "start_month": 11,
                        "start_day": 6,
                        "end_month": 11,
                        "end_day": 30,
                    },
                },
            )
            self.assertTrue(response["success"], response)
        self.connection.user = self.editor
        runtime: Runtime = self.hass.data[f"{DOMAIN}_runtime"]
        store = await async_user_store(self.hass, self.editor.id)
        changes = [
            {"plant_id": plant["id"], "activity": a, "enabled": False}
            for a in ("direct", "care")
        ]
        with (
            patch.object(store, "async_set_item", wraps=store.async_set_item) as save,
            patch.object(
                runtime.reminders.planner,
                "async_tasks",
                wraps=runtime.reminders.planner.async_tasks,
            ) as generate,
        ):
            response = await self.request("set_user_reminders", {"changes": changes})
            self.assertTrue(response["success"], response)
            self.assertEqual(
                response["result"]["cells"][plant["id"]],
                {"direct": False, "care": False},
            )
            self.assertEqual(save.await_count, 1)
            self.assertEqual(generate.await_count, 1)
            await self.request("get_user_reminders")
            self.assertEqual(generate.await_count, 1)
            invalid = changes + [
                {"plant_id": plant["id"], "activity": "missing", "enabled": True}
            ]
            self.assertFalse(
                (await self.request("set_user_reminders", {"changes": invalid}))[
                    "success"
                ]
            )
            self.assertFalse(
                (
                    await self.request(
                        "set_user_reminders",
                        {"changes": changes, "user_id": self.owner.id},
                    )
                )["success"]
            )
            self.assertEqual(save.await_count, 1)
            self.assertEqual(generate.await_count, 1)
        self.connection.user = self.owner
        result = (await self.request("get_user_reminders"))["result"]
        self.assertTrue(all(result["cells"][plant["id"]].values()))

    async def test_personal_reminders_owner_persistence_and_deduplication(
        self,
    ) -> None:
        plant = (
            await self.request(
                "create",
                {"table": "plants", "data": {"name": "Synthetic personal plant"}},
            )
        )["result"]
        window_data = {
            "plant_id": plant["id"],
            "activity": "direct",
            "environment": "outdoors",
            "start_month": 11,
            "start_day": 6,
            "end_month": 11,
            "end_day": 30,
        }
        window = (
            await self.request(
                "create", {"table": "growing_windows", "data": window_data}
            )
        )["result"]
        original_admin = self.connection.user
        self.connection.user = self.editor
        response = await self.request("get_user_reminders")
        self.assertTrue(response["result"]["cells"][plant["id"]]["direct"])
        response = await self.request(
            "set_user_reminder",
            {"plant_id": plant["id"], "activity": "direct", "enabled": False},
        )
        self.assertTrue(response["success"], response)
        self.assertFalse(response["result"]["cells"][plant["id"]]["direct"])
        self.assertFalse(
            (await self.request("get_user_reminders"))["result"]["cells"][plant["id"]][
                "direct"
            ]
        )
        self.assertFalse(
            (
                await self.request(
                    "set_user_reminder",
                    {"plant_id": plant["id"], "activity": "care", "enabled": False},
                )
            )["success"]
        )
        self.assertFalse(
            (
                await self.request(
                    "set_user_reminder",
                    {
                        "plant_id": plant["id"],
                        "activity": "direct",
                        "enabled": True,
                        "user_id": self.owner.id,
                    },
                )
            )["success"]
        )
        self.assertFalse(
            (
                await self.request(
                    "create", {"table": "plants", "data": {"name": "Forbidden"}}
                )
            )["success"]
        )
        store = await async_user_store(self.hass, self.editor.id)
        self.assertIn(STORE_KEY, store.data)
        restored_store = UserStore(self.hass, self.editor.id)
        await restored_store.async_load()
        self.assertEqual(restored_store.data[STORE_KEY], store.data[STORE_KEY])
        self.connection.user = self.owner
        self.assertTrue(
            (await self.request("get_user_reminders"))["result"]["cells"][plant["id"]][
                "direct"
            ]
        )
        routes = [
            {
                "user_id": user.id,
                "kind": "push",
                "enabled": True,
                "service": "notify.test_local",
                "entity": "",
                "target": "",
            }
            for user in (self.editor, self.owner)
        ]
        result = await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notification_routes": routes,
                },
                "confirm": True,
            },
        )
        self.assertTrue(result["success"], result)
        reminder: Reminders = self.hass.data[f"{DOMAIN}_runtime"].reminders
        # First route opted out; the second identical destination still delivers.
        await reminder.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 1)
        await reminder.async_check(datetime(2026, 11, 6, 13, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 1)
        await self.request(
            "set_user_reminder",
            {"plant_id": plant["id"], "activity": "direct", "enabled": False},
        )
        second = (
            await self.request(
                "create", {"table": "growing_windows", "data": window_data}
            )
        )["result"]
        await reminder.async_check(datetime(2026, 11, 6, 14, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 1)
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Manual task unaffected",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        await reminder.async_check(datetime(2026, 11, 6, 15, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 2)
        for record in (window, second):
            result = await self.request(
                "delete",
                {
                    "table": "growing_windows",
                    "id": record["id"],
                    "revision": record["revision"],
                    "confirm": True,
                },
            )
            self.assertTrue(result["success"], result)
        await self.request("create", {"table": "growing_windows", "data": window_data})
        self.assertTrue(
            (await self.request("get_user_reminders"))["result"]["cells"][plant["id"]][
                "direct"
            ]
        )
        self.connection.user = original_admin
        await self.request(
            "set_settings",
            {"settings": {**DEFAULT_OPTIONS, "readers": []}, "confirm": True},
        )
        self.connection.user = self.editor
        self.assertFalse((await self.request("get_user_reminders"))["success"])
        self.assertFalse(
            (
                await self.request(
                    "set_user_reminder",
                    {"plant_id": plant["id"], "activity": "direct", "enabled": True},
                )
            )["success"]
        )
        self.connection.user = original_admin

    async def test_generated_tasks_are_private_completable_and_notify_through_tasks(
        self,
    ) -> None:
        plant = (
            await self.request(
                "create",
                {"table": "plants", "data": {"name": "Synthetic planned crop"}},
            )
        )["result"]
        window = (
            await self.request(
                "create",
                {
                    "table": "growing_windows",
                    "data": {
                        "plant_id": plant["id"],
                        "activity": "care",
                        "environment": "outdoors",
                        "start_month": 11,
                        "start_day": 6,
                        "end_month": 11,
                        "end_day": 30,
                    },
                },
            )
        )["result"]
        runtime: Runtime = self.hass.data[f"{DOMAIN}_runtime"]
        await runtime.reminders.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        self.assertEqual(self.delivered, [])
        # Timer planning runs even while notifications are globally off.
        self.assertIn(self.owner.id, runtime.reminders.planner.records)
        original = self.connection.user
        self.connection.user = self.owner
        own = (await self.request("list", {"table": "tasks"}))["result"]
        task = next(r for r in own if r["data"]["date"] == "2026-11-06")
        self.assertTrue(task["data"]["personal_generated"])
        self.assertEqual(task["data"]["end_date"], "2026-11-30")
        self.assertEqual(
            (await self.request("get", {"table": "tasks", "id": task["id"]}))["result"][
                "id"
            ],
            task["id"],
        )
        self.connection.user = self.editor
        self.assertFalse(
            (await self.request("get", {"table": "tasks", "id": task["id"]}))["success"]
        )
        self.assertFalse(
            (
                await self.request(
                    "set_personal_task_completed",
                    {"id": task["id"], "revision": task["revision"], "completed": True},
                )
            )["success"]
        )
        self.assertFalse(
            (
                await self.request(
                    "postpone_personal_task",
                    {
                        "id": task["id"],
                        "revision": task["revision"],
                        "date": "2026-11-20",
                    },
                )
            )["success"]
        )
        editor_tasks = (await self.request("list", {"table": "tasks"}))["result"]
        editor_task = next(r for r in editor_tasks if r["data"]["date"] == "2026-11-06")
        completed = await self.request(
            "set_personal_task_completed",
            {
                "id": editor_task["id"],
                "revision": editor_task["revision"],
                "completed": True,
            },
        )
        self.assertTrue(completed["success"], completed)
        self.assertFalse(
            (
                await self.request(
                    "update",
                    {
                        "table": "tasks",
                        "id": editor_task["id"],
                        "revision": editor_task["revision"],
                        "data": {"completed": False},
                    },
                )
            )["success"]
        )
        reloaded = PersonalTasks(self.hass, self.hass.data[DOMAIN].worker)
        again = await reloaded.async_tasks(self.editor.id, date(2026, 11, 6), "de")
        self.assertEqual(
            next(r for r in again if r["id"] == editor_task["id"])["data"]["end_date"],
            "2026-11-30",
        )
        self.assertTrue(
            next(r for r in again if r["id"] == editor_task["id"])["data"]["completed"]
        )
        await runtime.coordinator.async_refresh()
        self.assertEqual(runtime.coordinator.data["tasks"], [])
        # Existing notifications deliver the pending task, not the completed one.
        self.connection.user = self.owner
        routes = [
            {
                "user_id": user.id,
                "kind": "push",
                "enabled": True,
                "service": "notify.test_local",
                "entity": "",
                "target": "",
            }
            for user in (self.editor, self.owner)
        ]
        routes.append(
            {
                "user_id": self.owner.id,
                "kind": "email",
                "enabled": True,
                "service": "notify.test_local",
                "entity": "",
                "target": "synthetic@example.invalid",
            }
        )
        result = await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notification_routes": routes,
                },
                "confirm": True,
            },
        )
        self.assertTrue(result["success"], result)
        await runtime.reminders.async_check(datetime(2026, 11, 6, 13, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 2)
        await runtime.reminders.async_check(datetime(2026, 11, 6, 14, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 2)
        # Keep existing window reservations to prevent upgrade duplicates.
        key = f"window:{window['id']}:2026-11-06"
        self.assertFalse(
            await self.hass.data[DOMAIN].worker.async_call(
                "claim_reminder",
                key
                + ":route:"
                + hashlib.sha256(
                    json.dumps(["notify.test_local", "", ""]).encode()
                ).hexdigest()[:24],
                "compatibility",
            )
        )
        latest = (await self.request("get", {"table": "tasks", "id": task["id"]}))[
            "result"
        ]
        with patch.object(
            runtime.reminders.planner.stores[self.owner.id],
            "async_save",
            new=AsyncMock(side_effect=OSError("Synthetic storage failure")),
        ):
            failed = await self.request(
                "set_personal_task_completed",
                {"id": task["id"], "revision": latest["revision"], "completed": True},
            )
            self.assertFalse(failed["success"])
        self.assertFalse(
            (await self.request("get", {"table": "tasks", "id": task["id"]}))["result"][
                "data"
            ]["completed"]
        )
        with patch(
            "homeassistant.helpers.storage.write_utf8_file_atomic",
            side_effect=WriteError("Synthetic disk failure"),
        ):
            with self.assertLogs("homeassistant.helpers.storage", level="ERROR"):
                failed = await self.request(
                    "set_personal_task_completed",
                    {
                        "id": task["id"],
                        "revision": latest["revision"],
                        "completed": True,
                    },
                )
                self.assertFalse(failed["success"])
        self.assertFalse(
            (await self.request("get", {"table": "tasks", "id": task["id"]}))["result"][
                "data"
            ]["completed"]
        )
        self.connection.user = original

    async def test_one_private_archive_failure_does_not_stop_other_notifications(
        self,
    ) -> None:
        plant = (
            await self.request(
                "create",
                {"table": "plants", "data": {"name": "Synthetic healthy plan"}},
            )
        )["result"]
        await self.request(
            "create",
            {
                "table": "growing_windows",
                "data": {
                    "plant_id": plant["id"],
                    "activity": "care",
                    "environment": "outdoors",
                    "start_month": 11,
                    "start_day": 6,
                    "end_month": 11,
                    "end_day": 30,
                },
            },
        )
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Shared work survives",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        routes = [
            {
                "user_id": user.id,
                "kind": "push",
                "enabled": True,
                "service": "notify.test_local",
                "entity": "",
                "target": "",
            }
            for user in (self.owner, self.editor)
        ]
        await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notification_routes": routes,
                },
                "confirm": True,
            },
        )
        reminder: Reminders = self.hass.data[f"{DOMAIN}_runtime"].reminders
        original = reminder.planner.async_tasks

        async def unavailable(
            user_id: str, *args: Any, **kwargs: Any
        ) -> list[dict[str, Any]]:
            if user_id == self.editor.id:
                raise StorageError("Synthetic private archive failure")
            return await original(user_id, *args, **kwargs)

        with patch.object(reminder.planner, "async_tasks", new=unavailable):
            with self.assertLogs(
                "custom_components.garden_planner.reminders", level="ERROR"
            ):
                await reminder.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 2)

    async def test_reload_drains_personal_completion_before_closing_storage(
        self,
    ) -> None:
        plant = (
            await self.request(
                "create", {"table": "plants", "data": {"name": "Synthetic reload work"}}
            )
        )["result"]
        await self.request(
            "create",
            {
                "table": "growing_windows",
                "data": {
                    "plant_id": plant["id"],
                    "activity": "care",
                    "environment": "outdoors",
                    "start_month": 11,
                    "start_day": 6,
                    "end_month": 11,
                    "end_day": 30,
                },
            },
        )
        runtime: Runtime = self.hass.data[f"{DOMAIN}_runtime"]
        service = self.hass.data[DOMAIN]
        actor = Actor(self.owner.id, is_admin=True)
        task = (await service.async_execute("list", {"table": "tasks"}, actor))[0]
        original = runtime.reminders.planner.async_tasks
        entered, release, closed = asyncio.Event(), asyncio.Event(), asyncio.Event()

        async def delayed(
            user_id: str, *args: Any, **kwargs: Any
        ) -> list[dict[str, Any]]:
            rows = await original(user_id, *args, **kwargs)
            entered.set()
            await release.wait()
            return rows

        original_close = service.worker.async_close

        async def observed_close() -> None:
            self.assertTrue(completion.done())
            closed.set()
            await original_close()

        await runtime.coordinator.async_shutdown()
        with (
            patch.object(runtime.coordinator, "async_shutdown", new=AsyncMock()),
            patch.object(runtime.reminders.planner, "async_tasks", new=delayed),
            patch.object(service.worker, "async_close", new=observed_close),
        ):
            completion = asyncio.create_task(
                service.async_execute(
                    "set_personal_task_completed",
                    {"id": task["id"], "revision": task["revision"], "completed": True},
                    actor,
                )
            )
            await asyncio.wait_for(entered.wait(), 5)
            shutdown = asyncio.create_task(runtime.close())
            await asyncio.sleep(0)
            self.assertTrue(runtime.closing)
            self.assertFalse(closed.is_set())
            release.set()
            result = await completion
            self.assertTrue(result["data"]["completed"])
            await shutdown
            self.assertTrue(closed.is_set())
        self.assertTrue(
            runtime.reminders.planner.records[self.owner.id][task["id"]]["data"][
                "completed"
            ]
        )

    async def test_invalid_private_task_store_is_not_silently_recreated(self) -> None:
        planner = PersonalTasks(self.hass, self.hass.data[DOMAIN].worker)
        with patch(
            "custom_components.garden_planner.personal_tasks.Store.async_load",
            new=AsyncMock(return_value={"unexpected": "data"}),
        ):
            with self.assertRaises(StorageError):
                await planner.async_tasks(self.owner.id, date(2026, 11, 6), "de")
        self.assertNotIn(self.owner.id, planner.records)

    async def test_personal_tasks_do_not_leak_to_shared_channel(self) -> None:
        plant = (
            await self.request(
                "create",
                {"table": "plants", "data": {"name": "Synthetic private work"}},
            )
        )["result"]
        await self.request(
            "create",
            {
                "table": "growing_windows",
                "data": {
                    "plant_id": plant["id"],
                    "activity": "direct",
                    "environment": "outdoors",
                    "start_month": 11,
                    "start_day": 6,
                    "end_month": 11,
                    "end_day": 30,
                },
            },
        )
        await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "shared_channel_enabled": True,
                    "notify_service": "notify.test_local",
                },
                "confirm": True,
            },
        )
        reminder: Reminders = self.hass.data[f"{DOMAIN}_runtime"].reminders
        await reminder.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        self.assertEqual(self.delivered, [])
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Shared manual work",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        await reminder.async_check(datetime(2026, 11, 6, 13, tzinfo=UTC))
        self.assertEqual(len(self.delivered), 1)

    async def test_panel_and_static_code_are_registered_automatically(self) -> None:
        panels = self.hass.data[DATA_PANELS]
        self.assertIn("garden-planner", panels)
        config = panels["garden-planner"].config
        assert config is not None
        self.assertIn("garden-planner.js?v=", config["_panel_custom"]["module_url"])
        client = TestClient(TestServer(self.hass.http.app))
        await client.start_server()
        try:
            response = await client.get("/garden_planner_static/garden-planner.js")
            self.assertEqual(response.status, 200)
            self.assertIn("garden-planner-panel", await response.text())
            response = await client.get(
                "/garden_planner_static/../garden_planner.sqlite3"
            )
            self.assertNotEqual(response.status, 200)
        finally:
            await client.close()

    async def test_ai_progress_is_owned_and_does_not_broadcast_private_events(
        self,
    ) -> None:
        await self.request("ai_config")
        runtime = self.hass.data[RUNTIME_KEY]
        token = runtime.ai.remember(
            self.connection.user.id, choices=[], settings=runtime.ai.settings()
        )
        self.sequence += 1
        mid = self.sequence
        self.connection.async_handle(
            {"id": mid, "type": "garden_planner/ai_progress", "token": token}
        )
        await self.hass.async_block_till_done()
        self.assertTrue(next(m for m in self.messages if m["id"] == mid)["success"])
        event = {
            "user_id": self.connection.user.id,
            "token": token,
            "step": 2,
            "total": 6,
            "phase": "profile",
            "environment": "",
            "correction": False,
        }
        async_dispatcher_send(
            self.hass, SIGNAL_AI_PROGRESS, {**event, "user_id": "different-user"}
        )
        async_dispatcher_send(
            self.hass, SIGNAL_AI_PROGRESS, {**event, "token": "different-token"}
        )
        async_dispatcher_send(self.hass, SIGNAL_AI_PROGRESS, event)
        await self.hass.async_block_till_done()
        events = [m for m in self.messages if m["id"] == mid and m["type"] == "event"]
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["event"]["step"], 2)
        self.assertNotIn("user_id", events[0]["event"])
        other = self.connect(admin=True)
        self.addCleanup(other.async_handle_close)
        other.async_handle(
            {"id": mid + 100, "type": "garden_planner/ai_progress", "token": token}
        )
        await self.hass.async_block_till_done()
        response = next(m for m in self.messages if m["id"] == mid + 100)
        self.assertFalse(response["success"])
        self.assertEqual(response["error"]["code"], "ai_preview_expired")
        self.connection.subscriptions.pop(mid)()
        async_dispatcher_send(self.hass, SIGNAL_AI_PROGRESS, event)
        await self.hass.async_block_till_done()
        self.assertEqual(
            len([m for m in self.messages if m["id"] == mid and m["type"] == "event"]),
            1,
        )

    async def test_duplicate_name_is_preserved_in_ws_and_http_errors(self) -> None:
        service = self.hass.data[DOMAIN]
        original = service.host_handler
        service.host_handler = AsyncMock(
            side_effect=DuplicatePlantError("Galium odoratum")
        )
        params = {"token": "synthetic", "confirm": True, "images": {}}

        @web.middleware
        async def auth(
            request: web.Request,
            handler: Callable[[web.Request], Awaitable[web.StreamResponse]],
        ) -> web.StreamResponse:
            if request.headers.get("X-Test-User") == "owner":
                request[KEY_AUTHENTICATED] = True
                request[KEY_HASS_USER] = self.owner
            return await handler(request)

        self.hass.http.app.middlewares.append(auth)
        client = TestClient(TestServer(self.hass.http.app))
        await client.start_server()
        try:
            ws_response = await self.request("ai_commit", params)
            self.assertEqual(ws_response["error"]["code"], "plant_exists")
            self.assertEqual(
                ws_response["error"]["translation_placeholders"]["name"],
                "Galium odoratum",
            )
            response = await client.post(
                "/api/garden_planner/exchange",
                headers={"X-Test-User": "owner"},
                json={"operation": "ai_commit", "parameters": params},
            )
            self.assertEqual(response.status, 400)
            self.assertEqual(
                (await response.json())["translation_placeholders"]["name"],
                "Galium odoratum",
            )
        finally:
            service.host_handler = original
            await client.close()

    async def test_exchange_uses_real_ha_bearer_authentication(self) -> None:
        """The endpoint never accepts missing, invalid, or expired HA tokens."""
        await async_setup_auth(self.hass, self.hass.http.app)
        refresh = await self.hass.auth.async_create_refresh_token(
            self.owner, client_id="http://localhost/"
        )
        valid = self.hass.auth.async_create_access_token(refresh)
        # Mint an already-expired access token, without real credentials/network.
        with patch("homeassistant.auth.time.time", return_value=1):
            expired = self.hass.auth.async_create_access_token(refresh)
        client = TestClient(TestServer(self.hass.http.app))
        await client.start_server()
        try:
            url = "/api/garden_planner/exchange"
            payload = {"operation": "list", "parameters": {"table": "plants"}}
            for token in (None, "synthetic-invalid-token", expired):
                headers = {"Authorization": f"Bearer {token}"} if token else {}
                response = await client.post(url, headers=headers, json=payload)
                self.assertEqual(response.status, 401)
            response = await client.post(
                url, headers={"Authorization": f"Bearer {valid}"}, json=payload
            )
            self.assertEqual(response.status, 200)
            self.assertIsInstance(await response.json(), list)
            # Authentication does not grant Garden Planner write permissions.
            reader_refresh = await self.hass.auth.async_create_refresh_token(
                self.editor, client_id="http://localhost/"
            )
            reader_token = self.hass.auth.async_create_access_token(reader_refresh)
            response = await client.post(
                url,
                headers={"Authorization": f"Bearer {reader_token}"},
                json={"operation": "ai_commit", "parameters": {}},
            )
            self.assertEqual(response.status, 400)
            self.assertEqual((await response.json())["code"], "unauthorized")
        finally:
            await client.close()

    async def test_http_auth_and_large_file_transport(self) -> None:
        @web.middleware
        async def auth(
            request: web.Request,
            handler: Callable[[web.Request], Awaitable[web.StreamResponse]],
        ) -> web.StreamResponse:
            who = request.headers.get("X-Test-User")
            if who:
                request[KEY_AUTHENTICATED] = True
                request[KEY_HASS_USER] = self.owner if who == "owner" else self.editor
            return await handler(request)

        self.hass.http.app.middlewares.append(auth)
        client = TestClient(TestServer(self.hass.http.app))
        await client.start_server()
        try:
            url = "/api/garden_planner/exchange"
            response = await client.post(url, json={"operation": "export"})
            self.assertEqual(response.status, 401)
            response = await client.post(
                url, headers={"X-Test-User": "reader"}, json={"operation": "export"}
            )
            self.assertEqual(response.status, 400)
            self.assertEqual((await response.json())["code"], "unauthorized")
            response = await client.post(
                url,
                headers={"X-Test-User": "reader"},
                json={"operation": "list", "parameters": {"table": "plants"}},
            )
            self.assertEqual(response.status, 200)
            response = await client.post(
                url, headers={"X-Test-User": "reader"}, json={"operation": "snapshot"}
            )
            self.assertEqual(response.status, 200)
            self.assertIn("plants", await response.json())
            # Exceeds HA's 16MiB read() limit; our transport still bounds it.
            large = io.BytesIO(
                json.dumps(
                    {
                        "operation": "preview_import",
                        "parameters": {"payload": "x" * (17 * 1024 * 1024)},
                    }
                ).encode()
            )
            response = await client.post(
                url,
                headers={"X-Test-User": "owner", "Content-Type": "application/json"},
                data=large,
            )
            self.assertEqual(response.status, 400)
            self.assertEqual((await response.json())["code"], "invalid_import")
            response = await client.post(
                url, headers={"X-Test-User": "owner"}, json={"operation": "export"}
            )
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            self.assertIn("tables", await response.json())

            # Resumable staging uses the authenticated HTTP endpoint as well.
            async def upload(
                operation: str, parameters: dict[str, Any], who: str = "owner"
            ) -> ClientResponse:
                return await client.post(
                    url,
                    headers={"X-Test-User": who},
                    json={"operation": operation, "parameters": parameters},
                )

            payload = json.dumps({"invalid": "preview only"}).encode()
            begin = {"size": len(payload), "mode": "replace", "request_id": "b" * 32}
            denied = await upload("import_upload_begin", begin, "reader")
            self.assertEqual(denied.status, 400)
            self.assertEqual((await denied.json())["code"], "unauthorized")
            started = await upload("import_upload_begin", begin)
            self.assertEqual(started.status, 200)
            upload_id = await started.json()
            repeated = await upload("import_upload_begin", begin)
            self.assertEqual(await repeated.json(), upload_id)
            chunk = {
                "id": upload_id,
                "offset": 0,
                "chunk": base64.b64encode(payload).decode(),
            }
            for _ in range(2):
                sent = await upload("import_upload_chunk", chunk)
                self.assertEqual(sent.status, 200)
                self.assertEqual(await sent.json(), len(payload))
            position = await upload("import_upload_position", {"id": upload_id})
            self.assertEqual(await position.json(), len(payload))
            prepared = await upload(
                "import_upload_prepare",
                {"id": upload_id, "checksum": zlib.crc32(payload)},
            )
            self.assertEqual(prepared.status, 200)
            for _ in range(100):
                ready = await upload("import_upload_result", {"id": upload_id})
                if ready.status != 200:
                    break
                await asyncio.sleep(0.01)
            self.assertEqual(ready.status, 400)
            self.assertEqual((await ready.json())["code"], "invalid_import")
            cancelled = await upload("import_upload_cancel", {"id": upload_id})
            self.assertEqual(cancelled.status, 200)
            from PIL import Image

            original = io.BytesIO()
            Image.new("RGB", (3000, 1500), "green").save(
                original, format="JPEG", dpi=(300, 300)
            )
            raw = original.getvalue()
            data = "data:image/jpeg;base64," + base64.b64encode(raw).decode()
            denied = await upload("stage_image", {"image": data}, "reader")
            self.assertEqual(denied.status, 400)
            staged = await upload("stage_image", {"image": data})
            self.assertEqual(staged.status, 200)
            reference = await staged.json()
            record = (
                await self.request(
                    "create",
                    {
                        "table": "plants",
                        "data": {"name": "Original JPEG", "image_data": reference},
                    },
                )
            )["result"]
            original_response = await upload(
                "original_image", {"table": "plants", "id": record["id"]}
            )
            self.assertEqual((await original_response.json())["image_data"], data)
            archive_response = await upload("export_archive", {})
            self.assertEqual(archive_response.status, 200)
            with zipfile.ZipFile(io.BytesIO(await archive_response.read())) as archive:
                self.assertEqual(
                    archive.read("images/" + reference.removeprefix("gp-image:")), raw
                )
            denied = await upload("export_archive", {}, "reader")
            self.assertEqual(denied.status, 400)
            # AI image batches use the same bounded authenticated transport.
            # Domain image validation is tested separately; isolate routing here.
            service = self.hass.data[DOMAIN]
            original_handler = service.host_handler
            handler = AsyncMock(return_value={"id": "saved"})
            service.host_handler = handler
            try:
                params = {
                    "token": "synthetic",
                    "confirm": True,
                    "images": {"plant": "x" * (17 * 1024 * 1024)},
                }
                response = await client.post(
                    url,
                    headers={
                        "X-Test-User": "reader",
                        "Content-Type": "application/json",
                    },
                    data=io.BytesIO(
                        json.dumps(
                            {"operation": "ai_commit", "parameters": params}
                        ).encode()
                    ),
                )
                self.assertEqual(response.status, 400)
                self.assertEqual((await response.json())["code"], "unauthorized")
                handler.assert_not_awaited()
                response = await client.post(
                    url,
                    headers={
                        "X-Test-User": "owner",
                        "Content-Type": "application/json",
                    },
                    data=io.BytesIO(
                        json.dumps(
                            {"operation": "ai_commit", "parameters": params}
                        ).encode()
                    ),
                )
                self.assertEqual(response.status, 200)
                self.assertEqual(await response.json(), {"id": "saved"})
                handler.assert_awaited_once()
            finally:
                service.host_handler = original_handler
        finally:
            await client.close()

    async def test_editor_grants_and_options_require_admin(self) -> None:
        response = await self.request("get_settings")
        self.assertFalse(response["result"]["settings"]["reminders_enabled"])
        settings = {**DEFAULT_OPTIONS, "writers": [self.editor.id]}
        response = await self.request(
            "set_settings", {"settings": settings, "confirm": True}
        )
        self.assertTrue(response["success"])
        self.connection.user = self.editor
        self.assertTrue((await self.request("capabilities"))["result"]["can_edit"])
        self.assertTrue(
            (
                await self.request(
                    "create", {"table": "plants", "data": {"name": "Granted crop"}}
                )
            )["success"]
        )
        self.assertEqual(
            (
                await self.request(
                    "set_settings", {"settings": settings, "confirm": True}
                )
            )["error"]["code"],
            "unauthorized",
        )
        self.assertEqual(
            (await self.request("backup"))["error"]["code"], "unauthorized"
        )

    async def test_user_routes_deliver_independently_and_deduplicate(self) -> None:
        user2 = await self.hass.auth.async_create_user("Synthetic two")
        user3 = await self.hass.auth.async_create_user("Synthetic three")
        calls: list[tuple[str, dict[str, Any]]] = []

        async def record(call: ServiceCall) -> None:
            calls.append((call.service, dict(call.data)))

        for name in ("push_one", "push_two", "push_three", "email", "send_message"):
            self.hass.services.async_register("notify", name, record)
        self.hass.states.async_set("notify.email_three", "unknown")

        def route(
            user_id: str, kind: str, service: str, entity: str = "", target: str = ""
        ) -> dict[str, Any]:
            return {
                "user_id": user_id,
                "kind": kind,
                "enabled": True,
                "service": service,
                "entity": entity,
                "target": target,
            }

        routes = [
            route(self.editor.id, "push", "notify.push_one"),
            route(user2.id, "push", "notify.push_two"),
            route(user3.id, "push", "notify.push_three"),
            route(
                self.editor.id, "email", "notify.email", target="one@example.invalid"
            ),
            route(
                user3.id, "email", "notify.send_message", entity="notify.email_three"
            ),
        ]
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Route test",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        response = await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notification_routes": routes,
                },
                "confirm": True,
            },
        )
        self.assertTrue(response["success"], response)
        reminder: Reminders = self.hass.data[f"{DOMAIN}_runtime"].reminders
        await reminder.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        await reminder.async_check(datetime(2026, 11, 6, 13, tzinfo=UTC))
        self.assertEqual(len(calls), 5)
        self.assertEqual(
            [data["target"] for service, data in calls if service == "email"],
            [["one@example.invalid"]],
        )
        self.assertEqual(
            [data["entity_id"] for service, data in calls if service == "send_message"],
            ["notify.email_three"],
        )
        # Overlapping recipients to the same destination never double-send.
        routes[1]["service"] = "notify.push_one"
        response = await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notification_routes": routes,
                },
                "confirm": True,
            },
        )
        self.assertTrue(response["success"])
        await reminder.async_check(datetime(2026, 11, 6, 14, tzinfo=UTC))
        self.assertEqual(len(calls), 5)
        # A revoked user cannot read through the real websocket command boundary.
        response = await self.request(
            "set_settings",
            {"settings": {**DEFAULT_OPTIONS, "readers": []}, "confirm": True},
        )
        self.assertTrue(response["success"])
        self.connection.user = self.editor
        self.assertEqual(
            (await self.request("list", {"table": "plants"}))["error"]["code"],
            "unauthorized",
        )

    async def test_failed_route_does_not_block_healthy_route_or_retry(self) -> None:
        calls: list[str] = []

        async def failing(call: ServiceCall) -> None:
            calls.append("failed")
            raise RuntimeError("Synthetic route failure")

        async def healthy(call: ServiceCall) -> None:
            calls.append("healthy")

        self.hass.services.async_register("notify", "route_failing", failing)
        self.hass.services.async_register("notify", "route_healthy", healthy)
        user2 = await self.hass.auth.async_create_user("Synthetic healthy recipient")
        routes = [
            {
                "user_id": self.editor.id,
                "kind": "push",
                "enabled": True,
                "service": "notify.route_failing",
                "entity": "",
                "target": "",
            },
            {
                "user_id": user2.id,
                "kind": "push",
                "enabled": True,
                "service": "notify.route_healthy",
                "entity": "",
                "target": "",
            },
        ]
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Independent routes",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        response = await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notification_routes": routes,
                },
                "confirm": True,
            },
        )
        self.assertTrue(response["success"], response)
        reminder: Reminders = self.hass.data[f"{DOMAIN}_runtime"].reminders
        with self.assertLogs(
            "custom_components.garden_planner.reminders", level="ERROR"
        ):
            await reminder.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        await reminder.async_check(datetime(2026, 11, 6, 13, tzinfo=UTC))
        self.assertEqual(calls, ["failed", "healthy"])
        self.assertEqual(
            sorted(r["state"] for r in (await self.request("reminder_log"))["result"]),
            ["sent", "uncertain"],
        )

    async def test_native_options_form_and_validation(self) -> None:
        flow = GardenOptionsFlow()
        flow.hass = self.hass
        flow.handler = self.entry.entry_id
        self.assertEqual((await flow.async_step_init())["type"], "form")
        invalid = {
            **DEFAULT_OPTIONS,
            "reminders_enabled": True,
            "notify_service": "notify.missing",
        }
        self.assertEqual(
            (await flow.async_step_init(invalid))["errors"],
            {"base": "invalid_settings"},
        )
        result = await flow.async_step_init({**DEFAULT_OPTIONS, "lead_days": 7})
        self.assertEqual(result["type"], "create_entry")
        self.assertEqual(result["data"]["lead_days"], 7)

    async def test_aggregate_sensor_and_calendar_match_real_records(self) -> None:
        plant = (
            await self.request(
                "create", {"table": "plants", "data": {"name": "Observed crop"}}
            )
        )["result"]
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Check crop",
                    "date": "2026-12-31",
                    "activity": "care",
                },
            },
        )
        await self.request(
            "create",
            {
                "table": "cultivations",
                "data": {
                    "plant_id": plant["id"],
                    "date": "2027-01-01",
                    "method": "direct",
                },
            },
        )
        runtime: Runtime = self.hass.data[f"{DOMAIN}_runtime"]
        await runtime.coordinator.async_refresh()
        sensor = GardenCount(runtime.coordinator, self.entry, "plants")
        self.assertEqual(sensor.native_value, 1)
        calendar = GardenCalendar(runtime.coordinator, self.entry)
        events = await calendar.async_get_events(
            self.hass,
            datetime(2026, 12, 31, tzinfo=UTC),
            datetime(2027, 1, 2, tzinfo=UTC),
        )
        self.assertEqual(len(events), 2)
        self.assertTrue(all(e.all_day for e in events))
        self.assertTrue(
            any(e.summary == "Check crop" and e.end == date(2027, 1, 1) for e in events)
        )

    async def test_reminders_default_off_and_persist_attempts_across_workers(
        self,
    ) -> None:
        runtime: Runtime = self.hass.data[f"{DOMAIN}_runtime"]
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Synthetic reminder",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        instant = datetime(2026, 11, 6, 12, tzinfo=UTC)
        await runtime.reminders.async_check(instant)
        self.assertEqual(self.delivered, [])
        response = await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notify_service": "notify.test_local",
                },
                "confirm": True,
            },
        )
        self.assertTrue(response["success"])
        await runtime.reminders.async_check(instant)
        await runtime.reminders.async_check(instant + timedelta(minutes=15))
        self.assertEqual(len(self.delivered), 1)
        other = PlannerWorker(Path(self.temp.name) / DOMAIN)
        await other.async_open()
        try:
            self.assertEqual(
                (await other.async_call("reminder_log"))[0]["state"], "sent"
            )
            self.assertFalse(
                await other.async_call(
                    "claim_reminder",
                    "task:"
                    + (
                        await runtime.service.worker.async_call("list_records", "tasks")
                    )[0]["id"]
                    + ":2026-11-06",
                    "Do not repeat",
                )
            )
        finally:
            await other.async_close()

    async def test_unknown_or_failed_channel_is_never_automatically_retried(
        self,
    ) -> None:
        attempts = []

        async def failing(call: ServiceCall) -> None:
            attempts.append(1)
            raise RuntimeError("Synthetic channel uncertainty")

        self.hass.services.async_register("notify", "failing", failing)
        await self.request(
            "create",
            {
                "table": "tasks",
                "data": {
                    "title": "Only once",
                    "date": "2026-11-06",
                    "activity": "care",
                },
            },
        )
        await self.request(
            "set_settings",
            {
                "settings": {
                    **DEFAULT_OPTIONS,
                    "reminders_enabled": True,
                    "notify_service": "notify.failing",
                },
                "confirm": True,
            },
        )
        reminder: Reminders = self.hass.data[f"{DOMAIN}_runtime"].reminders
        with self.assertLogs(
            "custom_components.garden_planner.reminders", level="ERROR"
        ):
            await reminder.async_check(datetime(2026, 11, 6, 12, tzinfo=UTC))
        await reminder.async_check(datetime(2026, 11, 6, 13, tzinfo=UTC))
        self.assertEqual(attempts, [1])
        self.assertEqual(
            (await self.request("reminder_log"))["result"][0]["state"], "uncertain"
        )


if __name__ == "__main__":
    unittest.main()


class ReminderDateTests(unittest.TestCase):
    """Seasonal openings are dates, including winter and leap-year boundaries."""

    def planned(
        self, data: dict[str, Any], today: date, lead: int, language: str
    ) -> list[tuple[str, dict[str, Any]]]:
        plants = data.get("plants", [{"id": "p", "data": {"name": "Crop"}}])
        windows = data.get("growing_windows", [])
        cells = selections(availability(plants, windows), {})
        tasks = visible(
            reconcile({}, plants, windows, cells, "user", today, language, "now")
        )
        return candidates({"tasks": tasks}, today, lead)

    def test_window_opening_catchup_and_archive(self) -> None:
        data: dict[str, Any] = {
            "plants": [{"id": "p", "data": {"name": "Crop"}}],
            "growing_windows": [
                {
                    "id": "w",
                    "data": {
                        "plant_id": "p",
                        "activity": "direct",
                        "start_month": 12,
                        "start_day": 31,
                        "end_month": 2,
                        "end_day": 1,
                    },
                }
            ],
        }
        self.assertEqual(candidates(data, date(2027, 1, 1), 0), [])
        [(key, task)] = self.planned(data, date(2027, 1, 1), 0, "en")
        self.assertEqual(key, "window:w:2026-12-31")
        self.assertEqual(task["end_date"], "2027-02-01")
        from custom_components.garden_planner.reminders import email_content

        _, plain, html = email_content({**task, "notes": "<Laub> & Reisig"}, "de")
        self.assertIn("31.12.2026 – 01.02.2027", plain)
        self.assertIn("&lt;Laub&gt; &amp; Reisig", html)
        self.assertNotIn("href=", html)
        _, plain, _ = email_content({**task, "end_date": task["date"]}, "de")
        self.assertIn("Termin: 31.12.2026", plain)
        self.assertEqual(self.planned(data, date(2027, 1, 8), 0, "de"), [])
        data["plants"][0]["data"]["archived"] = True
        self.assertEqual(self.planned(data, date(2027, 1, 1), 0, "de"), [])

    def test_leap_day_and_lead_time(self) -> None:
        data = {
            "growing_windows": [
                {
                    "id": "leap",
                    "data": {
                        "plant_id": "p",
                        "activity": "indoors",
                        "start_month": 2,
                        "start_day": 29,
                        "end_month": 2,
                        "end_day": 29,
                    },
                }
            ]
        }
        self.assertEqual(self.planned(data, date(2027, 2, 28), 3, "de"), [])
        self.assertEqual(len(self.planned(data, date(2028, 2, 27), 2, "de")), 1)
        self.assertEqual(self.planned(data, date(2028, 2, 27), 1, "de"), [])
