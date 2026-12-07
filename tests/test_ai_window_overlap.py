"""AI calendar normalization preserves seasons and growing environments."""

import unittest
from typing import Any

from custom_components.garden_planner.ai_plants import consolidate_sowing_windows


class WindowTests(unittest.TestCase):
    def window(
        self, start: tuple[int, int], end: tuple[int, int], environment: str = "indoors"
    ) -> dict[str, Any]:
        return dict(
            activity="indoors",
            environment=environment,
            start_month=start[0],
            start_day=start[1],
            end_month=end[0],
            end_day=end[1],
            notes=str(start),
        )

    def test_containment_and_partial_overlap_merge_with_notes(self) -> None:
        windows = [
            self.window((1, 15), (3, 15)),
            self.window((3, 1), (4, 30)),
            self.window((2, 1), (2, 28)),
        ]
        result = consolidate_sowing_windows(windows)
        self.assertEqual(len(result), 1)
        self.assertEqual(
            (
                result[0]["start_month"],
                result[0]["start_day"],
                result[0]["end_month"],
                result[0]["end_day"],
            ),
            (1, 15, 4, 30),
        )
        for w in windows:
            self.assertIn(w["notes"], result[0]["notes"])

    def test_seasons_boundary_and_environments_stay_separate(self) -> None:
        windows = [
            self.window((1, 15), (3, 1)),
            self.window((3, 1), (4, 30)),
            self.window((8, 1), (9, 30)),
            self.window((1, 15), (3, 1), "greenhouse"),
        ]
        self.assertEqual(len(consolidate_sowing_windows(windows)), 4)

    def test_winter_wrap_merge(self) -> None:
        result = consolidate_sowing_windows(
            [self.window((11, 1), (2, 28)), self.window((1, 1), (3, 31))]
        )
        self.assertEqual(len(result), 1)
        self.assertEqual((result[0]["start_month"], result[0]["end_month"]), (11, 3))
