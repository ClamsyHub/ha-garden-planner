"""Validated, JSON-safe domain records independent of Home Assistant."""

import math
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from .images import validate_image

MAX_TEXT = 20000
MAX_RECORDS = 50000
MAX_IMPORT_BYTES = 20 * 1024 * 1024
SCHEMA_VERSION = 6
FORMAT_VERSION = 1
STATUSES = (
    "planned",
    "sown",
    "germinated",
    "pricked_out",
    "planted_out",
    "growing",
    "harvesting",
    "completed",
    "failed",
)
METHODS = ("direct", "indoors", "transplant")
KINDS = ("air", "soil", "substrate")
RESULTS = ("unknown", "successful", "partial", "failed")


class PlannerError(Exception):
    """An actionable domain failure with a stable API error code."""

    code = "planner_error"


class ValidationError(PlannerError):
    """Invalid input or unsupported data."""

    code = "invalid_data"


class ImportValidationError(ValidationError):
    """Report why an import could not be validated."""

    code = "invalid_import"


class DuplicatePlantError(ValidationError):
    """Report an authorized existing record without changing either plant."""

    code = "plant_exists"

    def __init__(self, name: str) -> None:
        super().__init__(f'A plant named "{name}" already exists.')
        self.name = name


class NotFoundError(PlannerError):
    """The requested record does not exist."""

    code = "not_found"


class ConflictError(PlannerError):
    """Record changed, has dependents, or import preview became stale."""

    code = "conflict"


class CategoryInUseError(ConflictError):
    """A category cannot be removed while plants, including archived ones, use it."""

    code = "category_in_use"

    def __init__(self, name: str, plants: list[str]) -> None:
        super().__init__("Reassign plants before deleting their category.")
        self.name = name
        self.plants = ", ".join(sorted(plants)[:50])[:10000]


class StorageError(PlannerError):
    """Storage cannot safely proceed."""

    code = "storage_error"


# JSON document attributes are separated from indexed relational columns in SQLite.
# Unknown fields are rejected so misspelled observations cannot silently disappear.
TEXT_FIELDS = {
    "name",
    "botanical_name",
    "family",
    "category",
    "description",
    "notes",
    "light",
    "water",
    "frost",
    "care",
    "site",
    "soil",
    "location_type",
    "source",
    "source_url",
    "regional_notes",
    "storage_location",
    "lot_label",
    "title",
    "sensor_entity_id",
    "category_value",
}
NUMBER_FIELDS = {
    "germination_min_c",
    "germination_optimal_min_c",
    "germination_optimal_max_c",
    "germination_max_c",
    "germination_days_min",
    "germination_days_max",
    "depth_cm",
    "spacing_cm",
    "row_spacing_cm",
    "duration_days_min",
    "duration_days_max",
    "repeat_every_days",
    "plant_count",
    "amount",
    "purchase_year",
    "germination_percent",
    "quantity",
    "temperature_c",
}
PLANT_MEASURE_FIELDS = {
    "germination_min_c",
    "germination_optimal_min_c",
    "germination_optimal_max_c",
    "germination_max_c",
    "germination_days_min",
    "germination_days_max",
    "depth_cm",
    "spacing_cm",
    "row_spacing_cm",
    "duration_days_min",
    "duration_days_max",
}


def clean_master_data(table: str, data: Any) -> Any:
    """Discard retired live-master fields, never frozen cultivation snapshots."""
    if not isinstance(data, dict):
        return data
    retired = (
        PLANT_MEASURE_FIELDS
        if table == "varieties"
        else {"variety_id"}
        if table == "growing_windows"
        else set()
    )
    return {key: value for key, value in data.items() if key not in retired}


PLANT_FIELDS = {
    "image_data",
    "name",
    "botanical_name",
    "family",
    "category",
    "description",
    "notes",
    "light",
    "water",
    "frost_sensitive",
    "frost",
    "care",
    "site",
    "depth_cm",
    "spacing_cm",
    "row_spacing_cm",
    "germination_min_c",
    "germination_optimal_min_c",
    "germination_optimal_max_c",
    "germination_max_c",
    "germination_days_min",
    "germination_days_max",
    "duration_days_min",
    "duration_days_max",
    "source",
    "source_url",
    "archived",
}
NEIGHBOR_FIELDS = {
    "neighbor_good_ids",
    "neighbor_bad_ids",
    "neighbor_good_names",
    "neighbor_bad_names",
}
GARDEN_FIELDS = NEIGHBOR_FIELDS | {"seed_state"}
SEED_STATES = ("unplanned", "available", "buy", "unneeded")


FIELDS: dict[str, set[str]] = {
    "bed_layouts": {
        "location_id",
        "width_cm",
        "height_cm",
        "outline",
        "holes",
        "rotation_years",
        "neighbor_distance_cm",
        "notes",
    },
    "bed_plantings": {
        "layout_id",
        "plant_id",
        "variety_id",
        "cultivation_id",
        "start_date",
        "end_date",
        "x_cm",
        "y_cm",
        "plant_count",
        "columns",
        "offsets_cm",
        "spacing_cm",
        "row_spacing_cm",
        "state",
        "notes",
        "family_snapshot",
    },
    "plants": PLANT_FIELDS | GARDEN_FIELDS,
    "varieties": (PLANT_FIELDS - {"frost_sensitive", "family"}) | {"plant_id"},
    "growing_windows": {
        "pruning_images",
        "plant_id",
        "variety_id",
        "activity",
        "method",
        "environment",
        "start_month",
        "start_day",
        "end_month",
        "end_day",
        "notes",
        "source",
        "source_url",
        "regional_notes",
        "germination_min_c",
        "germination_optimal_min_c",
        "germination_optimal_max_c",
        "germination_max_c",
        "germination_days_min",
        "germination_days_max",
        "duration_days_min",
        "duration_days_max",
    },
    "locations": {
        "name",
        "location_type",
        "light",
        "soil",
        "description",
        "notes",
        "sensor_entity_id",
        "measurement_kind",
        "archived",
    },
    "seed_lots": {
        "plant_id",
        "variety_id",
        "lot_label",
        "quantity",
        "unit",
        "purchase_year",
        "best_before",
        "opened_on",
        "germination_percent",
        "germination_tested_on",
        "storage_location",
        "notes",
    },
    "cultivation_journal": {
        "cultivation_id",
        "date",
        "entry_kind",
        "title",
        "notes",
        "image_data",
        "amount",
        "unit",
        "harvest_context",
    },
    "cultivations": {
        "image_data",
        "outdoors",
        "frost_sensitive",
        "plant_count",
        "plant_id",
        "variety_id",
        "location_id",
        "date",
        "method",
        "quantity",
        "temperature_c",
        "measurement_kind",
        "notes",
        "result",
        "germination_result",
        "harvest_result",
        "initial_status",
        "snapshot",
    },
    "cultivation_events": {
        "cultivation_id",
        "date",
        "status",
        "notes",
        "origin",
        "image_data",
    },
    "tasks": {
        "repeat_every_days",
        "repeat_until",
        "next_task_id",
        "title",
        "date",
        "activity",
        "notes",
        "plant_id",
        "cultivation_id",
        "location_id",
        "completed",
    },
}
FIELDS["plant_categories"] = {"name", "category_value"}
NEW_TABLES = ("seed_lots", "cultivation_journal")
PLAN_TABLES = ("bed_layouts", "bed_plantings")
TABLE_VERSIONS = {
    **{t: 4 for t in NEW_TABLES},
    **{t: 5 for t in PLAN_TABLES},
    "plant_categories": 6,
}
LEGACY_TABLES = tuple(t for t in FIELDS if t not in TABLE_VERSIONS)
TABLES = ("plant_categories", *LEGACY_TABLES, *NEW_TABLES, *PLAN_TABLES)
PARENTS: dict[str, dict[str, str]] = {
    "bed_layouts": {"location_id": "locations"},
    "bed_plantings": {
        "layout_id": "bed_layouts",
        "plant_id": "plants",
        "variety_id": "varieties",
        "cultivation_id": "cultivations",
    },
    "seed_lots": {"plant_id": "plants", "variety_id": "varieties"},
    "cultivation_journal": {"cultivation_id": "cultivations"},
    "plants": {},
    "varieties": {"plant_id": "plants"},
    "growing_windows": {"plant_id": "plants", "variety_id": "varieties"},
    "locations": {},
    "cultivations": {
        "plant_id": "plants",
        "variety_id": "varieties",
        "location_id": "locations",
    },
    "cultivation_events": {"cultivation_id": "cultivations"},
    "tasks": {
        "plant_id": "plants",
        "cultivation_id": "cultivations",
        "location_id": "locations",
    },
}
REQUIRED = {
    "bed_layouts": {"location_id", "width_cm", "height_cm", "outline"},
    "bed_plantings": {
        "layout_id",
        "plant_id",
        "start_date",
        "end_date",
        "x_cm",
        "y_cm",
        "plant_count",
        "columns",
        "spacing_cm",
        "row_spacing_cm",
        "state",
    },
    "seed_lots": {"plant_id", "lot_label", "quantity", "unit"},
    "cultivation_journal": {"cultivation_id", "date", "entry_kind"},
    "plants": {"name"},
    "varieties": {"plant_id", "name"},
    "growing_windows": {
        "plant_id",
        "activity",
        "environment",
        "start_month",
        "start_day",
        "end_month",
        "end_day",
    },
    "locations": {"name"},
    "cultivations": {"plant_id", "date", "method"},
    "cultivation_events": {"cultivation_id", "date", "status"},
    "tasks": {"title", "date", "activity"},
}


PARENTS["plant_categories"] = {}
REQUIRED["plant_categories"] = {"name", "category_value"}


def identifier(value: Any) -> str:
    """Require a safe stable identifier, not arbitrary SQL or a path."""
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value):
        raise ValidationError("Invalid record identifier.")
    return value


def iso_date(value: Any) -> str:
    """Require an unambiguous ISO date, not a datetime or compact date."""
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValidationError("Expected an ISO date (YYYY-MM-DD).")
    try:
        date.fromisoformat(value)
    except ValueError as err:
        raise ValidationError("Invalid calendar date.") from err
    return value


def timestamp(value: Any) -> str:
    """Validate timezone-aware audit timestamps from import files."""
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.utcoffset() is None:
            raise ValueError
    except (TypeError, ValueError) as err:
        raise ValidationError("Expected a timezone-aware timestamp.") from err
    return str(value)


def positive_revision(value: Any) -> int:
    """Prevent booleans and invalid optimistic-lock revisions."""
    if type(value) is not int or value < 1:
        raise ValidationError("Expected a positive integer revision.")
    return int(value)


def validate_data(table: str, data: Any, *, internal: bool = False) -> dict[str, Any]:
    """Validate a complete record; defaults are applied only to creates/imports."""
    if not isinstance(table, str) or table not in FIELDS:
        raise ValidationError("Unknown record type.")
    if not isinstance(data, dict) or not all(isinstance(k, str) for k in data):
        raise ValidationError("Record data must be an object.")
    if set(data) - FIELDS[table] or REQUIRED[table] - set(data):
        raise ValidationError("Unknown or missing record fields.")
    if table == "plant_categories" and any(
        not isinstance(data.get(key), str)
        or not data[key].strip()
        or len(data[key]) > (MAX_TEXT if internal else 200)
        for key in ("name", "category_value")
    ):
        raise ValidationError(
            "Category names and values must contain 1–200 characters."
        )
    result: dict[str, Any] = dict(data)
    if table in PLAN_TABLES:
        from .bed_geometry import validate_plan_data

        try:
            validate_plan_data(table, result)
        except ValueError as error:
            raise ValidationError(str(error)) from error
    for key, value in result.items():
        if value is None:
            if key in REQUIRED[table] or key in {
                "initial_status",
                "archived",
                "completed",
            }:
                raise ValidationError(f"{key} must not be null.")
            continue
        if (
            key == "family"
            and value is not None
            and (not isinstance(value, str) or len(value) > 200)
        ):
            raise ValidationError(
                "Plant family must be text of at most 200 characters."
            )
        if key == "pruning_images":
            if not isinstance(value, list) or len(value) > 3:
                raise ValidationError("Expected at most three pruning images.")
            try:
                result[key] = [validate_image(image, pruning=True) for image in value]
            except ValueError as err:
                raise ValidationError(str(err)) from err
        elif key == "image_data":
            try:
                result[key] = validate_image(
                    value, photo=table in {"plants", "varieties"}
                )
            except ValueError as err:
                raise ValidationError(str(err)) from err
        elif key in TEXT_FIELDS:
            if not isinstance(value, str) or len(value) > MAX_TEXT:
                raise ValidationError(
                    f"{key} must be text of at most {MAX_TEXT} characters."
                )
            if key in {"name", "title"} and not value.strip():
                raise ValidationError(f"{key} must not be empty.")
        elif key in NUMBER_FIELDS:
            if type(value) not in (int, float) or not math.isfinite(value):
                raise ValidationError(f"{key} must be a finite number.")
            if not key.endswith("_c") and value < 0:
                raise ValidationError(f"{key} must not be negative.")
            if "days" in key and type(value) is not int:
                raise ValidationError(f"{key} must be an integer.")
        elif key.endswith("_id"):
            identifier(value)
        elif key in {"archived", "completed", "frost_sensitive", "outdoors"}:
            if type(value) is not bool:
                raise ValidationError(f"{key} must be boolean.")
        elif key in {
            "date",
            "best_before",
            "opened_on",
            "germination_tested_on",
            "repeat_until",
        }:
            iso_date(value)
    if table == "tasks":
        every = result.get("repeat_every_days")
        if every is not None and (type(every) is not int or not 1 <= every <= 366):
            raise ValidationError("Repeat interval must be 1 to 366 whole days.")
        if result.get("repeat_until") and (
            not every or result["repeat_until"] < result["date"]
        ):
            raise ValidationError("Repeat end must not precede the due date.")
    if result.get("plant_count") is not None and (
        type(result["plant_count"]) is not int
        or not 1 <= result["plant_count"] <= 1000000
    ):
        raise ValidationError("Plant count must be a positive integer.")
    if table == "seed_lots":
        if (
            not result["lot_label"].strip()
            or not isinstance(result["unit"], str)
            or result["unit"]
            not in {
                "seeds",
                "g",
                "packets",
            }
        ):
            raise ValidationError(
                "Choose a seed lot label and use seeds, g, or packets for unit."
            )
        if result["quantity"] > 1000000 or (
            result["unit"] == "seeds" and type(result["quantity"]) is not int
        ):
            raise ValidationError(
                "Seed count must be a whole number; quantity is bounded."
            )
        year = result.get("purchase_year")
        if year is not None and (type(year) is not int or not 1900 <= year <= 9999):
            raise ValidationError("Purchase year must be a valid year.")
        percent = result.get("germination_percent")
        if percent is not None and not 0 <= percent <= 100:
            raise ValidationError(
                "Germination percentage must be between zero and 100."
            )
    if table == "cultivation_journal":
        if not isinstance(result["entry_kind"], str) or result["entry_kind"] not in {
            "observation",
            "germination",
            "growth",
            "pest",
            "harvest",
        }:
            raise ValidationError("Unsupported journal entry kind.")
        if result["entry_kind"] == "harvest":
            amount, unit = result.get("amount"), result.get("unit")
            if (
                amount is None
                or type(amount) not in (int, float)
                or not 0 < amount <= 100000
                or not isinstance(unit, str)
                or unit not in {"g", "kg", "pieces"}
            ):
                raise ValidationError(
                    "Harvest requires a positive amount and supported unit."
                )
            scaled = Decimal(str(amount)) * (
                1000000 if unit == "kg" else 1000 if unit == "g" else 1
            )
            if scaled != scaled.to_integral_value():
                raise ValidationError(
                    "Use whole pieces or weights precise to a milligram."
                )
        elif any(
            result.get(k) is not None for k in ("amount", "unit", "harvest_context")
        ):
            raise ValidationError(
                "Only harvest entries may contain harvest quantities."
            )
        elif not any(result.get(k) for k in ("title", "notes", "image_data")):
            raise ValidationError("Journal entry requires text or a photo.")
        context = result.get("harvest_context")
        if context is not None:
            keys = {
                "plant_id",
                "variety_id",
                "location_id",
                "plant_name",
                "variety_name",
                "location_name",
            }
            if not isinstance(context, dict) or set(context) != keys:
                raise ValidationError("Invalid harvest context.")
            for key, value in context.items():
                if key.endswith("_id"):
                    if value is not None:
                        identifier(value)
                elif not isinstance(value, str) or len(value) > MAX_TEXT:
                    raise ValidationError("Invalid harvest label.")
            if not context["plant_id"]:
                raise ValidationError("Harvest context needs a plant.")
    if table == "plants":
        if "seed_state" in result and result["seed_state"] not in SEED_STATES:
            raise ValidationError("Unsupported seed inventory state.")
        for field in NEIGHBOR_FIELDS:
            if field not in result:
                continue
            values = result[field]
            if not isinstance(values, list) or len(values) > 200:
                raise ValidationError("Choose at most 200 neighbors per group.")
            if field.endswith("_ids"):
                for value in values:
                    identifier(value)
                normalized = values
            else:
                if any(
                    not isinstance(v, str)
                    or not v.strip()
                    or len(v) > 120
                    or "\n" in v
                    or "\r" in v
                    for v in values
                ):
                    raise ValidationError(
                        "Neighbor names must be single lines of 1–120 characters."
                    )
                result[field] = [v.strip() for v in values]
                normalized = [v.casefold() for v in result[field]]
            if len(normalized) != len(set(normalized)):
                raise ValidationError("Duplicate neighbor entries.")
        for suffix in ("ids", "names"):
            good = {
                (str(v).casefold() if suffix == "names" else v)
                for v in result.get(f"neighbor_good_{suffix}", [])
            }
            bad = {
                (str(v).casefold() if suffix == "names" else v)
                for v in result.get(f"neighbor_bad_{suffix}", [])
            }
            if good & bad:
                raise ValidationError("A neighbor cannot be both good and bad.")
    enums = {
        "status": STATUSES,
        "initial_status": ("planned", "sown"),
        "method": METHODS,
        "measurement_kind": KINDS,
        "result": RESULTS,
        "germination_result": RESULTS,
        "harvest_result": RESULTS,
        "activity": (
            "indoors",
            "direct",
            "transplant",
            "harvest",
            "prick_out",
            "care",
            "fertilize",
            "prune",
            "other",
        ),
        "environment": ("outdoors", "greenhouse", "cold_frame", "indoors"),
        "origin": ("initial", "manual"),
    }
    for key, options in enums.items():
        if key in result and result[key] is not None and result[key] not in options:
            raise ValidationError(f"Unsupported {key}.")
    for low, high in (
        ("germination_min_c", "germination_optimal_min_c"),
        ("germination_optimal_min_c", "germination_optimal_max_c"),
        ("germination_optimal_max_c", "germination_max_c"),
        ("germination_min_c", "germination_max_c"),
        ("germination_days_min", "germination_days_max"),
        ("duration_days_min", "duration_days_max"),
    ):
        if (
            result.get(low) is not None
            and result.get(high) is not None
            and result[low] > result[high]
        ):
            raise ValidationError(f"{low} must not exceed {high}.")
    ordered_temperatures = [
        result[key]
        for key in (
            "germination_min_c",
            "germination_optimal_min_c",
            "germination_optimal_max_c",
            "germination_max_c",
        )
        if result.get(key) is not None
    ]
    if ordered_temperatures != sorted(ordered_temperatures):
        raise ValidationError("Germination temperature bounds must be ordered.")
    if table == "growing_windows":
        if result.get("pruning_images") and result.get("activity") != "prune":
            raise ValidationError("Example images are only supported for pruning.")
        for prefix in ("start", "end"):
            month, day = result[f"{prefix}_month"], result[f"{prefix}_day"]
            try:
                if type(month) is not int or type(day) is not int:
                    raise ValueError
                date(
                    2000, month, day
                )  # A leap-day window is a valid yearly definition.
            except (ValueError, TypeError) as err:
                raise ValidationError("Invalid month/day boundary.") from err
    if (
        result.get("temperature_c") is not None
        and result.get("measurement_kind") is None
    ):
        raise ValidationError(
            "A temperature observation requires its measurement kind."
        )
    if result.get("sensor_entity_id"):
        if not re.fullmatch(r"sensor\.[a-z0-9_]+", result["sensor_entity_id"]):
            raise ValidationError("Expected a sensor entity ID.")
        if result.get("measurement_kind") is None:
            raise ValidationError("A sensor requires its measurement kind.")
    if not internal and (
        "snapshot" in result
        or "origin" in result
        or "harvest_context" in result
        or "next_task_id" in result
        or "family_snapshot" in result
    ):
        raise ValidationError(
            "Historical snapshots and event origin are server-managed."
        )
    if "snapshot" in result:
        snap = result["snapshot"]
        if not isinstance(snap, dict) or set(snap) != {
            "plant",
            "variety",
            "location",
            "windows",
        }:
            raise ValidationError("Invalid historical snapshot.")
        validate_data("plants", snap["plant"], internal=True)
        for field, kind in (("variety", "varieties"), ("location", "locations")):
            if snap[field] is not None:
                validate_data(kind, snap[field], internal=True)
        if not isinstance(snap["windows"], list):
            raise ValidationError("Invalid snapshot windows.")
        for window in snap["windows"]:
            validate_data("growing_windows", window, internal=True)
    return result
