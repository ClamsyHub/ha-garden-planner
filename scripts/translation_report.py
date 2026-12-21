"""List missing translations and source changes without translating existing texts."""

import argparse
import json
import subprocess
from pathlib import Path

from scripts.check_repository import ROOT

CATALOGS = (
    ROOT / "frontend/src/locales",
    ROOT / "custom_components/garden_planner/translations",
)


def flatten(value: dict[str, object], prefix: str = "") -> dict[str, str]:
    result: dict[str, str] = {}
    for key, item in value.items():
        path = f"{prefix}/{key}"
        if isinstance(item, dict):
            result.update(flatten(item, path))
        elif isinstance(item, str):
            result[path] = item
        else:
            raise ValueError(f"Invalid translation at {path}")
    return result


def check(directory: Path, base: str | None) -> int:
    print(f"Checking {directory.relative_to(ROOT)}")
    catalogs = {
        p.stem: flatten(json.loads(p.read_text())) for p in directory.glob("*.json")
    }
    source = catalogs["en"]
    if base:
        old = flatten(
            json.loads(
                subprocess.check_output(
                    ["git", "show", f"{base}:{directory.relative_to(ROOT)}/en.json"],
                    cwd=ROOT,
                    text=True,
                )
            )
        )
        for key, value in source.items():
            if old.get(key) != value:
                print(f"SOURCE CHANGED {key}: {value}")
    issues = 0
    if len(catalogs) != 24:
        print(f"Expected 24 language catalogs, found {len(catalogs)}")
        issues += 1
    for language, catalog in sorted(catalogs.items()):
        for key in sorted(source.keys() - catalog.keys()):
            print(f"MISSING {language} {key}: {source[key]}")
            issues += 1
        for key in sorted(catalog.keys() - source.keys()):
            print(f"EXTRA {language} {key}")
            issues += 1
        for key, value in catalog.items():
            if not value.strip():
                print(f"EMPTY {language} {key}")
                issues += 1
    print(f"{len(catalogs)} catalogs, {len(source)} source strings, {issues} problems.")
    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Git ref for changed English source strings")
    args = parser.parse_args()
    return int(bool(sum(check(directory, args.base) for directory in CATALOGS)))


if __name__ == "__main__":
    raise SystemExit(main())
