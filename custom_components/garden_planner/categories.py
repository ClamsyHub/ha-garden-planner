"""Stable category values keep plant assignments intact when names change."""

import hashlib
from typing import Any

DEFAULT_CATEGORIES = ("vegetables", "herbs", "flowers", "fruit", "other")


def canonical_legacy(value: str) -> str:
    """German labels used by old test data are aliases of the built-in categories."""
    aliases = {
        "gemüse": "vegetables",
        "kräuter": "herbs",
        "blumen": "flowers",
        "obst": "fruit",
        "sonstige": "other",
    }
    return aliases.get(value.strip().casefold(), value)


def legacy_categories(values: set[str], stamp: str) -> list[dict[str, Any]]:
    """Restore defaults and all legacy free-text categories when importing old files."""
    return [
        {
            "id": value
            if value in DEFAULT_CATEGORIES
            else "category_" + hashlib.sha256(value.encode()).hexdigest()[:32],
            "revision": 1,
            "created_at": "2026-01-01T00:00:00+00:00",
            "updated_at": "2026-01-01T00:00:00+00:00",
            "data": {"name": value, "category_value": value},
        }
        for value in sorted(
            {canonical_legacy(value) for value in values} | set(DEFAULT_CATEGORIES)
        )
        if value
    ]
