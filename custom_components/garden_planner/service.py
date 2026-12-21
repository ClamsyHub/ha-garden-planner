"""Authorized backend application API, independent of Home Assistant transport."""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from .exchange import export_csv, import_csv
from .import_upload import UPLOAD_OPERATIONS, ImportUpload
from .models import ImportValidationError, NotFoundError, PlannerError, ValidationError
from .storage.worker import PlannerWorker

READ_OPERATIONS = frozenset(
    {"get", "thumbnail", "original_image", "list", "snapshot", "history", "summary"}
)
WRITE_OPERATIONS = frozenset(
    {
        "ai_identify",
        "ai_progress",
        "ai_prepare",
        "ai_image",
        "ai_editor_image",
        "ai_commit",
        "stage_image",
        "create",
        "update",
        "delete",
        "duplicate_plant",
        "set_neighbors",
        "set_seed_inventory",
        "import",
        "import_upload_apply",
        "restore",
        "set_settings",
    }
)
ADMIN_OPERATIONS = frozenset(
    {
        "export",
        "export_archive",
        "preview_import",
        "import",
        "backup",
        "backups",
        "preview_restore",
        "get_settings",
        "set_settings",
        "reminder_log",
        "restore",
    }
    | UPLOAD_OPERATIONS.keys()
)


class AuthorizationError(PlannerError):
    """The actor cannot access the shared garden or perform this operation."""

    code = "unauthorized"


@dataclass(frozen=True)
class Actor:
    """Identity obtained from the authenticated HA connection, never request data."""

    user_id: str
    is_admin: bool = False
    is_active: bool = True


PARAMETERS: dict[str, tuple[set[str], set[str]]] = {
    **UPLOAD_OPERATIONS,
    "ai_config": (set(), set()),
    "ai_progress": ({"token"}, set()),
    "ai_identify": ({"query"}, {"language"}),
    "ai_prepare": ({"token", "candidate", "environments"}, set()),
    "ai_image": ({"token", "kind"}, {"index", "profile"}),
    "ai_editor_image": ({"kind"}, {"plant", "plant_id", "window", "language"}),
    "ai_commit": ({"token", "confirm", "images"}, {"profile", "discard_images"}),
    "capabilities": (set(), set()),
    "set_neighbors": ({"plant_id", "revision", "neighbors"}, set()),
    "set_seed_inventory": ({"changes"}, set()),
    "get_monthly_visibility": (set(), set()),
    "set_monthly_visibility": ({"id", "hidden"}, set()),
    "get_user_reminders": (set(), set()),
    "set_personal_task_completed": ({"id", "revision", "completed"}, set()),
    "set_user_reminders": ({"changes"}, set()),
    "set_user_reminder": ({"plant_id", "activity", "enabled"}, set()),
    "get_weather": (set(), set()),
    "postpone_personal_task": ({"id", "revision", "date"}, set()),
    "get_settings": (set(), set()),
    "set_settings": ({"settings", "confirm"}, set()),
    "reminder_log": (set(), set()),
    "thumbnail": ({"table", "id"}, {"image_index"}),
    "original_image": ({"table", "id"}, {"image_index"}),
    "stage_image": ({"image"}, set()),
    "get": ({"table", "id"}, set()),
    "list": ({"table"}, {"filters", "include_images"}),
    "create": ({"table", "data"}, set()),
    "update": ({"table", "id", "data", "revision"}, set()),
    "delete": ({"table", "id", "revision", "confirm"}, set()),
    "duplicate_plant": ({"id", "name"}, set()),
    "history": ({"plant_id"}, set()),
    "summary": (set(), set()),
    "snapshot": (set(), set()),
    "export": (set(), {"format", "include_images"}),
    "export_archive": (set(), set()),
    "preview_import": (
        {"payload"},
        {"mode", "format", "resolutions", "previous_token"},
    ),
    "import": ({"payload", "token"}, {"mode", "format", "confirm", "resolutions"}),
    "backup": (set(), set()),
    "backups": (set(), {"details"}),
    "preview_restore": ({"name"}, set()),
    "restore": ({"name", "token", "confirm"}, set()),
}


class PlannerService:
    """Single authorization boundary used by future UI and HA commands."""

    def __init__(
        self,
        worker: PlannerWorker,
        writers: frozenset[str] = frozenset(),
        readers: frozenset[str] | None = None,
    ) -> None:
        self.worker = worker
        self.import_upload = ImportUpload(worker)
        self.writers = writers
        self.readers = readers
        self.host_handler: (
            Callable[[str, dict[str, Any], Actor], Awaitable[Any]] | None
        ) = None

    async def async_execute(
        self, operation: str, params: dict[str, Any], actor: Actor
    ) -> Any:
        """Authorize, validate the command shape and dispatch a bounded operation."""
        if not actor.user_id or not actor.is_active:
            raise AuthorizationError("An active authenticated user is required.")
        if (
            not actor.is_admin
            and self.readers is not None
            and actor.user_id not in self.readers
        ):
            raise AuthorizationError(
                "Garden viewing has not been granted to this user."
            )
        if not isinstance(operation, str) or operation not in PARAMETERS:
            raise ValidationError("Unknown Garden Planner operation.")
        if operation in ADMIN_OPERATIONS and not actor.is_admin:
            raise AuthorizationError("This operation requires an administrator.")
        if (
            operation in WRITE_OPERATIONS
            and not actor.is_admin
            and actor.user_id not in self.writers
        ):
            raise AuthorizationError(
                "Garden editing has not been granted to this user."
            )
        required, optional = PARAMETERS[operation]
        if (
            not isinstance(params, dict)
            or required - set(params)
            or set(params) - required - optional
        ):
            raise ValidationError("Unknown or missing operation parameters.")
        for field in ("table", "id", "plant_id", "name", "token", "mode", "format"):
            if field in params and not isinstance(params[field], str):
                raise ValidationError(f"{field} must be text.")
        if operation == "capabilities":
            flags = (
                await self.host_handler(operation, params, actor)
                if self.host_handler
                else {}
            )
            return {
                "can_edit": actor.is_admin or actor.user_id in self.writers,
                "can_manage": actor.is_admin,
                **flags,
            }
        if operation == "reminder_log":
            return await self.worker.async_call("reminder_log")
        if operation in {
            "ai_config",
            "ai_progress",
            "ai_identify",
            "ai_prepare",
            "ai_image",
            "ai_editor_image",
            "ai_commit",
            "get_weather",
            "postpone_personal_task",
            "get_settings",
            "set_settings",
            "get_monthly_visibility",
            "set_monthly_visibility",
            "get_user_reminders",
            "set_user_reminder",
            "set_user_reminders",
            "set_personal_task_completed",
        }:
            if self.host_handler is None:
                raise ValidationError(
                    "Home Assistant settings are not available in this host."
                )
            return await self.host_handler(operation, params, actor)
        if operation in UPLOAD_OPERATIONS:
            try:
                return await self.import_upload.execute(
                    operation, params, actor.user_id
                )
            except ValidationError as err:
                raise ImportValidationError(str(err)) from err
        call = self.worker.async_call
        match operation:
            case "set_neighbors":
                return await call(
                    "set_neighbors",
                    params["plant_id"],
                    params["revision"],
                    params["neighbors"],
                )
            case "set_seed_inventory":
                return await call("set_seed_inventory", params["changes"])
            case "stage_image":
                return await call("stage_image", params["image"])
            case "thumbnail" | "original_image":
                return await call(
                    operation,
                    params["table"],
                    params["id"],
                    params.get("image_index", 0),
                )
            case "get":
                if (
                    params["table"] == "tasks"
                    and params["id"].startswith("personal-")
                    and self.host_handler
                ):
                    try:
                        return await call("get", "tasks", params["id"])
                    except NotFoundError:
                        return await self.host_handler(
                            "get_personal_task", params, actor
                        )
                return await call("get", params["table"], params["id"])
            case "snapshot":
                result = await call("snapshot")
                if self.host_handler:
                    result["tasks"].extend(
                        await self.host_handler("list_personal_tasks", {}, actor)
                    )
                return result
            case "list":
                if "filters" in params and not isinstance(params["filters"], dict):
                    raise ValidationError("Filters must be an object.")
                include_images = params.get("include_images", False)
                if type(include_images) is not bool:
                    raise ValidationError("Image inclusion must be boolean.")
                records = await call(
                    "list_records",
                    params["table"],
                    params.get("filters"),
                    include_images=include_images,
                )
                if params["table"] == "tasks" and self.host_handler:
                    personal = await self.host_handler("list_personal_tasks", {}, actor)
                    filters = params.get("filters") or {}
                    records.extend(
                        r
                        for r in personal
                        if all(r["data"].get(k) == v for k, v in filters.items())
                    )
                return records
            case "create":
                return await call("create", params["table"], params["data"])
            case "update":
                return await call(
                    "update",
                    params["table"],
                    params["id"],
                    params["data"],
                    params["revision"],
                )
            case "delete":
                return await call(
                    "delete",
                    params["table"],
                    params["id"],
                    params["revision"],
                    confirm=params["confirm"],
                )
            case "duplicate_plant":
                return await call("duplicate_plant", params["id"], params["name"])
            case "history":
                return await call("history", params["plant_id"])
            case "summary":
                return await call("summary")
            case "export_archive":
                return await call("export_archive")
            case "export":
                if params.get("format", "json") not in {"json", "csv"}:
                    raise ValidationError("Export format must be json or csv.")
                include_images = params.get("include_images", True)
                if type(include_images) is not bool:
                    raise ValidationError("Image export option must be boolean.")
                payload = await call("export_data", include_images)
                return (
                    await asyncio.to_thread(export_csv, payload)
                    if params.get("format") == "csv"
                    else payload
                )
            case "preview_import" | "import":
                if params.get("format", "json") not in {"json", "csv"}:
                    raise ValidationError("Import format must be json or csv.")
                try:
                    payload = (
                        await asyncio.to_thread(import_csv, params["payload"])
                        if params.get("format") == "csv"
                        else params["payload"]
                    )
                    mode = params.get("mode", "merge")
                    if operation == "preview_import":
                        return await call(
                            "preview_import",
                            payload,
                            mode,
                            resolutions=params.get("resolutions"),
                            previous_token=params.get("previous_token"),
                        )
                    if mode == "replace" and params.get("confirm") is not True:
                        raise ValidationError(
                            "Replace import requires explicit confirmation."
                        )
                    return await call(
                        "import_data",
                        payload,
                        params["token"],
                        mode,
                        resolutions=params.get("resolutions"),
                    )
                except ValidationError as err:
                    raise ImportValidationError(str(err)) from err
            case "backup":
                return await call("backup")
            case "backups":
                if params.get("details") is True:
                    return await call("list_backup_details")
                return await call("list_backups")
            case "preview_restore":
                return await call("preview_restore", params["name"])
            case "restore":
                if params["confirm"] is not True:
                    raise ValidationError("Restore requires explicit confirmation.")
                return await call("restore", params["name"], params["token"])
        raise ValidationError("Operation is not implemented.")
