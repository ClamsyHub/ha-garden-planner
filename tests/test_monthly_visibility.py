"""Monthly hiding never alters activity windows or personal reminder choices."""

import unittest

from custom_components.garden_planner.models import ValidationError
from custom_components.garden_planner.monthly_visibility import hidden_windows, updated


class MonthlyVisibilityTests(unittest.TestCase):
    def test_existing_ids_only_and_new_period_defaults_visible(self) -> None:
        self.assertEqual(
            hidden_windows(["a", "a", "deleted", None], {"a", "new"}), ["a"]
        )
        self.assertEqual(hidden_windows({}, {"a"}), [])

    def test_changes_are_independent_and_reversible(self) -> None:
        available = {"a", "b"}
        hidden = updated([], available, "a", True)
        hidden = updated(hidden, available, "b", True)
        self.assertEqual(hidden, ["a", "b"])
        self.assertEqual(updated(hidden, available, "a", False), ["b"])
        self.assertEqual(hidden, ["a", "b"])
        for window_id, value in [("missing", True), ("a", "false"), ("a", 1)]:
            with self.assertRaises(ValidationError):
                updated(hidden, available, window_id, value)
