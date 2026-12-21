"""Authenticated Home Assistant transport for the Garden Planner service."""

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.components.websocket_api.decorators import (
    async_response,
    websocket_command,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)

from .const import DOMAIN
from .models import CategoryInUseError, DuplicatePlantError, PlannerError
from .service import WRITE_OPERATIONS, Actor, PlannerService

SIGNAL_CHANGED = f"{DOMAIN}_changed"
SIGNAL_AI_PROGRESS = f"{DOMAIN}_ai_progress"


@callback
def async_register_api(hass: HomeAssistant) -> None:
    """Command registration is idempotent across integration reloads."""
    websocket_api.async_register_command(hass, command)
    websocket_api.async_register_command(hass, subscribe)
    websocket_api.async_register_command(hass, ai_progress)


@websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/command",
        vol.Required("operation"): str,
        vol.Optional("parameters", default=dict): dict,
    }
)
@async_response
async def command(
    hass: HomeAssistant, connection: ActiveConnection, msg: dict[str, Any]
) -> None:
    """Never trust actor identity, roles or arbitrary filesystem paths in input."""
    service: PlannerService | None = hass.data.get(DOMAIN)
    if service is None:
        connection.send_error(msg["id"], "not_loaded", "Garden Planner is not loaded.")
        return
    if msg["operation"] == "export_archive":
        connection.send_error(
            msg["id"], "invalid_data", "Image archive requires HTTP transport."
        )
        return
    user = connection.user
    actor = Actor(user_id=user.id, is_admin=user.is_admin, is_active=user.is_active)
    try:
        result = await service.async_execute(msg["operation"], msg["parameters"], actor)
    except PlannerError as err:
        if isinstance(err, (DuplicatePlantError, CategoryInUseError)):
            connection.send_error(
                msg["id"],
                err.code,
                str(err),
                translation_key=err.code,
                translation_domain=DOMAIN,
                translation_placeholders={
                    "name": err.name,
                    **(
                        {"plants": err.plants}
                        if isinstance(err, CategoryInUseError)
                        else {}
                    ),
                },
            )
        else:
            connection.send_error(msg["id"], err.code, str(err))
        return
    connection.send_result(msg["id"], result)
    if (
        msg["operation"] in WRITE_OPERATIONS and msg["operation"] != "stage_image"
    ) or msg["operation"] == "postpone_personal_task":
        async_dispatcher_send(hass, SIGNAL_CHANGED)


@websocket_command({"type": f"{DOMAIN}/subscribe"})
@callback
def subscribe(
    hass: HomeAssistant, connection: ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send invalidation only; clients reload authorized records as needed."""
    service = hass.data.get(DOMAIN)
    user = connection.user
    if not user.is_active or (
        service is not None
        and not user.is_admin
        and service.readers is not None
        and user.id not in service.readers
    ):
        connection.send_error(msg["id"], "unauthorized", "An active user is required.")
        return

    @callback
    def changed() -> None:
        connection.send_event(msg["id"], {"changed": True})

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, SIGNAL_CHANGED, changed
    )
    connection.send_result(msg["id"])


@websocket_command(
    {
        "type": f"{DOMAIN}/ai_progress",
        vol.Required("token"): vol.All(str, vol.Length(min=1, max=120)),
    }
)
@async_response
async def ai_progress(
    hass: HomeAssistant, connection: ActiveConnection, msg: dict[str, Any]
) -> None:
    """Subscribe only to this user's owned draft, with the usual write grants."""
    service: PlannerService | None = hass.data.get(DOMAIN)
    if service is None:
        connection.send_error(msg["id"], "not_loaded", "Garden Planner is not loaded.")
        return
    user = connection.user
    try:
        await service.async_execute(
            "ai_progress",
            {"token": msg["token"]},
            Actor(user.id, user.is_admin, user.is_active),
        )
    except PlannerError as error:
        connection.send_error(msg["id"], error.code, str(error))
        return

    @callback
    def progress(event: dict[str, Any]) -> None:
        if (
            event.get("user_id") != user.id
            or event.get("token") != msg["token"]
            or not user.is_active
        ):
            return
        if not user.is_admin and (
            user.id not in service.writers
            or (service.readers is not None and user.id not in service.readers)
        ):
            return
        connection.send_event(
            msg["id"],
            {
                k: event[k]
                for k in ("step", "total", "phase", "environment", "correction")
            },
        )

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, SIGNAL_AI_PROGRESS, progress
    )
    connection.send_result(msg["id"])
