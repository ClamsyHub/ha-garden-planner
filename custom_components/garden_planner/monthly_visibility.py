"""Private visibility of individual recurring monthly activity windows."""

from typing import Any

from .models import ValidationError

STORE_KEY = "garden_planner_monthly_hidden"


def hidden_windows(stored: Any, available: set[str]) -> list[str]:
    """Keep only existing window IDs; new windows are visible by default."""
    if not isinstance(stored, list):
        return []
    return sorted(
        {item for item in stored if isinstance(item, str) and item in available}
    )


def updated(stored: Any, available: set[str], window_id: str, hidden: Any) -> list[str]:
    """Apply one validated private change without modifying shared garden data."""
    if type(hidden) is not bool or window_id not in available:
        raise ValidationError("Choose an existing activity period and visibility.")
    result = set(hidden_windows(stored, available))
    if hidden:
        result.add(window_id)
    else:
        result.discard(window_id)
    return sorted(result)
