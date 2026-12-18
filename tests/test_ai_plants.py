"""AI proposals remain private drafts; validated commits are atomic."""

import copy
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from custom_components.garden_planner.ai_plants import (
    AIError,
    PlantAssistant,
    parse_json,
    validate_profile,
)
from custom_components.garden_planner.models import DuplicatePlantError, ValidationError
from custom_components.garden_planner.options import validate_options
from custom_components.garden_planner.service import (
    Actor,
    AuthorizationError,
    PlannerService,
)
from custom_components.garden_planner.storage import Database, PlannerWorker


def profile() -> Any:
    return {
        "plant": {"name": "Test chives", "botanical_name": "Allium test"},
        "windows": [
            {
                "activity": "prune",
                "environment": "outdoors",
                "start_month": 1,
                "start_day": 15,
                "end_month": 2,
                "end_day": 28,
                "notes": "Example guidance",
            }
        ],
        "neighbors": {"good": ["Neighbor"], "bad": ["External neighbor"]},
        "warnings": "Synthetic test data; not horticultural advice.",
    }


def stage_responses(environments: list[str]) -> list[dict[str, Any]]:
    p = profile()
    stages = [{"plant": p["plant"], "warnings": p["warnings"]}]
    for environment in environments:
        stages.append(
            {
                "windows": [{**w, "environment": environment} for w in p["windows"]],
                "activity_review": {
                    key: "Reviewed"
                    for key in (
                        "indoors",
                        "direct",
                        "prick_out",
                        "transplant",
                        "care",
                        "fertilize",
                        "prune",
                        "harvest",
                        "other",
                    )
                },
                "warnings": "",
            }
        )
    stages.append(
        {
            "recommendations": [
                {
                    "name": "Neighbor",
                    "relation": "good",
                    "basis": "practical",
                    "reason": "Compatible site needs.",
                },
                {
                    "name": "External neighbor",
                    "relation": "bad",
                    "basis": "practical",
                    "reason": "Incompatible water requirements.",
                },
            ],
            "warnings": "",
        }
    )
    return stages


class AIValidationTests(unittest.TestCase):
    def test_german_review_labels(self) -> None:
        from custom_components.garden_planner.ai_plants import report_label

        self.assertEqual(report_label("outdoors", "de"), "Freiland")
        self.assertEqual(report_label("traditional", "de"), "traditionelle Empfehlung")
        self.assertEqual(report_label("practical", "en"), "practical")

    def test_ai_temperature_limits_are_not_copied_optima(self) -> None:
        for fields in (
            {
                "germination_optimal_min_c": 18,
                "germination_optimal_max_c": 20,
                "germination_max_c": 20,
            },
            {"germination_min_c": 18, "germination_optimal_min_c": 18},
        ):
            draft = profile()
            draft["plant"].update(fields)
            with self.subTest(fields=fields), self.assertRaises(AIError):
                validate_profile(draft)
        draft = profile()
        draft["plant"].update(
            {"germination_optimal_min_c": 18, "germination_optimal_max_c": 22}
        )
        self.assertEqual(
            validate_profile(draft)["plant"]["germination_optimal_max_c"], 22
        )

    def test_strict_profile_and_region_validation(self) -> None:
        self.assertEqual(validate_profile(profile()), profile())
        for change in (
            {"plant": {"name": "Invalid", "script": "run"}},
            {"windows": [{"activity": "prune"}]},
            {"neighbors": {"good": ["X"], "bad": ["x"]}},
        ):
            with self.subTest(change=change), self.assertRaises(ValidationError):
                validate_profile({**profile(), **change})
        for value in ("```json {} ```", "{}x", None):
            with self.assertRaises(AIError):
                parse_json(value)
        settings: Any
        for settings in (
            {"ai_entity": "sensor.fake"},
            {"region_country": []},
            {"region_country": "XX"},
            {"region_locality": "A\nB"},
            {"region_environment": "desert"},
        ):
            with self.subTest(settings=settings), self.assertRaises(ValidationError):
                validate_options(settings)

    def test_atomic_save_reciprocal_neighbors_and_duplicate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            self.addCleanup(db.close)
            neighbor = db.create("plants", {"name": "Neighbor"})
            p = profile()
            record = db.create_plant_profile(p["plant"], p["windows"], p["neighbors"])
            self.assertEqual(record["data"]["neighbor_good_ids"], [neighbor["id"]])
            self.assertIn(
                record["id"],
                db.get("plants", neighbor["id"])["data"]["neighbor_good_ids"],
            )
            self.assertEqual(
                record["data"]["neighbor_bad_names"], ["External neighbor"]
            )
            self.assertEqual(
                db.list_records("growing_windows")[0]["data"]["plant_id"], record["id"]
            )
            with self.assertRaises(ValidationError):
                db.create_plant_profile(p["plant"], p["windows"], p["neighbors"])
            self.assertEqual(len(db.list_records("plants")), 2)

    def test_window_write_failure_rolls_back_plant_and_neighbor(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            db = Database(Path(directory))
            db.open()
            self.addCleanup(db.close)
            neighbor = db.create("plants", {"name": "Neighbor"})
            insert = db._new

            def fail_window(table: Any, data: Any) -> Any:
                if table == "growing_windows":
                    raise ValidationError("Synthetic failure")
                return insert(table, data)

            p = profile()
            with (
                patch.object(db, "_new", side_effect=fail_window),
                self.assertRaises(ValidationError),
            ):
                db.create_plant_profile(p["plant"], p["windows"], p["neighbors"])
            self.assertEqual(db.list_records("plants"), [neighbor])
            self.assertEqual(db.list_records("growing_windows"), [])


class AssistantTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.worker = PlannerWorker(Path(self.temp.name))
        await self.worker.async_open()
        self.addAsyncCleanup(self.worker.async_close)
        self.entry = SimpleNamespace(
            options={
                "ai_entity": "ai_task.test",
                "region_country": "DE",
                "region_locality": "Example town",
            }
        )
        self.assistant = PlantAssistant(SimpleNamespace(), self.entry, self.worker)

    async def test_preparation_uses_managed_category_choices(self) -> None:
        category = await self.worker.async_call(
            "create", "plant_categories", {"name": "Beerenobst"}
        )
        await self.worker.async_call(
            "delete", "plant_categories", "flowers", 1, confirm=True
        )
        stages = stage_responses(["outdoors"])
        stages[0]["plant"]["category"] = category["data"]["category_value"]
        with patch.object(
            self.assistant, "generate", AsyncMock(side_effect=stages)
        ) as generate:
            value = await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "owner",
            )
        self.assertEqual(value["plant"]["category"], category["data"]["category_value"])
        prompt, _, structure = generate.call_args_list[0].args
        self.assertNotIn(
            "flowers",
            structure["plant"]["selector"]["object"]["fields"]["category"]["selector"][
                "select"
            ]["options"],
        )
        self.assertIn("Beerenobst", prompt)
        self.assertNotIn("category MUST be one of vegetables", prompt)
        self.assertIn(
            category["data"]["category_value"],
            structure["plant"]["selector"]["object"]["fields"]["category"]["selector"][
                "select"
            ]["options"],
        )

    async def test_woodruff_author_variants_preserve_selected_identity(
        self,
    ) -> None:
        stages = stage_responses(["outdoors"])
        stages[0]["plant"] = {
            "name": "Galium odoratum",
            "botanical_name": "Galium odoratum (L.) Scop.",
        }
        with patch.object(self.assistant, "generate", AsyncMock(side_effect=stages)):
            value = await self.assistant.prepare_profile(
                {"name": "Waldmeister", "botanical_name": "Galium odoratum"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertEqual(value["plant"]["name"], "Waldmeister")
        self.assertEqual(value["plant"]["botanical_name"], "Galium odoratum")

    async def test_calendar_correction_does_not_repeat_the_plant_stage(
        self,
    ) -> None:
        stages = stage_responses(["outdoors"])
        invalid = copy.deepcopy(stages[1])
        invalid["windows"][0]["start_month"] = 13
        generate = AsyncMock(side_effect=[stages[0], invalid, stages[1], stages[2]])
        with patch.object(self.assistant, "generate", generate):
            result = await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertEqual(generate.await_count, 4)
        self.assertIn("QUALITY CORRECTION", generate.call_args_list[2].args[0])
        self.assertEqual(result["windows"][0]["start_month"], 1)

    async def test_calendar_repair_is_bounded_and_reports_its_stage(self) -> None:
        stages = stage_responses(["outdoors"])
        invalid = copy.deepcopy(stages[1])
        invalid["windows"][0]["start_month"] = 13
        generate = AsyncMock(side_effect=[stages[0], invalid, invalid])
        with patch.object(self.assistant, "generate", generate):
            with self.assertRaises(AIError) as failure:
                await self.assistant.prepare_profile(
                    {"name": "Test chives", "botanical_name": "Allium test"},
                    {},
                    "de",
                    ["outdoors"],
                    [],
                    "writer",
                )
        self.assertEqual(failure.exception.code, "ai_invalid_periods")
        self.assertEqual(generate.await_count, 3)

    async def test_existing_species_is_named_before_paid_preparation(self) -> None:
        await self.worker.async_call(
            "create",
            "plants",
            {"name": "Galium odoratum", "botanical_name": "Galium odoratum (L.) Scop."},
        )
        token = self.assistant.remember(
            "writer",
            choices=[{"name": "Waldmeister", "botanical_name": "Galium odoratum"}],
            settings=self.assistant.settings(),
        )
        with patch.object(self.assistant, "generate", AsyncMock()) as generate:
            with self.assertRaises(DuplicatePlantError) as duplicate:
                await self.assistant.execute(
                    "ai_prepare",
                    {"token": token, "candidate": 0, "environments": ["outdoors"]},
                    "writer",
                )
        self.assertEqual(duplicate.exception.name, "Galium odoratum")
        generate.assert_not_awaited()
        with patch.object(self.assistant, "generate", AsyncMock()) as generate:
            with self.assertRaises(DuplicatePlantError):
                await self.assistant.execute(
                    "ai_identify", {"query": " galium odoratum "}, "writer"
                )
        generate.assert_not_awaited()

    async def test_progress_reports_actual_steps_for_selected_environments(
        self,
    ) -> None:
        events: list[dict[str, Any]] = []
        self.assistant.on_progress = events.append
        token = self.assistant.remember(
            "writer",
            choices=[{"name": "Test chives", "botanical_name": "Allium test"}],
            settings=self.assistant.settings(),
        )
        with patch.object(
            self.assistant,
            "generate",
            AsyncMock(side_effect=stage_responses(["outdoors", "cold_frame"])),
        ):
            await self.assistant.execute(
                "ai_prepare",
                {
                    "token": token,
                    "candidate": 0,
                    "environments": ["outdoors", "cold_frame"],
                },
                "writer",
            )
        self.assertEqual(
            [(e["step"], e["phase"]) for e in events],
            [
                (1, "catalog"),
                (2, "profile"),
                (3, "periods"),
                (4, "periods"),
                (5, "neighbors"),
                (6, "validate"),
            ],
        )
        self.assertTrue(
            all(
                e["total"] == 6 and e["user_id"] == "writer" and e["token"] == token
                for e in events
            )
        )
        self.assertEqual(events[2]["environment"], "outdoors")
        self.assertEqual(events[3]["environment"], "cold_frame")

    async def test_celery_forms_are_stable_and_do_not_create_plants(self) -> None:
        with patch.object(self.assistant, "generate", AsyncMock()) as generate:
            first = await self.assistant.execute(
                "ai_identify", {"query": "Sellerie"}, "writer"
            )
            second = await self.assistant.execute(
                "ai_identify", {"query": " Sellerie "}, "writer"
            )
        self.assertEqual(first["candidates"], second["candidates"])
        self.assertEqual(len(first["candidates"]), 3)
        self.assertEqual(first["status"], "ambiguous")
        self.assertNotEqual(first["token"], second["token"])
        generate.assert_not_awaited()
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])

    async def test_identification_cache_keeps_choices_but_not_ownership(self) -> None:
        response = {
            "status": "unique",
            "message": "Synthetic",
            "candidates": [
                {
                    "name": "Test",
                    "botanical_name": "Testus test",
                    "description": "Synthetic",
                }
            ],
        }
        with patch.object(
            self.assistant, "generate", AsyncMock(return_value=response)
        ) as generate:
            first = await self.assistant.execute(
                "ai_identify", {"query": "Test"}, "writer"
            )
            second = await self.assistant.execute(
                "ai_identify", {"query": "test"}, "other"
            )
        self.assertEqual(generate.await_count, 1)
        self.assertEqual(first["candidates"], second["candidates"])
        with self.assertRaises(AIError):
            self.assistant.draft(first["token"], "other")

    async def test_ai_language_is_per_preview_and_cache(self) -> None:
        self.entry.options["language"] = "de"
        choice = {
            "name": "Test chives",
            "botanical_name": "Allium test",
            "description": "Synthetic species",
        }
        response = {"status": "unique", "candidates": [choice], "message": "Test"}
        generate = AsyncMock(
            side_effect=[
                response,
                response,
                *stage_responses(["outdoors"]),
            ]
        )
        with patch.object(self.assistant, "generate", generate):
            service = PlannerService(self.worker, writers=frozenset({"writer"}))
            service.host_handler = (
                lambda operation, params, actor: self.assistant.execute(
                    operation, params, actor.user_id
                )
            )
            actor = Actor("writer")
            identified = await service.async_execute(
                "ai_identify", {"query": "Test chives", "language": "en"}, actor
            )
            await service.async_execute(
                "ai_identify", {"query": "Test chives", "language": "fr"}, actor
            )
            draft = await service.async_execute(
                "ai_prepare",
                {
                    "token": identified["token"],
                    "candidate": 0,
                    "environments": ["outdoors"],
                },
                actor,
            )
        prompts = [call.args[0] for call in generate.await_args_list]
        self.assertIn("Required response language: English (en)", prompts[0])
        self.assertIn("Required response language: French (fr)", prompts[1])
        self.assertEqual(len(prompts), 5)
        for prompt in prompts[2:]:
            self.assertIn("Required response language: English (en)", prompt)
        saved = await self.assistant.execute(
            "ai_commit",
            {"token": draft["token"], "confirm": True, "images": {}},
            "writer",
        )
        self.assertIn("AI note:", saved["data"]["notes"])
        self.assertIn("AI suggestion", saved["data"]["source"])
        self.assertEqual(self.entry.options["language"], "de")
        with self.assertRaisesRegex(AIError, "Unsupported AI response language"):
            await self.assistant.execute(
                "ai_identify", {"query": "Test", "language": "invalid"}, "writer"
            )

    async def test_identification_preview_and_single_use_commit(self) -> None:
        choice = {
            "name": "Test chives",
            "botanical_name": "Allium test",
            "description": "Synthetic species",
        }
        generate = AsyncMock(
            side_effect=[
                {"status": "unique", "candidates": [choice], "message": "Identified"},
                *stage_responses(["outdoors", "indoors"]),
            ]
        )
        with patch.object(self.assistant, "generate", generate):
            identified = await self.assistant.execute(
                "ai_identify", {"query": "Test chives"}, "writer"
            )
            draft = await self.assistant.execute(
                "ai_prepare",
                {
                    "token": identified["token"],
                    "candidate": 0,
                    "environments": ["outdoors", "indoors"],
                },
                "writer",
            )
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])
        for user in ("other", ""):
            with self.assertRaises(AIError):
                await self.assistant.execute(
                    "ai_commit",
                    {"token": draft["token"], "confirm": True, "images": {}},
                    user,
                )
        reviewed = profile()
        reviewed["plant"]["depth_cm"] = 0.5
        saved = await self.assistant.execute(
            "ai_commit",
            {
                "token": draft["token"],
                "confirm": True,
                "images": {},
                "profile": reviewed,
            },
            "writer",
        )
        self.assertEqual(saved["data"]["name"], "Test chives")
        self.assertEqual(saved["data"]["depth_cm"], 0.5)
        with self.assertRaises(AIError):
            await self.assistant.execute(
                "ai_commit",
                {"token": draft["token"], "confirm": True, "images": {}},
                "writer",
            )

    async def test_requested_image_must_be_present_or_explicitly_discarded(
        self,
    ) -> None:
        token = self.assistant.remember(
            "writer",
            profile=profile(),
            settings=self.assistant.settings(),
            image_requests={"plant": True},
        )
        with self.assertRaises(AIError):
            await self.assistant.execute(
                "ai_commit", {"token": token, "confirm": True, "images": {}}, "writer"
            )
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])
        saved = await self.assistant.execute(
            "ai_commit",
            {
                "token": token,
                "confirm": True,
                "images": {},
                "discard_images": ["plant"],
            },
            "writer",
        )
        self.assertEqual(saved["data"]["name"], "Test chives")

    async def test_environments_are_explicit_and_constrain_prompt(self) -> None:
        token = self.assistant.remember(
            "writer",
            choices=[{"name": "Test chives", "botanical_name": "Allium test"}],
            settings=self.assistant.settings(),
        )
        with self.assertRaises(AIError):
            await self.assistant.execute(
                "ai_prepare",
                {"token": token, "candidate": 0, "environments": []},
                "writer",
            )
        generate = AsyncMock(side_effect=stage_responses(["outdoors", "cold_frame"]))
        with patch.object(self.assistant, "generate", generate):
            await self.assistant.execute(
                "ai_prepare",
                {
                    "token": token,
                    "candidate": 0,
                    "environments": ["outdoors", "cold_frame"],
                },
                "writer",
            )
        self.assertEqual(generate.await_count, 4)
        for call, environment in zip(
            generate.call_args_list[1:3], ("outdoors", "cold_frame"), strict=True
        ):
            fields = call.args[2]["windows"]["selector"]["object"]["fields"]
            self.assertEqual(
                fields["environment"]["selector"]["select"]["options"], [environment]
            )
        self.assertIn('"environment": "outdoors"', generate.call_args_list[1].args[0])
        self.assertIn('"environment": "cold_frame"', generate.call_args_list[2].args[0])
        for call in generate.call_args_list:
            self.assertNotIn('"region_environment"', call.args[0])

    async def test_neighbor_schema_is_portable_with_and_without_catalog(self) -> None:
        environments = ["outdoors", "greenhouse", "cold_frame", "indoors"]
        existing = {
            "id": "plant-1",
            "name": "Catalog neighbor",
            "botanical_name": "Example species",
        }
        for catalog in ([], [existing]):
            with self.subTest(catalog=catalog):
                stages = stage_responses(environments)
                if catalog:
                    stages[-1]["recommendations"][0]["catalog_id"] = existing["id"]
                generate = AsyncMock(side_effect=stages)
                with patch.object(self.assistant, "generate", generate):
                    result = await self.assistant.prepare_profile(
                        {"name": "Test chives", "botanical_name": "Allium test"},
                        {},
                        "de",
                        environments,
                        catalog,
                        "writer",
                    )
                fields = generate.call_args.args[2]["recommendations"]["selector"][
                    "object"
                ]["fields"]
                self.assertEqual(
                    fields["catalog_id"], {"selector": {"text": {}}, "required": False}
                )
                expected = existing["name"] if catalog else "Neighbor"
                self.assertEqual(result["neighbors"]["good"], [expected])
                self.assertEqual(result["neighbors"]["bad"], ["External neighbor"])

    async def test_neighbor_unknown_catalog_id_is_rejected(self) -> None:
        stages = stage_responses(["outdoors"])
        stages[-1]["recommendations"][0]["catalog_id"] = "unknown"
        with (
            patch.object(self.assistant, "generate", AsyncMock(side_effect=stages)),
            self.assertRaisesRegex(AIError, "does not match the existing catalog"),
        ):
            await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )

    async def test_distinct_seasons_preserved_and_uncertain_neighbors_not_assigned(
        self,
    ) -> None:
        stages = stage_responses(["outdoors"])
        spring = {
            **profile()["windows"][0],
            "activity": "direct",
            "start_month": 4,
            "start_day": 1,
            "end_month": 5,
            "end_day": 31,
            "notes": "Spring sowing",
        }
        summer = {
            **spring,
            "start_month": 7,
            "start_day": 15,
            "end_month": 8,
            "end_day": 31,
            "notes": "Late summer sowing",
        }
        stages[1]["windows"] = [spring, summer]
        stages[-1]["recommendations"][0]["basis"] = "traditional"
        with patch.object(self.assistant, "generate", AsyncMock(side_effect=stages)):
            result = await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertEqual(len(result["windows"]), 2)
        self.assertEqual([w["start_month"] for w in result["windows"]], [4, 7])
        self.assertEqual(result["neighbors"]["good"], [])
        self.assertEqual(result["neighbors"]["bad"], ["External neighbor"])
        self.assertIn("Neighbor", result["warnings"])
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])

    async def test_profile_schema_rejection_retries_with_smaller_groups(self) -> None:
        stages = stage_responses(["outdoors"])
        provider_error = AIError("Provider failed", code="ai_provider_error")
        provider_error.__cause__ = RuntimeError("Home Assistant API error")
        provider_error.__cause__.__cause__ = RuntimeError("Schema is too complex.")
        generate = AsyncMock(
            side_effect=[
                provider_error,
                stages[0],
                {"plant": {"spacing_cm": 25}, "warnings": ""},
                *stages[1:],
            ]
        )
        with patch.object(self.assistant, "generate", generate):
            result = await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        _, description, measurements, *_ = generate.await_args_list
        groups = [
            call.args[2]["plant"]["selector"]["object"]["fields"]
            for call in (description, measurements)
        ]
        self.assertIn("name", groups[0])
        self.assertIn("spacing_cm", groups[1])
        self.assertFalse(groups[0].keys() & groups[1].keys())
        self.assertEqual(result["plant"]["spacing_cm"], 25)
        self.assertEqual(len(result["windows"]), 1)

    async def test_general_provider_error_does_not_repeat_profile_request(self) -> None:
        provider_error = AIError("Provider failed", code="ai_provider_error")
        provider_error.__cause__ = RuntimeError("Quota exceeded.")
        generate = AsyncMock(side_effect=provider_error)
        with (
            patch.object(self.assistant, "generate", generate),
            self.assertRaises(AIError) as failure,
        ):
            await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertIs(failure.exception, provider_error)
        generate.assert_awaited_once()

    async def test_inconsistent_master_is_corrected_once_before_calendar(self) -> None:
        stages = stage_responses(["outdoors"])
        bad = copy.deepcopy(stages[0])
        bad["plant"].update(
            {
                "germination_optimal_min_c": 18,
                "germination_optimal_max_c": 20,
                "germination_max_c": 20,
            }
        )
        generate = AsyncMock(side_effect=[bad, *stages])
        with patch.object(self.assistant, "generate", generate):
            result = await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertIn("QUALITY CORRECTION", generate.call_args_list[1].args[0])
        self.assertEqual(len(result["windows"]), 1)
        self.assertEqual(generate.await_count, 4)
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])

    async def test_sweet_potato_profile_recovers_persistently_invalid_optional_values(
        self,
    ) -> None:
        stages = stage_responses(["outdoors"])
        plant = {
            "name": "Sweet potato",
            "botanical_name": "Ipomoea batatas",
            "category": "Vegetables",
            "description": "Raised from slips.",
            "germination_optimal_min_c": 24,
            "germination_optimal_max_c": 28,
            "germination_max_c": 28,
            "germination_days_min": 15,
            "germination_days_max": 5,
            "spacing_cm": 30,
            "depth_cm": -1,
        }
        stages[0]["plant"] = plant
        generate = AsyncMock(side_effect=[copy.deepcopy(stages[0]), *stages])
        with patch.object(self.assistant, "generate", generate):
            result = await self.assistant.prepare_profile(
                {"name": "Sweet potato", "botanical_name": "Ipomoea batatas"},
                {},
                "en",
                ["outdoors"],
                [],
                "writer",
            )
        saved = result["plant"]
        self.assertEqual(saved["name"], "Sweet potato")
        self.assertEqual(saved["category"], "vegetables")
        self.assertEqual(saved["spacing_cm"], 30)
        self.assertEqual(saved["germination_optimal_max_c"], 28)
        for key in (
            "germination_max_c",
            "germination_days_min",
            "germination_days_max",
            "depth_cm",
        ):
            self.assertNotIn(key, saved)
            self.assertIn(key, result["warnings"])
        self.assertIn(
            "Invalid or unsupported values were left blank for review",
            result["warnings"],
        )
        self.assertEqual(generate.await_count, 4)
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])

    async def test_invalid_required_identity_cannot_be_recovered(self) -> None:
        invalid = {"plant": {"name": "Sweet potato"}, "warnings": ""}
        generate = AsyncMock(side_effect=[invalid, invalid])
        with (
            patch.object(self.assistant, "generate", generate),
            self.assertRaisesRegex(AIError, "botanical name is required"),
        ):
            await self.assistant.prepare_profile(
                {"name": "Sweet potato", "botanical_name": "Ipomoea batatas"},
                {},
                "en",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])

    async def test_failed_calendar_stage_never_creates_partial_plant(self) -> None:
        stages = stage_responses(["outdoors"])
        stages[1]["activity_review"] = {"direct": "Only one activity considered"}
        with (
            patch.object(self.assistant, "generate", AsyncMock(side_effect=stages)),
            self.assertRaises(AIError),
        ):
            await self.assistant.prepare_profile(
                {"name": "Test chives", "botanical_name": "Allium test"},
                {},
                "de",
                ["outdoors"],
                [],
                "writer",
            )
        self.assertEqual(await self.worker.async_call("list_records", "plants"), [])

    async def test_unknown_ambiguous_expired_and_settings_changed(self) -> None:
        with patch.object(
            self.assistant,
            "generate",
            AsyncMock(
                return_value={
                    "status": "unknown",
                    "candidates": [],
                    "message": "Check spelling",
                }
            ),
        ):
            identified = await self.assistant.execute(
                "ai_identify", {"query": "Unknown test"}, "writer"
            )
        with self.assertRaises(AIError):
            await self.assistant.execute(
                "ai_prepare",
                {
                    "token": identified["token"],
                    "candidate": 0,
                    "environments": ["outdoors", "indoors"],
                },
                "writer",
            )
        token = self.assistant.remember(
            "writer",
            profile=copy.deepcopy(profile()),
            settings=self.assistant.settings(),
        )
        self.assistant.drafts[token]["expires"] = time.monotonic() - 1
        with self.assertRaises(AIError):
            self.assistant.draft(token, "writer")
        token = self.assistant.remember(
            "writer", profile=profile(), settings=self.assistant.settings()
        )
        self.entry.options = {**self.entry.options, "region_country": "AU"}
        with self.assertRaises(AIError):
            self.assistant.draft(token, "writer")

    async def test_read_only_users_cannot_invoke_paid_tasks(self) -> None:
        service = PlannerService(self.worker)
        service.host_handler = AsyncMock()
        for op, params in (
            ("ai_identify", {"query": "Example"}),
            ("ai_editor_image", {"kind": "plant", "plant": {"name": "Test"}}),
            ("ai_commit", {"token": "x", "confirm": True, "images": {}}),
        ):
            with self.assertRaises(AuthorizationError):
                await service.async_execute(op, params, Actor("reader"))
        service.host_handler.assert_not_awaited()
