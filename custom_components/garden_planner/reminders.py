"""Opt-in reminders, reserved durably before calling a local HA notify service."""

import asyncio
import hashlib
import json
import logging
from datetime import date, datetime
from html import escape
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry
from homeassistant.util import dt as dt_util

from .localized_text import localized_text
from .models import PlannerError
from .options import notification_destinations, validate_options
from .personal_tasks import PersonalTasks
from .service import PlannerService

_LOGGER = logging.getLogger(__name__)


def candidates(
    data: dict[str, Any], today: date, lead: int
) -> list[tuple[str, dict[str, Any]]]:
    """Only saved tasks can notify; raw growing windows never dispatch directly."""
    result = []
    for task in data.get("tasks", []):
        item = task["data"]
        due = date.fromisoformat(item["date"])
        if not item.get("completed") and -7 <= (due - today).days <= lead:
            result.append(
                (
                    (
                        f"window:{item['source_window_id']}:{due.isoformat()}"
                        if item.get("personal_generated")
                        else f"task:{task['id']}:{due.isoformat()}"
                    ),
                    item,
                )
            )
    return result


def email_content(item: dict[str, Any], language: str) -> tuple[str, str, str]:
    """Build matching plain and HTML reminder bodies."""
    formats = {
        "de": "%d.%m.%Y",
        "bg": "%d.%m.%Y",
        "cs": "%d.%m.%Y",
        "da": "%d.%m.%Y",
        "et": "%d.%m.%Y",
        "fi": "%d.%m.%Y",
        "hr": "%d.%m.%Y",
        "lv": "%d.%m.%Y",
        "pl": "%d.%m.%Y",
        "ro": "%d.%m.%Y",
        "sk": "%d.%m.%Y",
        "sl": "%d.%m.%Y",
        "hu": "%Y.%m.%d.",
        "lt": "%Y-%m-%d",
        "sv": "%Y-%m-%d",
        "nl": "%d-%m-%Y",
    }
    start = date.fromisoformat(item["date"])
    end = date.fromisoformat(item["end_date"]) if item.get("end_date") else start
    pattern = formats.get(language, "%d/%m/%Y")
    period = start.strftime(pattern)
    if end > start:
        period += " – " + end.strftime(pattern)
    title = " ".join(item["title"].splitlines())
    notes = str(item.get("notes") or "").strip()
    heading = localized_text(language, "Garden task")
    notes_label = localized_text(language, "Notes")
    date_label = localized_text(language, "Period" if end > start else "Date")
    plain = f"{title}\n{date_label}: {period}"
    notes_html = ""
    if notes:
        plain += f"\n\n{notes_label}\n{notes}"
        notes_html = (
            f'<h3 style="margin-bottom:8px">{escape(notes_label)}</h3>'
            f'<p style="line-height:1.55">{escape(notes).replace(chr(10), "<br>")}</p>'
        )
    html = (
        f'<!doctype html><html lang="{escape(language, quote=True)}"><head>'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '</head><body style="margin:0;background:#f2f5ef;color:#172c22;'
        'font-family:Arial,sans-serif">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
        '<tr><td align="center" style="padding:24px 12px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="max-width:560px;background:#fff;border:1px solid #dfe8df;'
        'border-radius:20px;text-align:left">'
        '<tr><td style="padding:24px 28px;background:#153e30;color:#fff;'
        'border-radius:19px 19px 0 0">'
        '<strong style="font-size:21px">Garden Planner</strong></td></tr>'
        '<tr><td style="padding:28px">'
        f'<p style="margin:0;color:#3e6952;font-size:12px;font-weight:bold;'
        f'letter-spacing:1.6px;text-transform:uppercase">{escape(heading)}</p>'
        f'<h1 style="font-size:29px;line-height:1.2;margin:8px 0 22px">'
        f"{escape(title)}</h1>"
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">'
        '<tr><td style="background:#e8f2e7;border-left:4px solid #39734f;'
        'border-radius:8px;padding:14px 16px">'
        '<strong style="font-size:13px;color:#315b44">'
        f"{escape(date_label)}</strong><br>"
        f'<span style="font-size:19px;line-height:1.6">{period}</span>'
        f"</td></tr></table>{notes_html}</td></tr></table>"
        "</td></tr></table></body></html>"
    )
    return f"Garden Planner · {title}"[:180], plain, html


class Reminders:
    """At-most-one attempt per task/window date, including across HA restarts."""

    def __init__(
        self, hass: HomeAssistant, entry: ConfigEntry, service: PlannerService
    ) -> None:
        self.hass, self.entry, self.service = hass, entry, service
        self.lock = asyncio.Lock()
        self.planner = PersonalTasks(hass, service.worker)

    async def async_check(self, instant: datetime | None = None) -> None:
        async with self.lock:
            settings = validate_options(dict(self.entry.options))
            current = dt_util.as_local(instant or dt_util.utcnow())
            users = {u.id: u for u in await self.hass.auth.async_get_users()}
            plants = await self.service.worker.async_call("list_records", "plants")
            windows = await self.service.worker.async_call(
                "list_records", "growing_windows"
            )
            personal: dict[str, list[dict[str, Any]]] = {}
            for user in users.values():
                if (
                    user.is_active
                    and not user.system_generated
                    and (
                        user.is_admin
                        or self.service.readers is None
                        or user.id in self.service.readers
                    )
                ):
                    try:
                        personal[user.id] = await self.planner.async_tasks(
                            user.id,
                            current.date(),
                            settings["language"],
                            plants,
                            windows,
                        )
                    except PlannerError:
                        _LOGGER.exception(
                            "Personal tasks unavailable; continuing other deliveries"
                        )
            # Planning is independent of notification activation and dispatch hour.
            if not settings["reminders_enabled"] or (current.hour, current.minute) < (
                settings["reminder_hour"],
                settings["reminder_minute"],
            ):
                return
            destinations = []
            for destination in notification_destinations(settings):
                if not destination["legacy"]:
                    recipient = users.get(destination["user_id"])
                    if (
                        recipient is None
                        or not recipient.is_active
                        or (
                            settings["readers"] is not None
                            and not recipient.is_admin
                            and recipient.id not in settings["readers"]
                        )
                    ):
                        continue
                signature = json.dumps(
                    [
                        destination["service"],
                        destination["entity"],
                        destination["target"],
                    ]
                )
                domain, action = destination["service"].split(".", 1)
                if not self.hass.services.has_service(domain, action):
                    _LOGGER.warning(
                        "Garden Planner reminder channel is unavailable; route skipped"
                    )
                    continue
                if destination["entity"]:
                    state = self.hass.states.get(destination["entity"])
                    if state is None or state.state == "unavailable":
                        continue
                destinations.append(
                    (
                        destination,
                        domain,
                        action,
                        hashlib.sha256(signature.encode()).hexdigest()[:24],
                    )
                )
            if not destinations:
                return
            shared_tasks = await self.service.worker.async_call("list_records", "tasks")
            jobs: list[tuple[str, dict[str, Any], str | None]] = [
                (key, message, None)
                for key, message in candidates(
                    {"tasks": shared_tasks},
                    current.date(),
                    settings["lead_days"],
                )
            ]
            for user_id, records in personal.items():
                jobs.extend(
                    (key, message, user_id)
                    for key, message in candidates(
                        {"tasks": records},
                        current.date(),
                        settings["lead_days"],
                    )
                )
            seen: set[tuple[str, str]] = set()
            for key, item, owner in jobs:
                message = f"{item['title']} · {item['date']}"
                if len(message) > 1000:
                    message = message[:999] + "…"
                for destination, domain, action, signature in destinations:
                    if owner is not None and (
                        destination["legacy"] or destination["user_id"] != owner
                    ):
                        continue
                    if (key, signature) in seen:
                        continue
                    seen.add((key, signature))
                    delivery_key = (
                        key if destination["legacy"] else f"{key}:route:{signature}"
                    )
                    if not await self.service.worker.async_call(
                        "claim_reminder", delivery_key, message
                    ):
                        continue
                    payload: dict[str, Any] = {
                        "message": message,
                        "title": "Garden Planner",
                    }
                    if destination["entity"]:
                        payload["entity_id"] = destination["entity"]
                    if destination["target"]:
                        payload["target"] = [destination["target"]]
                    send_domain, send_action = domain, action
                    if destination.get("kind") == "email":
                        payload["title"], payload["message"], html = email_content(
                            item, settings["language"]
                        )
                        entity = destination["entity"]
                        if entity:
                            entry = entity_registry.async_get(self.hass).async_get(
                                entity
                            )
                            if (
                                entry is not None
                                and entry.platform == "smtp"
                                and self.hass.services.has_service(
                                    "smtp", "send_message"
                                )
                            ):
                                send_domain, send_action = "smtp", "send_message"
                                payload["html"] = html
                        else:
                            payload["data"] = {"html": html}
                    try:
                        await self.hass.services.async_call(
                            send_domain, send_action, payload, blocking=True
                        )
                    except Exception:
                        await self.service.worker.async_call(
                            "finish_reminder", delivery_key, "uncertain"
                        )
                        _LOGGER.exception(
                            "Garden Planner reminder attempt failed; "
                            "not automatically repeated"
                        )
                    else:
                        await self.service.worker.async_call(
                            "finish_reminder", delivery_key, "sent"
                        )
