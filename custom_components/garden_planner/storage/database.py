"""Transactional SQLite repository. All methods execute on one worker thread."""

import base64
import copy
import hashlib
import json
import sqlite3
import zipfile
from collections.abc import Callable, Iterator
from contextlib import closing, contextmanager
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory, TemporaryFile
from typing import Any, BinaryIO
from uuid import uuid4

from ..image_store import (
    MAX_ARCHIVE_BYTES,
    MAX_ARCHIVE_METADATA,
    REFERENCE,
    ImageStore,
    preserve_images,
    references,
    transform_images,
    without_images,
)
from ..images import MAX_ORIGINAL_BYTES
from ..models import (
    FIELDS,
    FORMAT_VERSION,
    GARDEN_FIELDS,
    MAX_IMPORT_BYTES,
    MAX_RECORDS,
    NEIGHBOR_FIELDS,
    PARENTS,
    PLANT_MEASURE_FIELDS,
    SCHEMA_VERSION,
    TABLE_VERSIONS,
    TABLES,
    ConflictError,
    DuplicatePlantError,
    ImportValidationError,
    NotFoundError,
    StorageError,
    ValidationError,
    clean_master_data,
    identifier,
    positive_revision,
    timestamp,
    validate_data,
)
from ..plant_identity import find_existing_plant
from .schema import APPLICATION_ID, MIGRATIONS


def encode(value: Any) -> str:
    """Use canonical JSON for checksums, snapshots and stable exports."""
    try:
        return json.dumps(
            value,
            ensure_ascii=False,
            allow_nan=False,
            sort_keys=True,
            separators=(",", ":"),
        )
    except (ValueError, TypeError) as err:
        raise ValidationError("Expected finite JSON data.") from err


def now() -> str:
    """UTC timestamps are audit information, not local gardening dates."""
    return datetime.now(UTC).isoformat()


class Database:
    """Own a SQLite connection; never invoke directly from the HA event loop."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.path = directory / "garden_planner.sqlite3"
        self.images = ImageStore(directory / "images")
        self._removed_images: set[str] = set()
        self._images_changed = False
        self.connection: sqlite3.Connection | None = None
        self._metadata_stamp: tuple[int, int] | None = None
        self._metadata_cache: dict[str, list[dict[str, Any]]] = {}
        self._metadata_bytes = 0

    @property
    def db(self) -> sqlite3.Connection:
        """Refuse operations before open or after shutdown."""
        if self.connection is None:
            raise StorageError("Storage is not open.")
        return self.connection

    def open(self) -> None:
        """Refuse unrelated, corrupt or newer DBs before applying migrations."""
        self._metadata_stamp = None
        self._metadata_cache.clear()
        self._metadata_bytes = 0
        if self.connection is not None:
            return
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        conn = sqlite3.connect(self.path, autocommit=True, timeout=10)
        conn.row_factory = sqlite3.Row
        self.connection = conn
        try:
            version = int(conn.execute("PRAGMA user_version").fetchone()[0])
            app_id = int(conn.execute("PRAGMA application_id").fetchone()[0])
            existing = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
            if version > SCHEMA_VERSION:
                raise StorageError(
                    "Database uses a newer schema; upgrade Garden Planner."
                )
            if (existing or version) and app_id != APPLICATION_ID:
                raise StorageError(
                    "Not a Garden Planner database; refusing to modify it."
                )
            if version < 0 or (existing and version == 0):
                raise StorageError("Unsupported database schema.")
            if conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise StorageError("Database integrity check failed.")
            conn.execute("PRAGMA foreign_keys=ON")
            if conn.execute("PRAGMA foreign_key_check").fetchone():
                raise StorageError("Database relationship integrity check failed.")
            if version and version < SCHEMA_VERSION:
                self.backup("before-migration")
            with self.transaction():
                for target in range(version + 1, SCHEMA_VERSION + 1):
                    for statement in MIGRATIONS[target]:
                        conn.execute(statement)
                    if target == 6:
                        from ..categories import canonical_legacy, legacy_categories

                        values = {
                            row[0]
                            for row in conn.execute(
                                "SELECT DISTINCT json_extract(data,'$.category') "
                                "FROM plants"
                            )
                            if isinstance(row[0], str) and row[0]
                        }
                        for value in values:
                            canonical = canonical_legacy(value)
                            if canonical != value:
                                conn.execute(
                                    "UPDATE plants SET "
                                    "data=json_set(data,'$.category',?) "
                                    "WHERE json_extract(data,'$.category')=?",
                                    (canonical, value),
                                )
                        for category in legacy_categories(values, now()):
                            self._insert("plant_categories", category)
                    if target == 7:
                        self._migrate_images()
                    conn.execute(
                        "INSERT INTO schema_migrations VALUES (?, ?)", (target, now())
                    )
                    conn.execute(f"PRAGMA user_version={target}")
                conn.execute(f"PRAGMA application_id={APPLICATION_ID}")
                highest = max(
                    (
                        conn.execute(
                            f"SELECT COALESCE(MAX(revision), 0) FROM {table}"
                        ).fetchone()[0]
                        for table in TABLES
                    ),
                    default=0,
                )
                conn.execute(
                    "INSERT OR IGNORE INTO settings VALUES ('generation', ?)",
                    (str(highest),),
                )
            if version and version < 7:
                conn.execute("VACUUM")
                conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=FULL")
            self.path.chmod(0o600)
            self._collect_images()
        except Exception:
            self.close()
            raise

    def close(self) -> None:
        """Close the connection on the thread that created it."""
        if self.connection is not None:
            self.connection.close()
            self.connection = None

    @contextmanager
    def transaction(self) -> Iterator[None]:
        """Roll back the entire write on validation or constraint failure."""
        self._removed_images.clear()
        self._images_changed = False
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise
        else:
            if self._images_changed or self._removed_images:
                self._collect_images(self._removed_images)

    def _migrate_images(self) -> None:
        for table in TABLES:
            for row in self.db.execute(f"SELECT id, data FROM {table}"):
                data = json.loads(row["data"])
                stored = transform_images(data, self.images.put)
                if stored != data:
                    self.db.execute(
                        f"UPDATE {table} SET data=? WHERE id=?",
                        (encode(stored), row["id"]),
                    )

    def _collect_images(self, removed: set[str] | None = None) -> None:
        used: set[str] = set()
        for table in TABLES:
            for row in self.db.execute(
                f"SELECT data FROM {table} WHERE data LIKE '%gp-image:%'"
            ):
                used.update(references(json.loads(row[0])))
        try:
            self.images.collect(used, removed)
        except OSError:
            pass  # Cleanup can be retried on the next startup.

    def _mark_deleted_images(self, table: str, column: str, value: str) -> None:
        for row in self.db.execute(
            f"SELECT data FROM {table} WHERE {column}=?", (value,)
        ):
            self._removed_images.update(references(json.loads(row[0])))

    def stage_image(self, image: str) -> str:
        return self.images.put(image)

    def _touch(self, minimum_revision: int = 0) -> None:
        self.db.execute(
            "UPDATE settings SET value=MAX(CAST(value AS INTEGER)+1, ?) "
            "WHERE key='generation'",
            (minimum_revision,),
        )

    @staticmethod
    def _table(table: str) -> str:
        if table not in TABLES:
            raise ValidationError("Unknown record type.")
        return table

    def get(self, table: str, record_id: str) -> dict[str, Any]:
        """Read a record or report a stable not-found failure."""
        table = self._table(table)
        identifier(record_id)
        row = self.db.execute(
            f"SELECT * FROM {table} WHERE id=?", (record_id,)
        ).fetchone()
        if row is None:
            raise NotFoundError("Record not found.")
        return self._record(row)

    def _record(
        self, row: sqlite3.Row, *, include_images: bool = True
    ) -> dict[str, Any]:
        record = {
            "id": row["id"],
            "revision": row["revision"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "data": json.loads(row["data"]),
        }
        if include_images:
            record["data"] = transform_images(record["data"], self.images.get)
        if "image_present" in row.keys():
            record["image_present"] = bool(row["image_present"])
        if "pruning_image_count" in row.keys():
            record["pruning_image_count"] = int(row["pruning_image_count"] or 0)
        return record

    def original_image(
        self, table: str, record_id: str, image_index: int = 0
    ) -> dict[str, str]:
        return {
            "image_data": self.images.get(
                self._image_value(table, record_id, image_index)["image"]
            )
        }

    def thumbnail(
        self, table: str, record_id: str, image_index: int = 0
    ) -> dict[str, Any]:
        """Return a derived preview without exposing the full record."""
        from ..thumbnails import preview

        row = self._image_value(table, record_id, image_index)
        return {
            "revision": row["revision"],
            "image_data": preview(
                self.images.path(row["image"])
                if REFERENCE.fullmatch(row["image"])
                else row["image"],
                self.directory / "thumbnails",
            ),
        }

    def _image_value(self, table: str, record_id: str, image_index: int) -> sqlite3.Row:
        if table not in {
            "plants",
            "varieties",
            "cultivations",
            "cultivation_journal",
            "cultivation_events",
            "growing_windows",
        }:
            raise ValidationError("Choose a photo-bearing table.")
        identifier(record_id)
        if (
            type(image_index) is not int
            or not 0 <= image_index <= 2
            or (table != "growing_windows" and image_index != 0)
        ):
            raise ValidationError("Invalid image index.")
        field = (
            f"$.pruning_images[{image_index}]"
            if table == "growing_windows"
            else "$.image_data"
        )
        row: sqlite3.Row | None = self.db.execute(
            f"SELECT revision, json_extract(data, ?) AS image FROM {table} WHERE id=?",
            (field, record_id),
        ).fetchone()
        if row is None:
            raise NotFoundError("Record not found.")
        if not isinstance(row["image"], str) or not row["image"]:
            raise NotFoundError("Image not found.")
        return row

    def snapshot(self) -> dict[str, list[dict[str, Any]]]:
        """One worker call for metadata only; full photos stay on demand."""
        return {
            table: self.list_records(table, include_images=False) for table in TABLES
        }

    def list_records(
        self,
        table: str,
        filters: dict[str, Any] | None = None,
        *,
        include_images: bool = True,
        stored_images: bool = False,
    ) -> list[dict[str, Any]]:
        """Return stable records; bounded fields prevent arbitrary SQL filters."""
        table = self._table(table)
        filters = filters or {}
        if not isinstance(filters, dict) or set(filters) - {
            *PARENTS[table],
            "year",
            "archived",
        }:
            raise ValidationError("Unsupported filter.")
        conditions: list[str] = []
        arguments: list[Any] = []
        for key, value in filters.items():
            if key in PARENTS[table]:
                identifier(value)
                conditions.append(f"{key}=?")
                arguments.append(value)
            elif key == "year":
                if (
                    table != "cultivations"
                    or type(value) is not int
                    or not 1 <= value <= 9999
                ):
                    raise ValidationError("Year filtering requires a cultivation year.")
            elif key == "archived":
                if "archived" not in FIELDS[table] or type(value) is not bool:
                    raise ValidationError(
                        "Archived filtering requires a boolean master-data flag."
                    )
                conditions.append("COALESCE(json_extract(data, '$.archived'), 0)=?")
                arguments.append(value)
        where = " WHERE " + " AND ".join(conditions) if conditions else ""
        cacheable = not include_images and not filters and not self.db.in_transaction
        if cacheable:
            stamp = (
                self.db.total_changes,
                self.db.execute("PRAGMA data_version").fetchone()[0],
            )
            if stamp != self._metadata_stamp:
                self._metadata_stamp = stamp
                self._metadata_cache.clear()
                self._metadata_bytes = 0
            if table in self._metadata_cache:
                return copy.deepcopy(self._metadata_cache[table])
        columns = "*"
        if (
            table
            in {
                "plants",
                "varieties",
                "cultivation_journal",
                "cultivations",
                "cultivation_events",
            }
            and not include_images
        ):
            columns = (
                "id, revision, created_at, updated_at, "
                "json_remove(data, '$.image_data') AS data, "
                "(json_type(data, '$.image_data') = 'text') AS image_present"
            )
        if table == "growing_windows" and not include_images:
            columns = (
                "id, revision, created_at, updated_at, "
                "json_remove(data, '$.pruning_images') AS data, "
                "json_array_length(data, '$.pruning_images') AS pruning_image_count"
            )
        records = [
            self._record(row, include_images=include_images and not stored_images)
            for row in self.db.execute(
                f"SELECT {columns} FROM {table}{where} ORDER BY id", arguments
            )
        ]
        if cacheable:
            size = len(encode(records).encode())
            if self._metadata_bytes + size <= 8 * 1024 * 1024:
                self._metadata_cache[table] = copy.deepcopy(records)
                self._metadata_bytes += size
        if "year" in filters:
            dates = {
                r["id"]: r["sowing_date"] or r["data"]["date"]
                for r in self._histories(records)
            }
            records = [
                r
                for r in records
                if date.fromisoformat(dates[r["id"]]).year == filters["year"]
            ]
        return records

    def _category_unique(self, data: dict[str, Any], excluding: str = "") -> None:
        from ..categories import canonical_legacy

        for record in self.list_records("plant_categories"):
            if record["id"] != excluding and (
                " ".join(record["data"]["name"].split()).casefold()
                == " ".join(data["name"].split()).casefold()
                or record["data"]["category_value"] == data["category_value"]
                or (
                    record["data"]["name"] == record["data"]["category_value"]
                    and canonical_legacy(data["name"]).casefold()
                    == record["data"]["category_value"].casefold()
                )
            ):
                raise ValidationError(
                    "A category with this name or value already exists."
                )

    def _references(self, table: str, data: dict[str, Any]) -> None:
        if (
            table == "plants"
            and data.get("category")
            and not any(
                record["data"]["category_value"] == data["category"]
                for record in self.list_records("plant_categories")
            )
        ):
            raise ValidationError("Choose an existing plant category.")
        for field, target in PARENTS[table].items():
            if data.get(field) is not None:
                self.get(target, data[field])
        if data.get("variety_id"):
            variety = self.get("varieties", data["variety_id"])["data"]
            if variety["plant_id"] != data.get("plant_id"):
                raise ValidationError("Variety belongs to a different plant.")
        if table == "bed_plantings":
            from ..bed_geometry import validate_placement

            layout = self.get("bed_layouts", data["layout_id"])["data"]
            try:
                validate_placement(layout, data)
            except ValueError as error:
                raise ValidationError(str(error)) from error
            if data.get("cultivation_id"):
                culture = self.get("cultivations", data["cultivation_id"])["data"]
                if (
                    culture["plant_id"] != data["plant_id"]
                    or culture.get("variety_id") != data.get("variety_id")
                    or culture.get("location_id") != layout["location_id"]
                ):
                    raise ValidationError(
                        "Linked culture must match plant, variety and bed."
                    )
        if table == "tasks" and data.get("cultivation_id"):
            cultivation = self.get("cultivations", data["cultivation_id"])["data"]
            for field in ("plant_id", "location_id"):
                if data.get(field) is not None and data[field] != cultivation.get(
                    field
                ):
                    raise ValidationError("Task and cultivation references disagree.")

    @staticmethod
    def _neighbor_graph(plants: dict[str, dict[str, Any]]) -> None:
        for plant_id, record in plants.items():
            for key in ("neighbor_good_ids", "neighbor_bad_ids"):
                for target in record["data"].get(key, []):
                    if target == plant_id or target not in plants:
                        raise ValidationError(
                            "Choose another existing plant as neighbor."
                        )
                    if plant_id not in plants[target]["data"].get(key, []):
                        raise ValidationError(
                            "Neighbor relationships must be reciprocal."
                        )

    def set_neighbors(
        self, plant_id: str, revision: int, neighbors: dict[str, Any]
    ) -> dict[str, Any]:
        positive_revision(revision)
        if not isinstance(neighbors, dict) or set(neighbors) != NEIGHBOR_FIELDS:
            raise ValidationError("Expected all four neighbor groups.")
        with self.transaction():
            record = self.get("plants", plant_id)
            if record["revision"] != revision:
                raise ConflictError("Plant changed; reload before editing neighbors.")
            clean = validate_data("plants", {**record["data"], **neighbors})
            if any(
                name.casefold() == clean["name"].strip().casefold()
                for key in ("neighbor_good_names", "neighbor_bad_names")
                for name in clean[key]
            ):
                raise ValidationError("A plant cannot be its own neighbor.")
            plants = {p["id"]: p for p in self.list_records("plants")}
            for key in ("neighbor_good_ids", "neighbor_bad_ids"):
                if plant_id in clean[key] or any(
                    target not in plants for target in clean[key]
                ):
                    raise ValidationError("Choose another existing plant as neighbor.")
            for other_id, other in plants.items():
                if other_id == plant_id:
                    continue
                data = dict(other["data"])
                for key in ("neighbor_good_ids", "neighbor_bad_ids"):
                    ids = [v for v in data.get(key, []) if v != plant_id]
                    if other_id in clean[key]:
                        ids.append(plant_id)
                    if ids or key in data:
                        data[key] = sorted(ids)
                if data != other["data"]:
                    self._write("plants", other, validate_data("plants", data))
            if clean != record["data"]:
                self._write("plants", record, clean)
            self._touch()
        return self.get("plants", plant_id)

    def set_seed_inventory(self, changes: Any) -> list[dict[str, Any]]:
        if not isinstance(changes, list) or not 1 <= len(changes) <= 500:
            raise ValidationError("Choose between one and 500 seed changes.")
        seen: set[str] = set()
        with self.transaction():
            writes = []
            for change in changes:
                if not isinstance(change, dict) or set(change) != {
                    "id",
                    "revision",
                    "state",
                }:
                    raise ValidationError("Invalid seed inventory change.")
                plant_id = identifier(change["id"])
                positive_revision(change["revision"])
                if plant_id in seen:
                    raise ValidationError("Duplicate seed inventory change.")
                seen.add(plant_id)
                record = self.get("plants", plant_id)
                if record["revision"] != change["revision"]:
                    raise ConflictError(
                        "Plant changed; discard and reload seed choices."
                    )
                clean = validate_data(
                    "plants", {**record["data"], "seed_state": change["state"]}
                )
                writes.append((record, clean))
            for record, clean in writes:
                if clean != record["data"]:
                    self._write("plants", record, clean)
            self._touch()
        return [self.get("plants", change["id"]) for change in changes]

    def _snapshot(self, data: dict[str, Any]) -> dict[str, Any]:
        plant = {
            k: v
            for k, v in self.get("plants", data["plant_id"])["data"].items()
            if k not in GARDEN_FIELDS | {"image_data"}
        }
        variety = (
            {
                k: v
                for k, v in self.get("varieties", data["variety_id"])["data"].items()
                if k != "image_data"
            }
            if data.get("variety_id")
            else None
        )
        location = (
            self.get("locations", data["location_id"])["data"]
            if data.get("location_id")
            else None
        )
        if any(
            value and value.get("archived", False)
            for value in (plant, variety, location)
        ):
            raise ValidationError("Cannot start a culture with archived master data.")
        windows = [
            {
                key: value
                for key, value in r["data"].items()
                if key not in PLANT_MEASURE_FIELDS
            }
            for r in self.list_records(
                "growing_windows", {"plant_id": data["plant_id"]}
            )
        ]
        return {
            "plant": plant,
            "variety": variety,
            "location": location,
            "windows": windows,
        }

    def _insert(self, table: str, record: dict[str, Any]) -> None:
        data = transform_images(record["data"], self.images.put)
        if references(data):
            self._images_changed = True
        self._references(table, data)
        columns = [
            "id",
            "revision",
            "created_at",
            "updated_at",
            "data",
            *PARENTS[table],
        ]
        values = [
            record["id"],
            record["revision"],
            record["created_at"],
            record["updated_at"],
            encode(data),
            *(data.get(field) for field in PARENTS[table]),
        ]
        marks = ",".join("?" for _ in columns)
        try:
            self.db.execute(
                f"INSERT INTO {table} ({','.join(columns)}) VALUES ({marks})", values
            )
        except sqlite3.IntegrityError as err:
            raise ConflictError(
                "Record or relationship conflicts with stored data."
            ) from err

    def _new(self, table: str, data: dict[str, Any]) -> dict[str, Any]:
        stamp = now()
        record = {
            "id": uuid4().hex,
            "revision": 1,
            "created_at": stamp,
            "updated_at": stamp,
            "data": data,
        }
        self._insert(table, record)
        return record

    def _harvest_context(self, culture_id: str) -> dict[str, Any]:
        culture = self.get("cultivations", culture_id)["data"]
        snapshot = culture["snapshot"]
        location = (
            self.get("locations", culture["location_id"])["data"]
            if culture.get("location_id")
            else None
        )
        return {
            "plant_id": culture["plant_id"],
            "variety_id": culture.get("variety_id"),
            "location_id": culture.get("location_id"),
            "plant_name": snapshot["plant"]["name"],
            "variety_name": snapshot["variety"]["name"] if snapshot["variety"] else "",
            "location_name": location["name"] if location else "",
        }

    def create_plant_profile(
        self,
        plant: dict[str, Any],
        windows: list[dict[str, Any]],
        neighbors: dict[str, list[str]],
    ) -> dict[str, Any]:
        """Persist a reviewed AI profile and its periods in a single transaction."""
        clean = validate_data("plants", plant)
        prepared = [
            validate_data("growing_windows", {**w, "plant_id": "pending"})
            for w in windows
        ]
        with self.transaction():
            existing = find_existing_plant(
                self.list_records("plants", include_images=False), clean
            )
            if existing:
                raise DuplicatePlantError(existing["data"]["name"])
            plants = self.list_records("plants", stored_images=True)
            for kind in ("good", "bad"):
                ids, extra = [], []
                for name in neighbors[kind]:
                    matches = [
                        p
                        for p in plants
                        if name.strip().casefold()
                        in {
                            p["data"]["name"].strip().casefold(),
                            (p["data"].get("botanical_name") or "").strip().casefold(),
                        }
                    ]
                    if len(matches) == 1:
                        ids.append(matches[0]["id"])
                    else:
                        extra.append(name.strip())
                clean[f"neighbor_{kind}_ids"] = sorted(set(ids))
                clean[f"neighbor_{kind}_names"] = sorted(set(extra))
            clean = validate_data("plants", clean)
            record = self._new("plants", clean)
            for other in plants:
                data = dict(other["data"])
                changed = False
                for kind in ("good", "bad"):
                    key = f"neighbor_{kind}_ids"
                    opposite = (
                        "neighbor_bad_ids" if kind == "good" else "neighbor_good_ids"
                    )
                    if other["id"] in clean[key]:
                        data[key] = sorted(set(data.get(key, []) + [record["id"]]))
                        data[opposite] = [
                            v for v in data.get(opposite, []) if v != record["id"]
                        ]
                        changed = True
                if changed:
                    self._write("plants", other, validate_data("plants", data))
            for window in prepared:
                window["plant_id"] = record["id"]
                self._references("growing_windows", window)
                self._new("growing_windows", window)
            self._touch()
        return record

    def create(self, table: str, data: dict[str, Any]) -> dict[str, Any]:
        """Create validated records and an initial lifecycle event atomically."""
        if table == "plant_categories" and isinstance(data, dict):
            data = {**data, "category_value": "category_" + uuid4().hex}
        clean = validate_data(table, clean_master_data(table, data))
        if table == "plants" and any(clean.get(k) for k in NEIGHBOR_FIELDS):
            raise ValidationError("Create a plant before assigning its neighbors.")
        with self.transaction():
            if table == "plant_categories":
                self._category_unique(clean)
            if table == "plants":
                existing = find_existing_plant(
                    self.list_records("plants", include_images=False),
                    clean,
                    botanical=False,
                )
                if existing:
                    raise DuplicatePlantError(existing["data"]["name"])
            self._references(table, clean)
            if table == "bed_plantings":
                clean["family_snapshot"] = (
                    self.get("plants", clean["plant_id"])["data"].get("family") or ""
                )
            if table == "cultivations":
                clean["snapshot"] = self._snapshot(clean)
                clean.setdefault("initial_status", "sown")
                clean.setdefault("result", "unknown")
            if table == "cultivation_journal" and clean["entry_kind"] == "harvest":
                clean["harvest_context"] = self._harvest_context(
                    clean["cultivation_id"]
                )
            record = self._new(table, clean)
            if table == "cultivations":
                self._new(
                    "cultivation_events",
                    {
                        "cultivation_id": record["id"],
                        "date": clean["date"],
                        "status": clean["initial_status"],
                        "origin": "initial",
                    },
                )
            self._touch()
        return record

    def _write(self, table: str, record: dict[str, Any], data: dict[str, Any]) -> None:
        old = self.db.execute(
            f"SELECT data FROM {table} WHERE id=?", (record["id"],)
        ).fetchone()
        stored = transform_images(data, self.images.put)
        if old is not None:
            self._removed_images.update(
                references(json.loads(old[0])) - references(stored)
            )
        self._images_changed |= bool(references(stored))
        self._references(table, data)
        assignments = [
            "data=?",
            "revision=revision+1",
            "updated_at=?",
            *(f"{field}=?" for field in PARENTS[table]),
        ]
        self.db.execute(
            f"UPDATE {table} SET {','.join(assignments)} WHERE id=?",
            [
                encode(stored),
                now(),
                *(data.get(f) for f in PARENTS[table]),
                record["id"],
            ],
        )

    def update(
        self, table: str, record_id: str, patch: dict[str, Any], revision: int
    ) -> dict[str, Any]:
        """Apply patches with optimistic concurrency; never rewrite snapshots."""
        self._table(table)
        positive_revision(revision)
        if not isinstance(patch, dict) or {
            "snapshot",
            "origin",
            "harvest_context",
            "next_task_id",
            "family_snapshot",
        } & set(patch):
            raise ValidationError("Cannot edit server-managed data.")
        with self.transaction():
            record = self.get(table, record_id)
            if record["revision"] != revision:
                raise ConflictError("Record was changed; reload before editing.")
            if table == "plant_categories":
                if (
                    "category_value" in patch
                    and patch["category_value"] != record["data"]["category_value"]
                ):
                    raise ValidationError("Category values are immutable.")
            if table == "plants" and any(
                k in patch and patch[k] != record["data"].get(k)
                for k in NEIGHBOR_FIELDS
            ):
                raise ValidationError(
                    "Use the neighbor operation to keep links reciprocal."
                )
            clean = validate_data(
                table,
                clean_master_data(table, {**record["data"], **patch}),
                internal=True,
            )
            if table == "plant_categories":
                self._category_unique(clean, record_id)
            if table == "bed_plantings" and (
                clean["plant_id"] != record["data"]["plant_id"]
                or record["data"]["state"] == "planned"
            ):
                clean["family_snapshot"] = (
                    self.get("plants", clean["plant_id"])["data"].get("family") or ""
                )
            if table == "bed_layouts":
                if clean["location_id"] != record["data"]["location_id"]:
                    raise ValidationError(
                        "A bed layout cannot be reassigned to another location."
                    )
                from ..bed_geometry import validate_placement

                for placement in self.list_records(
                    "bed_plantings", {"layout_id": record_id}
                ):
                    try:
                        validate_placement(clean, placement["data"])
                    except ValueError as error:
                        raise ValidationError(
                            "Move existing plants before changing the bed boundary."
                        ) from error
            if table in (
                "varieties",
                "cultivations",
                "growing_windows",
                "cultivation_events",
                "cultivation_journal",
            ):
                immutable = {"plant_id", "variety_id", "cultivation_id"} & set(
                    PARENTS[table]
                )
                if table == "growing_windows":
                    immutable.discard("variety_id")
                if any(clean.get(k) != record["data"].get(k) for k in immutable):
                    raise ValidationError(
                        "Historical parent references cannot be reassigned."
                    )
            if (
                table == "cultivation_journal"
                and clean["entry_kind"] != record["data"]["entry_kind"]
            ):
                raise ValidationError("Journal entry kind cannot be reassigned.")
            if (
                table == "cultivation_events"
                and record["data"].get("origin") == "initial"
            ):
                if set(patch) - {"notes", "image_data"}:
                    raise ValidationError(
                        "Edit initial date/status through its cultivation."
                    )
            if table == "cultivations" and clean.get("location_id") != record[
                "data"
            ].get("location_id"):
                links = self.list_records(
                    "bed_plantings", {"cultivation_id": record_id}
                )
                if links:
                    raise ConflictError(
                        "Unlink the bed planting before moving its cultivation."
                    )
                tasks = self.list_records("tasks", {"cultivation_id": record_id})
                if any(
                    t["data"].get("location_id") is not None
                    and t["data"]["location_id"] != clean.get("location_id")
                    for t in tasks
                ):
                    raise ConflictError(
                        "Unlink explicit task locations before moving a culture."
                    )
            if (
                table == "tasks"
                and clean.get("completed")
                and not record["data"].get("completed")
                and clean.get("repeat_every_days")
                and not clean.get("next_task_id")
            ):
                try:
                    following = date.fromisoformat(clean["date"]) + timedelta(
                        days=clean["repeat_every_days"]
                    )
                except OverflowError as error:
                    raise ValidationError(
                        "Next task would exceed supported dates."
                    ) from error
                if (
                    not clean.get("repeat_until")
                    or following.isoformat() <= clean["repeat_until"]
                ):
                    child_data = {
                        k: v
                        for k, v in clean.items()
                        if k not in {"next_task_id", "completed"}
                    }
                    child_data.update(date=following.isoformat(), completed=False)
                    child = self._new("tasks", validate_data("tasks", child_data))
                    clean["next_task_id"] = child["id"]
            self._write(table, record, clean)
            if table == "cultivations" and {"date", "initial_status"} & set(patch):
                for event in self.list_records(
                    "cultivation_events", {"cultivation_id": record_id}
                ):
                    if event["data"].get("origin") == "initial":
                        updated = {
                            **event["data"],
                            "date": clean["date"],
                            "status": clean["initial_status"],
                        }
                        self._write("cultivation_events", event, updated)
            self._touch(record["revision"] + 1)
        return self.get(table, record_id)

    def delete(
        self, table: str, record_id: str, revision: int, *, confirm: bool = False
    ) -> None:
        """Never cascade-delete history; all deletions require explicit confirmation."""
        self._table(table)
        if confirm is not True:
            raise ValidationError("Deletion requires explicit confirmation.")
        positive_revision(revision)
        try:
            with self.transaction():
                record = self.get(table, record_id)
                if record["revision"] != revision:
                    raise ConflictError("Record was changed; reload before deleting.")
                if table == "plant_categories":
                    plants = [
                        p["data"]["name"]
                        for p in self.list_records("plants", include_images=False)
                        if p["data"].get("category") == record["data"]["category_value"]
                    ]
                    if plants:
                        from ..models import CategoryInUseError

                        raise CategoryInUseError(record["data"]["name"], plants)
                if (
                    table == "cultivation_events"
                    and record["data"].get("origin") == "initial"
                ):
                    raise ConflictError("Initial lifecycle event must be retained.")
                if table == "plants":
                    for other in self.list_records("plants", stored_images=True):
                        clean = dict(other["data"])
                        changed = False
                        for field in ("neighbor_good_ids", "neighbor_bad_ids"):
                            if record_id in clean.get(field, []):
                                clean[field] = [
                                    v for v in clean[field] if v != record_id
                                ]
                                changed = True
                        if changed:
                            self._write("plants", other, clean)
                    self._mark_deleted_images("growing_windows", "plant_id", record_id)
                    self._mark_deleted_images("varieties", "plant_id", record_id)
                    self.db.execute(
                        "DELETE FROM growing_windows WHERE plant_id=?", (record_id,)
                    )
                    self.db.execute(
                        "DELETE FROM varieties WHERE plant_id=?", (record_id,)
                    )
                if table == "cultivations":
                    self._mark_deleted_images(
                        "cultivation_events", "cultivation_id", record_id
                    )
                    self.db.execute(
                        "DELETE FROM cultivation_events WHERE cultivation_id=?",
                        (record_id,),
                    )
                self._mark_deleted_images(table, "id", record_id)
                self.db.execute(f"DELETE FROM {table} WHERE id=?", (record_id,))
                self._touch()
        except sqlite3.IntegrityError as err:
            raise ConflictError(
                "Record has dependent history; archive or unlink instead."
            ) from err

    def duplicate_plant(self, record_id: str, name: str) -> dict[str, Any]:
        """Copy a plant and general windows without historical observations."""
        original = self.get("plants", record_id)
        data = validate_data(
            "plants",
            {
                **{k: v for k, v in original["data"].items() if k not in GARDEN_FIELDS},
                "name": name,
                "archived": False,
            },
        )
        with self.transaction():
            result = self._new("plants", data)
            for window in self.list_records("growing_windows", {"plant_id": record_id}):
                if not window["data"].get("variety_id"):
                    self._new(
                        "growing_windows", {**window["data"], "plant_id": result["id"]}
                    )
            self._touch()
        return result

    def _histories(
        self, cultures: list[dict[str, Any]], *, include_images: bool = True
    ) -> list[dict[str, Any]]:
        grouped: dict[str, list[dict[str, Any]]] = {}
        for event in self.list_records(
            "cultivation_events", include_images=include_images
        ):
            grouped.setdefault(event["data"]["cultivation_id"], []).append(event)
        result = []
        for record in cultures:
            events = sorted(
                grouped.get(record["id"], []),
                key=lambda e: (e["data"]["date"], e["created_at"], e["id"]),
            )
            sown = [e["data"]["date"] for e in events if e["data"]["status"] == "sown"]
            result.append(
                {
                    **record,
                    "events": events,
                    "sowing_date": sown[0] if sown else None,
                    "status": events[-1]["data"]["status"]
                    if events
                    else record["data"].get("initial_status", "sown"),
                }
            )
        return sorted(
            result,
            key=lambda r: (r["sowing_date"] or r["data"]["date"], r["id"]),
            reverse=True,
        )

    def history(self, plant_id: str) -> list[dict[str, Any]]:
        """Return observed sowing dates, lifecycle and unchanged historical context."""
        self.get("plants", plant_id)
        return self._histories(
            self.list_records("cultivations", {"plant_id": plant_id})
        )

    def summary(self) -> dict[str, int]:
        """Aggregate explicit state; success is independent of lifecycle completion."""
        cultures = self._histories(
            self.list_records("cultivations", include_images=False),
            include_images=False,
        )
        return {
            "plants": sum(
                not p["data"].get("archived", False)
                for p in self.list_records("plants", include_images=False)
            ),
            "planned": sum(c["status"] == "planned" for c in cultures),
            "active": sum(
                c["status"] not in ("planned", "completed", "failed") for c in cultures
            ),
            "successful": sum(
                c["data"].get("result") == "successful" for c in cultures
            ),
            "open_tasks": sum(
                not t["data"].get("completed", False)
                for t in self.list_records("tasks", include_images=False)
            ),
        }

    def export_data(self, include_images: bool = True) -> dict[str, Any]:
        """Export all records, optionally omitting original image payloads."""
        tables = {
            t: self.list_records(t, stored_images=not include_images) for t in TABLES
        }
        if not include_images:
            tables = without_images(tables)
            # A journal row with only a photo has no meaningful content in this export.
            tables["cultivation_journal"] = [
                record
                for record in tables["cultivation_journal"]
                if record["data"].get("entry_kind") == "harvest"
                or record["data"].get("title")
                or record["data"].get("notes")
            ]
        return {
            "format_version": FORMAT_VERSION,
            "schema_version": SCHEMA_VERSION,
            "exported_at": now(),
            "tables": tables,
            **({} if include_images else {"images_included": False}),
        }

    def export_archive(self) -> BinaryIO:
        """Produce a portable ZIP with compact metadata and byte-identical originals."""
        payload = {
            "format_version": FORMAT_VERSION,
            "schema_version": SCHEMA_VERSION,
            "exported_at": now(),
            "tables": {
                table: self.list_records(table, stored_images=True) for table in TABLES
            },
        }
        names = references(payload)
        metadata = encode(payload).encode()
        total = len(metadata) + sum(
            self.images.path("gp-image:" + name).stat().st_size for name in names
        )
        if len(metadata) > MAX_ARCHIVE_METADATA or total > MAX_ARCHIVE_BYTES:
            raise ValidationError(
                "Image archive exceeds 4 GiB or metadata exceeds 64 MiB."
            )
        output = TemporaryFile()
        try:
            with zipfile.ZipFile(output, "w", allowZip64=True) as archive:
                archive.writestr(
                    "garden-planner.json",
                    metadata,
                    compress_type=zipfile.ZIP_DEFLATED,
                )
                for name in sorted(names):
                    archive.write(
                        self.images.path("gp-image:" + name), "images/" + name
                    )
            output.seek(0)
            return output
        except BaseException:
            output.close()
            raise

    def _read_uploaded_archive(self, file: BinaryIO) -> Any:
        """Verify archive contents without loading all media or extracting paths."""
        file.seek(0)
        try:
            with zipfile.ZipFile(file) as archive:
                entries = archive.infolist()
                if len(entries) > MAX_RECORDS * 4 + 1 or len(
                    {entry.filename for entry in entries}
                ) != len(entries):
                    raise ImportValidationError("Invalid image archive entries.")
                if sum(entry.file_size for entry in entries) > MAX_ARCHIVE_BYTES:
                    raise ImportValidationError("Image archive exceeds 4 GiB.")
                metadata = archive.getinfo("garden-planner.json")
                if metadata.file_size > MAX_ARCHIVE_METADATA:
                    raise ImportValidationError(
                        "Image archive metadata exceeds 64 MiB."
                    )
                payload = json.loads(archive.read(metadata))
                names = references(payload)
                if {entry.filename for entry in entries} != {
                    "garden-planner.json",
                    *("images/" + name for name in names),
                }:
                    raise ImportValidationError(
                        "Image archive files do not match its metadata."
                    )
                for name in names:
                    entry = archive.getinfo("images/" + name)
                    if (
                        not REFERENCE.fullmatch("gp-image:" + name)
                        or entry.file_size > MAX_ORIGINAL_BYTES
                    ):
                        raise ImportValidationError(
                            "Invalid original image in archive."
                        )
                    raw = archive.read(entry)
                    if hashlib.sha256(raw).hexdigest() != name.rsplit(".", 1)[0]:
                        raise ImportValidationError(
                            "Image archive checksum does not match."
                        )
                    kind = name.rsplit(".", 1)[1]
                    reference = self.images.put(
                        f"data:image/{kind};base64,"
                        + base64.b64encode(raw).decode("ascii")
                    )
                    if reference != "gp-image:" + name:
                        raise ImportValidationError(
                            "Image archive checksum does not match."
                        )
                return payload
        except (OSError, ValueError, KeyError, zipfile.BadZipFile, RuntimeError) as err:
            raise ImportValidationError(
                "Invalid Garden Planner image archive."
            ) from err

    def _read_import(
        self,
        payload: Any,
        *,
        staged: bool = False,
        progress: Callable[[str, int, int], None] | None = None,
    ) -> dict[str, list[dict[str, Any]]]:
        if not staged and len(encode(payload).encode()) > MAX_IMPORT_BYTES:
            raise ValidationError("Import exceeds 20 MiB.")
        if (
            not isinstance(payload, dict)
            or set(payload) - {"images_included"}
            != {
                "format_version",
                "schema_version",
                "exported_at",
                "tables",
            }
            or (
                "images_included" in payload
                and type(payload["images_included"]) is not bool
            )
        ):
            raise ValidationError("Invalid export envelope.")
        if (
            type(payload["format_version"]) is not int
            or payload["format_version"] != FORMAT_VERSION
        ):
            raise ValidationError("Unsupported exchange format version.")
        if (
            type(payload["schema_version"]) is not int
            or not 1 <= payload["schema_version"] <= SCHEMA_VERSION
        ):
            raise ValidationError("Unsupported exchange schema version.")
        timestamp(payload["exported_at"])
        tables = payload["tables"]
        if not isinstance(tables, dict) or set(tables) - set(TABLES):
            raise ValidationError("Import contains unknown tables.")
        missing = set(TABLES) - set(tables)
        if any(payload["schema_version"] >= TABLE_VERSIONS.get(t, 1) for t in missing):
            raise ValidationError("Import must include every known table.")
        tables = {**{t: [] for t in TABLE_VERSIONS}, **tables}
        if any(not isinstance(tables[t], list) for t in TABLES):
            raise ValidationError("Each import table must be a list.")
        if sum(len(tables[t]) for t in TABLES) > MAX_RECORDS:
            raise ValidationError("Too many imported records.")
        result: dict[str, list[dict[str, Any]]] = {}
        for table in TABLES:
            seen: set[str] = set()
            result[table] = []
            total = len(tables[table])
            if progress and total:
                progress(table, 0, total)
            for index, record in enumerate(tables[table], 1):
                if not isinstance(record, dict) or set(record) != {
                    "id",
                    "revision",
                    "created_at",
                    "updated_at",
                    "data",
                }:
                    raise ValidationError("Invalid imported record envelope.")
                rid = identifier(record["id"])
                if rid in seen:
                    raise ValidationError("Duplicate record ID in import.")
                seen.add(rid)
                positive_revision(record["revision"])
                timestamp(record["created_at"])
                timestamp(record["updated_at"])
                try:
                    clean = validate_data(
                        table,
                        clean_master_data(
                            table,
                            without_images(record["data"])
                            if payload.get("images_included") is False
                            else record["data"],
                        ),
                        internal=True,
                    )
                    clean = transform_images(clean, self.images.put)
                except ValidationError as err:
                    data = record["data"]
                    name = (
                        data.get("name") or data.get("lot_label")
                        if isinstance(data, dict)
                        else None
                    )
                    context = f" ({name[:120]})" if isinstance(name, str) else ""
                    raise ImportValidationError(
                        f"{table}[{index}]{context}: {err}"
                    ) from err
                if table == "bed_plantings" and "family_snapshot" not in clean:
                    raise ValidationError("Imported bed planting lacks family history.")
                if table == "cultivations" and "snapshot" not in clean:
                    raise ValidationError(
                        "Imported culture lacks its historical snapshot."
                    )
                result[table].append({**record, "data": clean})
                if progress and (index == total or index % 5 == 0):
                    progress(table, index, total)
        if payload["schema_version"] < 6:
            from ..categories import canonical_legacy, legacy_categories

            for plant in result["plants"]:
                if plant["data"].get("category"):
                    plant["data"]["category"] = canonical_legacy(
                        plant["data"]["category"]
                    )
            result["plant_categories"] = legacy_categories(
                {r["data"].get("category", "") for r in result["plants"]},
                payload["exported_at"],
            )
        return result

    @staticmethod
    def _import_conflict(
        table: str,
        previous: dict[str, Any],
        record: dict[str, Any],
        current: dict[str, dict[str, dict[str, Any]]],
    ) -> dict[str, Any]:
        """Explain conflicting content and metadata without returning image data."""
        data = previous["data"]
        title = next(
            (
                data[key]
                for key in ("name", "title", "lot_label")
                if isinstance(data.get(key), str) and data[key]
            ),
            "",
        )
        plant_id = data.get("plant_id")
        if not plant_id and data.get("cultivation_id"):
            culture = current["cultivations"].get(data["cultivation_id"], {})
            plant_id = culture.get("data", {}).get("plant_id")
        plant = current["plants"].get(plant_id, {}).get("data", {}).get("name", "")
        if plant and plant != title:
            title = f"{plant} · {title}" if title else plant
        if data.get("activity"):
            title = f"{title} · {data['activity']}" if title else data["activity"]
        if data.get("date"):
            title = f"{title} · {data['date']}" if title else data["date"]

        differences = []

        def display(value: Any, image: bool) -> str:
            if image:
                return str(len(value) if isinstance(value, list) else int(bool(value)))
            if isinstance(value, str):
                text = value
            else:
                text = encode(value)
            return text[:240] + ("…" if len(text) > 240 else "")

        for scope, old, new in (
            ("data", data, record["data"]),
            ("metadata", previous, record),
        ):
            fields = sorted(set(old) | set(new))
            if scope == "metadata":
                fields = [key for key in fields if key not in {"id", "data"}]
            for field in fields:
                old_present, new_present = field in old, field in new
                if (
                    old_present
                    and new_present
                    and encode(old[field]) == encode(new[field])
                ):
                    continue
                image = field in {"image_data", "pruning_images"}
                # Snapshot contents may be large and contain nested image data.
                nested = isinstance(old.get(field), dict) or isinstance(
                    new.get(field), dict
                )
                differences.append(
                    {
                        "field": field,
                        "scope": scope,
                        "image": image,
                        "structured": nested,
                        "current": display(old[field], image)
                        if old_present and not nested
                        else None,
                        "incoming": display(new[field], image)
                        if new_present and not nested
                        else None,
                    }
                )
        return {
            "table": table,
            "id": record["id"],
            "name": title[:240],
            "differences": differences,
        }

    def _plan(
        self,
        payload: Any,
        mode: str,
        *,
        upload_digest: str | None = None,
        progress: Callable[[str, int, int], None] | None = None,
        resolutions: dict[str, str] | None = None,
        previous_token: str | None = None,
    ) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
        if mode not in {"merge", "replace"}:
            raise ValidationError("Import mode must be merge or replace.")
        if resolutions is None:
            resolutions = {}
        if (
            not isinstance(resolutions, dict)
            or (mode != "merge" and resolutions)
            or any(
                not isinstance(key, str)
                or not isinstance(choice, str)
                or choice not in {"keep", "incoming"}
                for key, choice in resolutions.items()
            )
        ):
            raise ValidationError("Invalid import conflict decisions.")
        tables = self._read_import(
            payload, staged=upload_digest is not None, progress=progress
        )
        if progress:
            progress("relationships", 0, 0)
        current = {
            t: {r["id"]: r for r in self.list_records(t, stored_images=True)}
            for t in TABLES
        }
        desired = {t: dict(current[t]) if mode == "merge" else {} for t in TABLES}
        conflicts: list[dict[str, Any]] = []
        matched_resolutions: set[str] = set()
        inserted = skipped = updated = metadata_skipped = 0
        for table in TABLES:
            for record in tables[table]:
                previous = current[table].get(record["id"])
                if mode == "merge" and previous is not None:
                    if payload.get("images_included") is False:
                        record["data"] = preserve_images(
                            record["data"], previous["data"]
                        )
                    # Revisions and timestamps belong to their own database.
                    # Identical record content can always retain its local metadata.
                    if encode(previous["data"]) == encode(record["data"]):
                        skipped += 1
                        if any(
                            previous[field] != record[field]
                            for field in ("revision", "created_at", "updated_at")
                        ):
                            metadata_skipped += 1
                        continue
                    key = f"{table}/{record['id']}"
                    choice = resolutions.get(key)
                    if choice:
                        matched_resolutions.add(key)
                    if choice == "keep":
                        skipped += 1
                        continue
                    if choice == "incoming":
                        updated += 1
                    else:
                        # Keep large previews bounded while retaining all IDs.
                        conflicts.append(
                            self._import_conflict(table, previous, record, current)
                            if len(conflicts) < 100
                            else {"table": table, "id": record["id"]}
                        )
                else:
                    inserted += int(previous is None)
                    updated += int(
                        previous is not None and encode(previous) != encode(record)
                    )
                desired[table][record["id"]] = record
        generation = self.db.execute(
            "SELECT value FROM settings WHERE key='generation'"
        ).fetchone()[0]
        token_data = {
            "payload": payload
            if upload_digest is None
            else {"upload_digest": upload_digest},
            "mode": mode,
            "generation": generation,
        }
        original_token = hashlib.sha256(encode(token_data).encode()).hexdigest()
        if previous_token is not None and previous_token != original_token:
            raise ConflictError("Import preview expired; preview again.")
        if set(resolutions) != matched_resolutions:
            raise ValidationError(
                "Import conflict decisions no longer match the preview."
            )
        if resolutions:
            token_data["resolutions"] = resolutions
        token = (
            hashlib.sha256(encode(token_data).encode()).hexdigest()
            if resolutions
            else original_token
        )

        if not conflicts:
            for table in TABLES:
                for record in desired[table].values():
                    data = record["data"]
                    for field, target in PARENTS[table].items():
                        if (
                            data.get(field) is not None
                            and data[field] not in desired[target]
                        ):
                            raise ValidationError(
                                f"Import contains a dangling relationship: {table} "
                                f"record {record['id']} references missing {target} "
                                f"record {data[field]} via {field}."
                            )
                    if data.get("variety_id") and desired["varieties"][
                        data["variety_id"]
                    ]["data"]["plant_id"] != data.get("plant_id"):
                        raise ValidationError(
                            "Imported variety belongs to a different plant."
                        )
                    if (
                        table == "cultivation_journal"
                        and data["entry_kind"] == "harvest"
                    ):
                        context = data.get("harvest_context")
                        parent = desired["cultivations"][data["cultivation_id"]]["data"]
                        if not context or any(
                            context.get(k) != parent.get(k)
                            for k in ("plant_id", "variety_id")
                        ):
                            raise ValidationError(
                                "Harvest context disagrees with its culture."
                            )
                    if table == "tasks" and data.get("cultivation_id"):
                        parent = desired["cultivations"][data["cultivation_id"]]["data"]
                        if any(
                            data.get(k) is not None and data[k] != parent.get(k)
                            for k in ("plant_id", "location_id")
                        ):
                            raise ValidationError(
                                "Imported task relationships disagree."
                            )
            from ..bed_geometry import validate_placement

            locations = [
                r["data"]["location_id"] for r in desired["bed_layouts"].values()
            ]
            if len(locations) != len(set(locations)):
                raise ValidationError("Only one layout per location is supported.")
            for record in desired["bed_plantings"].values():
                data = record["data"]
                layout = desired["bed_layouts"][data["layout_id"]]["data"]
                try:
                    validate_placement(layout, data)
                except ValueError as error:
                    raise ValidationError(str(error)) from error
                if data.get("cultivation_id"):
                    culture = desired["cultivations"][data["cultivation_id"]]["data"]
                    if (
                        culture["plant_id"] != data["plant_id"]
                        or culture.get("variety_id") != data.get("variety_id")
                        or culture.get("location_id") != layout["location_id"]
                    ):
                        raise ValidationError("Imported planting and culture disagree.")
            category_values = [
                r["data"]["category_value"]
                for r in desired["plant_categories"].values()
            ]
            if len(set(category_values)) != len(category_values):
                raise ValidationError("Imported categories must have unique values.")
            if any(
                p["data"].get("category")
                and p["data"]["category"] not in category_values
                for p in desired["plants"].values()
            ):
                raise ValidationError("Imported plant category is missing.")
            self._neighbor_graph(desired["plants"])
            initial_events: dict[str, list[dict[str, Any]]] = {}
            for event in desired["cultivation_events"].values():
                if event["data"].get("origin") == "initial":
                    initial_events.setdefault(
                        event["data"]["cultivation_id"], []
                    ).append(event)
            for culture in desired["cultivations"].values():
                initial = initial_events.get(culture["id"], [])
                if (
                    len(initial) != 1
                    or initial[0]["data"]["date"] != culture["data"]["date"]
                    or initial[0]["data"]["status"]
                    != culture["data"].get("initial_status", "sown")
                ):
                    raise ValidationError(
                        "Each culture requires one matching initial event."
                    )
        deleted = sum(len(set(current[t]) - set(desired[t])) for t in TABLES)
        return tables, {
            "token": token,
            "mode": mode,
            "inserted": inserted,
            "skipped": skipped,
            "metadata_skipped": metadata_skipped,
            **(
                {"images_included": False}
                if payload.get("images_included") is False
                else {}
            ),
            "updated": updated,
            "deleted": deleted,
            "conflicts": conflicts,
            "counts": {t: len(desired[t]) for t in TABLES},
        }

    def preview_import(
        self,
        payload: Any,
        mode: str = "merge",
        *,
        resolutions: dict[str, str] | None = None,
        previous_token: str | None = None,
    ) -> dict[str, Any]:
        """Bind an import preview to the payload, decisions and current state."""
        return self._plan(
            payload, mode, resolutions=resolutions, previous_token=previous_token
        )[1]

    def import_data(
        self,
        payload: Any,
        token: str,
        mode: str = "merge",
        *,
        upload_digest: str | None = None,
        progress: Callable[[str, int, int], None] | None = None,
        resolutions: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        """Apply a reviewed import atomically, honoring explicit conflict decisions."""
        with self.transaction():
            if progress:
                progress("apply_check", 0, 0)
            tables, plan = self._plan(
                payload, mode, upload_digest=upload_digest, resolutions=resolutions
            )
            if token != plan["token"]:
                raise ConflictError("Import preview expired; preview again.")
            if plan["conflicts"]:
                raise ConflictError(
                    "Merge would overwrite existing records; resolve conflicts first."
                )
            if mode == "replace" or plan["updated"]:
                if progress:
                    progress("apply_backup", 0, 0)
                self.backup("before-replace", in_transaction=True)
            if mode == "replace":
                for table in reversed(TABLES):
                    for row in self.db.execute(
                        f"SELECT data FROM {table} WHERE data LIKE '%gp-image:%'"
                    ):
                        self._removed_images.update(references(json.loads(row[0])))
                    self.db.execute(f"DELETE FROM {table}")
            generation = int(
                self.db.execute(
                    "SELECT value FROM settings WHERE key='generation'"
                ).fetchone()[0]
            )
            highest_revision = generation
            total = sum(len(records) for records in tables.values())
            done = 0
            if progress:
                progress("apply_records", 0, total)
            for table in TABLES:
                existing = {
                    r["id"]: r for r in self.list_records(table, include_images=False)
                }
                for record in tables[table]:
                    if record["id"] not in existing:
                        if mode == "replace":
                            record = {
                                **record,
                                "revision": max(generation, record["revision"]) + 1,
                            }
                        highest_revision = max(highest_revision, record["revision"])
                        self._insert(table, record)
                    elif (
                        resolutions
                        and resolutions.get(f"{table}/{record['id']}") == "incoming"
                    ):
                        previous = existing[record["id"]]
                        try:
                            self._write(table, previous, record["data"])
                        except sqlite3.IntegrityError as err:
                            raise ValidationError(
                                "Selected import record conflicts with a stored "
                                f"relationship: {table}/{record['id']}."
                            ) from err
                        highest_revision = max(
                            highest_revision, previous["revision"] + 1
                        )
                    done += 1
                    if progress and (done == total or done % 5 == 0):
                        progress("apply_records", done, total)
            self._touch(highest_revision)
            if progress:
                progress("apply_commit", total, total)
        return plan

    @staticmethod
    def _read_uploaded_json(file: BinaryIO) -> Any:
        file.seek(0)
        try:
            return json.load(file)
        except (ValueError, RecursionError) as err:
            raise ImportValidationError("The uploaded file is not valid JSON.") from err

    def preview_uploaded_json(
        self,
        file: BinaryIO,
        mode: str,
        digest: str,
        progress: Callable[[str, int, int], None],
        *,
        resolutions: dict[str, str] | None = None,
        previous_token: str | None = None,
        archive: bool = False,
    ) -> dict[str, Any]:
        return self._plan(
            self._read_uploaded_archive(file)
            if archive
            else self._read_uploaded_json(file),
            mode,
            upload_digest=digest,
            progress=progress,
            resolutions=resolutions,
            previous_token=previous_token,
        )[1]

    def apply_uploaded_json(
        self,
        file: BinaryIO,
        mode: str,
        digest: str,
        token: str,
        progress: Callable[[str, int, int], None] | None = None,
        *,
        resolutions: dict[str, str] | None = None,
        archive: bool = False,
    ) -> dict[str, Any]:
        if progress:
            progress("apply_check", 0, 0)
        return self.import_data(
            self._read_uploaded_archive(file)
            if archive
            else self._read_uploaded_json(file),
            token,
            mode,
            upload_digest=digest,
            progress=progress,
            resolutions=resolutions,
        )

    def backup(self, reason: str = "manual", *, in_transaction: bool = False) -> str:
        """Create a standalone consistent backup, never copy an active WAL file."""
        folder = self.directory / "backups"
        folder.mkdir(exist_ok=True, mode=0o700)
        if reason not in {"manual", "before-migration", "before-replace"}:
            raise ValidationError("Unknown backup reason.")
        name = f"{reason}-{uuid4().hex}.sqlite3"
        target = folder / name
        partial = target.with_suffix(".sqlite3.partial")
        # A second read connection sees the committed pre-transaction state.
        source = (
            sqlite3.connect(f"{self.path.as_uri()}?mode=ro", uri=True)
            if in_transaction
            else self.db
        )
        try:
            with closing(sqlite3.connect(partial)) as destination:
                source.backup(destination)
                for table in TABLES:
                    if not destination.execute(
                        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
                        (table,),
                    ).fetchone():
                        continue
                    for rid, raw in destination.execute(
                        f"SELECT id, data FROM {table} WHERE data LIKE '%gp-image:%'"
                    ):
                        hydrated = transform_images(json.loads(raw), self.images.get)
                        destination.execute(
                            f"UPDATE {table} SET data=? WHERE id=?",
                            (encode(hydrated), rid),
                        )
                destination.commit()
            partial.chmod(0o600)
            partial.replace(target)
        finally:
            if in_transaction:
                source.close()
        return name

    def claim_reminder(self, key: str, description: str) -> bool:
        """Reserve before sending; never automatically retry uncertain attempts."""
        if (
            not isinstance(key, str)
            or len(key) > 200
            or not isinstance(description, str)
        ):
            raise ValidationError("Invalid reminder key.")
        with self.transaction():
            cursor = self.db.execute(
                "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
                (
                    "delivery:" + key,
                    encode(
                        {"state": "reserved", "description": description, "at": now()}
                    ),
                ),
            )
            return cursor.rowcount == 1

    def finish_reminder(self, key: str, state: str) -> None:
        """Record a definite result while retaining reservations across restarts."""
        if state not in {"sent", "uncertain"}:
            raise ValidationError("Invalid reminder state.")
        self.db.execute(
            "UPDATE settings SET value=json_set(value, '$.state', ?) WHERE key=?",
            (state, "delivery:" + key),
        )

    def reminder_log(self) -> list[dict[str, Any]]:
        """Keep delivery state separate from garden imports to prevent duplicates."""
        return [
            json.loads(row[0])
            for row in self.db.execute(
                "SELECT value FROM settings WHERE key LIKE 'delivery:%' "
                "ORDER BY json_extract(value, '$.at') DESC LIMIT 200"
            )
        ]

    def list_backups(self) -> list[str]:
        """Expose generated names only, not arbitrary filesystem browsing."""
        folder = self.directory / "backups"
        return sorted(
            p.name
            for p in folder.glob("*.sqlite3")
            if p.is_file()
            and not p.is_symlink()
            and not p.with_name(p.name + "-journal").exists()
        )

    def list_backup_details(self) -> list[dict[str, Any]]:
        """Return timestamps and actual file sizes, newest first."""
        folder = self.directory / "backups"
        details: list[dict[str, Any]] = []
        for name in self.list_backups():
            info = (folder / name).stat()
            details.append(
                {
                    "name": name,
                    "created_at": datetime.fromtimestamp(
                        info.st_mtime, UTC
                    ).isoformat(),
                    "size_bytes": info.st_size,
                }
            )
        return sorted(details, key=lambda backup: backup["created_at"], reverse=True)

    def read_backup(self, name: str) -> dict[str, Any]:
        """Validate a managed backup without replacing the live connection."""
        if name not in self.list_backups() or Path(name).name != name:
            raise ValidationError("Unknown managed backup.")
        path = self.directory / "backups" / name
        with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as source:
            source.row_factory = sqlite3.Row
            if (
                source.execute("PRAGMA application_id").fetchone()[0] != APPLICATION_ID
                or not 1
                <= source.execute("PRAGMA user_version").fetchone()[0]
                <= SCHEMA_VERSION
            ):
                raise ValidationError("Backup schema is not supported for restore.")
            if (
                source.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
                or source.execute("PRAGMA foreign_key_check").fetchone()
            ):
                raise ValidationError("Backup integrity check failed.")
            if source.execute("PRAGMA user_version").fetchone()[0] < SCHEMA_VERSION:
                with TemporaryDirectory(prefix="garden-planner-restore-") as temp:
                    directory = Path(temp)
                    with closing(
                        sqlite3.connect(directory / "garden_planner.sqlite3")
                    ) as target:
                        source.backup(target)
                    migrated = Database(directory)
                    try:
                        migrated.open()
                        payload = migrated.export_data()
                        payload["exported_at"] = "2000-01-01T00:00:00+00:00"
                        return payload
                    finally:
                        migrated.close()
            return {
                "format_version": FORMAT_VERSION,
                "schema_version": SCHEMA_VERSION,
                "exported_at": "2000-01-01T00:00:00+00:00",
                "tables": {
                    t: [
                        self._record(row)
                        for row in source.execute(f"SELECT * FROM {t} ORDER BY id")
                    ]
                    for t in TABLES
                },
            }

    def preview_restore(self, name: str) -> dict[str, Any]:
        """Require a separate review before destructive restoration."""
        return self.preview_import(self.read_backup(name), "replace")

    def restore(self, name: str, token: str) -> dict[str, Any]:
        """Restore validated records transactionally, with a pre-restore backup."""
        return self.import_data(self.read_backup(name), token, "replace")
