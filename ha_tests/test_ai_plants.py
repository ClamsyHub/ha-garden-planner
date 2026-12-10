"""Exercise the HA service contract and selectors without paid provider calls."""

import tempfile
import unittest
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.helpers import selector

from custom_components.garden_planner.ai_plants import (
    MASTER_STRUCTURE,
    NEIGHBOR_STRUCTURE,
    PERIOD_STRUCTURE,
    PROFILE_STRUCTURE,
    AIError,
    PlantAssistant,
)


class AITaskAdapterTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_service_registry_selectors_and_user_context(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            hass = HomeAssistant(directory)
            hass.states.async_set("ai_task.example", "idle")
            received: list[ServiceCall] = []

            async def provider(call: ServiceCall) -> dict[str, Any]:
                received.append(call)
                for field in call.data["structure"].values():
                    # Instantiate real HA selectors, including nested object fields.
                    selector.selector(field["selector"])
                return {"data": {"synthetic": True}}

            hass.services.async_register(
                "ai_task",
                "generate_data",
                provider,
                supports_response=SupportsResponse.ONLY,
            )
            entry = SimpleNamespace(options={"ai_entity": "ai_task.example"})
            assistant = PlantAssistant(hass, entry, None)
            for structure in (
                None,
                PROFILE_STRUCTURE,
                MASTER_STRUCTURE,
                PERIOD_STRUCTURE,
                NEIGHBOR_STRUCTURE,
            ):
                self.assertEqual(
                    await assistant.generate("Synthetic test", "test-user", structure),
                    {"synthetic": True},
                )
                call = received[-1]
                self.assertEqual(call.context.user_id, "test-user")
                self.assertEqual(call.data["entity_id"], "ai_task.example")
            await hass.async_block_till_done()

    async def test_provider_and_timeout_failures_have_safe_distinct_codes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            hass = HomeAssistant(directory)
            hass.states.async_set("ai_task.example", "idle")
            assistant = PlantAssistant(
                hass, SimpleNamespace(options={"ai_entity": "ai_task.example"}), None
            )

            async def fail(call: ServiceCall) -> dict[str, Any]:
                raise RuntimeError("Synthetic private provider detail")

            hass.services.async_register(
                "ai_task",
                "generate_data",
                fail,
                supports_response=SupportsResponse.ONLY,
            )
            with self.assertLogs(
                "custom_components.garden_planner.ai_plants", level="WARNING"
            ) as log:
                with self.assertRaises(AIError) as failure:
                    await assistant.generate("Synthetic", "test-user")
            self.assertEqual(failure.exception.code, "ai_provider_error")
            self.assertNotIn("private provider detail", " ".join(log.output))
            with patch(
                "custom_components.garden_planner.ai_plants.asyncio.timeout",
                side_effect=TimeoutError,
            ):
                with self.assertRaises(AIError) as timeout:
                    await assistant.generate("Synthetic", "test-user")
            self.assertEqual(timeout.exception.code, "ai_timeout")
            await hass.async_block_till_done()

    async def test_editor_images_use_drafts_and_never_write_records(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            hass = HomeAssistant(directory)
            hass.states.async_set("ai_task.image", "idle")
            received: list[ServiceCall] = []

            async def provider(call: ServiceCall) -> dict[str, Any]:
                received.append(call)
                return {"url": "/ai_task/images/synthetic.png"}

            hass.services.async_register(
                "ai_task",
                "generate_image",
                provider,
                supports_response=SupportsResponse.ONLY,
            )
            plant = {
                "id": "plant-id",
                "data": {
                    "name": "Feige",
                    "botanical_name": "Ficus carica",
                    "description": "Fruchttragendes Gehölz",
                    "image_data": "do-not-transmit",
                },
            }
            worker = SimpleNamespace(async_call=AsyncMock(return_value=plant))
            entry = SimpleNamespace(
                options={"ai_image_entity": "ai_task.image", "language": "de"}
            )
            assistant = PlantAssistant(hass, entry, worker)
            result = await assistant.execute(
                "ai_editor_image", {"kind": "plant", "plant": plant["data"]}, "editor"
            )
            self.assertEqual(result["url"], "/ai_task/images/synthetic.png")
            self.assertIn("Ficus carica", received[-1].data["instructions"])
            self.assertNotIn("do-not-transmit", received[-1].data["instructions"])
            worker.async_call.assert_not_awaited()
            self.assertEqual(received[-1].context.user_id, "editor")
            window = {
                "activity": "prune",
                "environment": "outdoors",
                "start_month": 3,
                "start_day": 1,
                "end_month": 4,
                "end_day": 30,
                "notes": "Tote und kreuzende Triebe am Ansatz entfernen.",
            }
            await assistant.execute(
                "ai_editor_image",
                {"kind": "prune", "plant_id": "plant-id", "window": window},
                "editor",
            )
            worker.async_call.assert_awaited_once_with("get", "plants", "plant-id")
            self.assertIn(window["notes"], received[-1].data["instructions"])
            self.assertIn("cream", received[-1].data["instructions"])
            before = len(received)
            with self.assertRaisesRegex(AIError, "Plant details are incomplete"):
                await assistant.execute(
                    "ai_editor_image",
                    {"kind": "plant", "plant": {"name": "Unklar"}},
                    "editor",
                )
            with self.assertRaisesRegex(AIError, "Pruning guidance is incomplete"):
                await assistant.execute(
                    "ai_editor_image",
                    {
                        "kind": "prune",
                        "plant_id": "plant-id",
                        "window": {**window, "notes": "Rückschnitt"},
                    },
                    "editor",
                )
            self.assertEqual(len(received), before)
            await hass.async_block_till_done()
