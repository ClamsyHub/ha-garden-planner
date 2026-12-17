"""Verify the waiting period and protection for replies."""

import unittest
from datetime import UTC, datetime, timedelta

from scripts.close_awaiting_feedback import label_started, ready


class AwaitingFeedbackTests(unittest.TestCase):
    def test_wait_starts_when_label_is_reapplied(self) -> None:
        events = [
            {
                "event": event,
                "label": {"name": "awaiting feedback"},
                "created_at": f"2026-12-{day:02d}T12:00:00Z",
            }
            for event, day in (("labeled", 1), ("unlabeled", 6), ("labeled", 7))
        ]
        self.assertIsNone(label_started(events[:2]))
        start = datetime(2026, 12, 7, 12, tzinfo=UTC)
        self.assertEqual(label_started(events), start)
        self.assertFalse(ready(start, start + timedelta(days=7, seconds=-1), []))
        self.assertTrue(ready(start, start + timedelta(days=7), []))

    def test_any_reply_since_label_protects_issue(self) -> None:
        start = datetime(2026, 12, 1, 12, tzinfo=UTC)
        cutoff = start + timedelta(days=8)
        self.assertTrue(ready(start, cutoff, [{"created_at": "2026-12-01T11:59:59Z"}]))
        self.assertFalse(ready(start, cutoff, [{"created_at": "2026-12-01T12:00:00Z"}]))
        self.assertFalse(ready(start, cutoff, [{"created_at": "2026-12-09T12:00:01Z"}]))
