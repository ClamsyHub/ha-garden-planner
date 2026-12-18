"""Administrator-owned, bounded staging for JSON imports."""

import asyncio
import base64
import hashlib
from tempfile import TemporaryFile
from typing import Any
from uuid import uuid4

from .models import ConflictError, StorageError, ValidationError
from .storage.worker import PlannerWorker

LARGE_JSON_LIMIT = 256 * 1024 * 1024
CHUNK_BYTES = 192 * 1024
UPLOAD_OPERATIONS: dict[str, tuple[set[str], set[str]]] = {
    "import_upload_begin": ({"size", "mode"}, set()),
    "import_upload_chunk": ({"id", "offset", "chunk"}, set()),
    "import_upload_preview": ({"id"}, {"resolutions", "previous_token"}),
    "import_upload_status": ({"id"}, set()),
    "import_upload_apply": ({"id", "token", "confirm"}, set()),
    "import_upload_cancel": ({"id"}, set()),
}


class ImportUpload:
    """Stage one import per installation and release its file after inactivity."""

    def __init__(self, worker: PlannerWorker) -> None:
        self.worker = worker
        self.lock = asyncio.Lock()
        self.owner = ""
        self.upload_id = ""
        self.mode = ""
        self.size = 0
        self.received = 0
        self.file: Any = None
        self.digest = hashlib.sha256()
        self.expiry: asyncio.TimerHandle | None = None
        self.progress: tuple[str, int, int] | None = None
        self.preview_token: str | None = None
        self.resolutions: dict[str, str] | None = None

    def _expire(self) -> None:
        if self.lock.locked():
            self._touch()
        else:
            self._close()

    def _touch(self) -> None:
        if self.expiry:
            self.expiry.cancel()
        self.expiry = asyncio.get_running_loop().call_later(1800, self._expire)

    def _close(self) -> None:
        if self.expiry:
            self.expiry.cancel()
            self.expiry = None
        if self.file is not None:
            self.file.close()
            self.file = None

    async def close(self) -> None:
        """Release staging on integration unload after any in-flight call."""
        async with self.lock:
            self._close()

    def _require_owner(self, user: str, upload_id: str) -> None:
        if self.file is None or self.owner != user or self.upload_id != upload_id:
            raise ConflictError("Import upload was not found or has expired.")

    async def execute(self, operation: str, params: dict[str, Any], user: str) -> Any:
        if operation == "import_upload_status":
            self._require_owner(user, params["id"])
            return self.progress
        async with self.lock:
            if operation == "import_upload_begin":
                size, mode = params["size"], params["mode"]
                if type(size) is not int or not 1 <= size <= LARGE_JSON_LIMIT:
                    raise ValidationError("JSON import exceeds the 256 MiB limit.")
                if mode not in {"merge", "replace"}:
                    raise ValidationError("Invalid import mode.")
                if self.file is not None and self.owner != user:
                    raise ConflictError("Another administrator is preparing an import.")
                self._close()
                opening = asyncio.create_task(asyncio.to_thread(TemporaryFile))
                try:
                    self.file = await asyncio.shield(opening)
                except asyncio.CancelledError:
                    (await opening).close()
                    raise
                except OSError as err:
                    raise StorageError("Could not stage the import file.") from err
                self.owner, self.upload_id = user, uuid4().hex
                self.size, self.mode, self.received = size, mode, 0
                self.digest = hashlib.sha256()
                self.preview_token = self.progress = None
                self.resolutions = None
                self._touch()
                return self.upload_id

            self._require_owner(user, params["id"])
            self._touch()
            if operation == "import_upload_cancel":
                self._close()
                return None
            if operation == "import_upload_chunk":
                chunk, offset = params["chunk"], params["offset"]
                if (
                    not isinstance(chunk, str)
                    or len(chunk) > CHUNK_BYTES * 4 // 3
                    or type(offset) is not int
                    or offset != self.received
                    or self.preview_token
                ):
                    raise ValidationError("Unexpected import chunk or upload position.")
                try:
                    decoded = base64.b64decode(chunk, validate=True)
                except ValueError as err:
                    raise ValidationError("Invalid import chunk encoding.") from err
                if not decoded or self.received + len(decoded) > self.size:
                    raise ValidationError(
                        "Import chunk exceeds the declared file size."
                    )
                # Keep the file offset consistent even if the request is cancelled.
                write = asyncio.create_task(asyncio.to_thread(self.file.write, decoded))
                try:
                    await asyncio.shield(write)
                except asyncio.CancelledError:
                    try:
                        await write
                    finally:
                        self._close()
                    raise
                except OSError as err:
                    self._close()
                    raise StorageError(
                        "Could not write the staged import file."
                    ) from err
                self.digest.update(decoded)
                self.received += len(decoded)
                return self.received

            if self.received != self.size:
                raise ValidationError("The import file has not been fully uploaded.")
            loop = asyncio.get_running_loop()

            def report(table: str, done: int, total: int) -> None:
                loop.call_soon_threadsafe(
                    setattr, self, "progress", (table, done, total)
                )

            if operation == "import_upload_preview":
                self.progress = None
                plan = await self.worker.async_call(
                    "preview_uploaded_json",
                    self.file,
                    self.mode,
                    self.digest.hexdigest(),
                    report,
                    resolutions=params.get("resolutions"),
                    previous_token=params.get("previous_token"),
                )
                self.preview_token = plan["token"]
                self.resolutions = params.get("resolutions")
                return plan

            if params["token"] != self.preview_token or not self.preview_token:
                raise ConflictError("Import preview expired; preview again.")
            if self.mode == "replace" and params["confirm"] is not True:
                raise ValidationError("Replace import requires explicit confirmation.")
            self.progress = ("apply_check", 0, 0)
            result = await self.worker.async_call(
                "apply_uploaded_json",
                self.file,
                self.mode,
                self.digest.hexdigest(),
                self.preview_token,
                report,
                resolutions=self.resolutions,
            )
            self._close()
            return result
