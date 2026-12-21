"""Version preparation updates all required metadata before publication."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.prepare_release import prepare


class PrepareReleaseTests(unittest.TestCase):
    def test_updates_version_and_notes_without_overwriting_existing_release(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest = root / "custom_components/garden_planner/manifest.json"
            manifest.parent.mkdir(parents=True)
            manifest.write_text('{"version": "1.0.5", "domain": "garden_planner"}')
            frontend = root / "frontend"
            frontend.mkdir()
            (frontend / "package.json").write_text('{"version": "1.0.5"}')
            (frontend / "package-lock.json").write_text(
                '{"version": "1.0.5", "packages": {"": {"version": "1.0.5"}}}'
            )
            (root / "pyproject.toml").write_text('[project]\nversion = "1.0.5"\n')
            changelog = root / "CHANGELOG.md"
            changelog.write_text(
                "# Changelog\n\n## Unreleased\n\n- New feature.\n\n"
                "## 1.0.5\n\n- Previous release.\n"
            )
            notes = root / "docs/releases"
            notes.mkdir(parents=True)
            with patch("scripts.prepare_release.validate", return_value=[]):
                prepare(root, "1.0.6")
                with self.assertRaises(ValueError):
                    prepare(root, "1.0.6")
            self.assertEqual(json.loads(manifest.read_text())["version"], "1.0.6")
            self.assertEqual(
                json.loads((frontend / "package.json").read_text())["version"], "1.0.6"
            )
            lock = json.loads((frontend / "package-lock.json").read_text())
            self.assertEqual(lock["version"], "1.0.6")
            self.assertEqual(lock["packages"][""]["version"], "1.0.6")
            self.assertIn('version = "1.0.6"', (root / "pyproject.toml").read_text())
            self.assertIn("- New feature.", (notes / "v1.0.6.md").read_text())
            self.assertIn("- Previous release.", changelog.read_text())
            self.assertNotIn("## Unreleased", changelog.read_text())
