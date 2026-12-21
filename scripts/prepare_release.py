"""Prepare version metadata and release notes locally from the unreleased changelog."""

import argparse
import json
import re
from datetime import date
from pathlib import Path

from scripts.check_repository import ROOT, validate


def prepare(root: Path, version: str) -> None:
    """Synchronize package versions without creating a tag or publishing anything."""
    if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", version):
        raise ValueError("Expected MAJOR.MINOR.PATCH.")
    manifest_path = root / "custom_components/garden_planner/manifest.json"
    manifest = json.loads(manifest_path.read_text())
    current = manifest["version"]
    if tuple(map(int, version.split("."))) <= tuple(map(int, current.split("."))):
        raise ValueError("The new version must be greater than the current version.")
    errors = validate(root)
    if errors:
        raise ValueError("; ".join(errors))
    changelog_path = root / "CHANGELOG.md"
    changelog = changelog_path.read_text()
    match = re.search(r"^## Unreleased\s*\n(.*?)(?=^## |\Z)", changelog, re.M | re.S)
    if match is None or not match.group(1).strip():
        raise ValueError("Document user-visible changes under ## Unreleased first.")
    notes = root / "docs/releases" / f"v{version}.md"
    if notes.exists():
        raise ValueError("Release notes already exist.")
    project_path = root / "pyproject.toml"
    project = project_path.read_text()
    updated, count = re.subn(
        rf'^version = "{re.escape(current)}"$',
        f'version = "{version}"',
        project,
        count=1,
        flags=re.M,
    )
    if count != 1:
        raise ValueError("Cannot locate the current project version.")
    package_path = root / "frontend/package.json"
    lock_path = root / "frontend/package-lock.json"
    package = json.loads(package_path.read_text())
    lock = json.loads(lock_path.read_text())
    if (
        package["version"] != current
        or lock["version"] != current
        or (lock["packages"][""]["version"] != current)
    ):
        raise ValueError("Frontend version metadata is inconsistent.")
    manifest["version"] = package["version"] = lock["version"] = version
    lock["packages"][""]["version"] = version
    for path, data in (
        (manifest_path, manifest),
        (package_path, package),
        (lock_path, lock),
    ):
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    project_path.write_text(updated)
    body = match.group(1).strip()
    changelog_path.write_text(
        changelog[: match.start()]
        + f"## {version} — {date.today()}\n\n{body}\n\n"
        + changelog[match.end() :]
    )
    notes.write_text(
        f"# Garden Planner {version}\n\n{body}\n\n"
        "Back up Home Assistant before updating. Restart Home Assistant and reload "
        "Garden Planner afterwards.\n"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="Approved next version, e.g. 1.0.6")
    args = parser.parse_args()
    prepare(ROOT, args.version.removeprefix("v"))
    print("Version and release notes prepared. No release has been published.")


if __name__ == "__main__":
    main()
