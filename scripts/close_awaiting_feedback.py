"""Close feedback requests after seven days without a reply."""

import json
import os
import subprocess
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

LABEL = "awaiting feedback"
BERLIN = ZoneInfo("Europe/Berlin")
WAIT = timedelta(days=7)


def api(path: str, *args: str) -> Any:
    """Read or update GitHub data using the workflow token."""
    output = subprocess.check_output(["gh", "api", path, *args], text=True)
    return json.loads(output)


def pages(path: str) -> list[dict[str, Any]]:
    """Read all objects from a paginated GitHub list."""
    return [item for page in api(path, "--paginate", "--slurp") for item in page]


def label_started(events: list[dict[str, Any]]) -> datetime | None:
    """Find the most recent addition of a label that is still applied."""
    for event in reversed(events):
        if (
            event["event"] in {"labeled", "unlabeled"}
            and event["label"]["name"] == LABEL
        ):
            if event["event"] == "labeled":
                return datetime.fromisoformat(event["created_at"])
            return None
    return None


def ready(started: datetime, cutoff: datetime, comments: list[dict[str, Any]]) -> bool:
    """Require seven elapsed days and no comment since the current label."""
    return cutoff - started >= WAIT and not any(
        datetime.fromisoformat(comment["created_at"]) >= started for comment in comments
    )


def main() -> None:
    """Use the nominal 10:00 cutoff even if GitHub starts the job late."""
    scheduled = os.environ.get("GITHUB_EVENT_NAME") == "schedule"
    local_now = datetime.now(BERLIN)
    if scheduled and local_now.hour != 10:
        print("Scheduled run started outside the 10:00 hour. Skipping.")
        return
    cutoff = (
        local_now.replace(hour=10, minute=0, second=0, microsecond=0).astimezone(UTC)
        if scheduled
        else datetime.now(UTC)
    )
    repo = os.environ["GITHUB_REPOSITORY"]
    query = urlencode({"state": "open", "labels": LABEL, "per_page": 100})
    for candidate in pages(f"repos/{repo}/issues?{query}"):
        if "pull_request" in candidate:
            continue
        number = candidate["number"]
        path = f"repos/{repo}/issues/{number}"
        issue = api(path)
        if issue["state"] != "open" or not any(
            label["name"] == LABEL for label in issue["labels"]
        ):
            continue
        started = label_started(pages(f"{path}/events?per_page=100"))
        if started is None or cutoff - started < WAIT:
            print(f"#{number}: label is too recent or its date is unavailable.")
            continue

        since = urlencode({"since": (started - timedelta(seconds=1)).isoformat()})
        comments = pages(f"{path}/comments?per_page=100&{since}")
        if not ready(started, cutoff, comments):
            print(f"#{number}: a reply protects this issue from closure.")
            continue
        if not scheduled:
            print(f"#{number}: eligible for closure in a scheduled run (dry run).")
            continue
        latest = api(path)
        if (
            latest["state"] != "open"
            or latest["updated_at"] != issue["updated_at"]
            or not any(label["name"] == LABEL for label in latest["labels"])
        ):
            print(f"#{number}: changed during the check. Skipping.")
            continue
        api(path, "-X", "PATCH", "-f", "state=closed", "-f", "state_reason=not_planned")
        print(f"#{number}: closed after seven days awaiting feedback.")


if __name__ == "__main__":
    main()
