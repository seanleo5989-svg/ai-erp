from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "check_submission.py"
CONFIG = json.loads((ROOT / "config" / "submission.json").read_text(encoding="utf-8"))


@contextlib.contextmanager
def temp_dir():
    """Create a sandbox-writable temporary directory outside the repository."""
    path = Path(tempfile.gettempdir()) / ("aierp-test-" + uuid.uuid4().hex)
    path.mkdir()
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)


def git_test_env() -> dict[str, str]:
    """Limit Git's sandbox ownership exception to test subprocesses."""
    env = os.environ.copy()
    env.update(
        {
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": "safe.directory",
            "GIT_CONFIG_VALUE_0": "*",
        }
    )
    return env


class CheckSubmissionTests(unittest.TestCase):
    def setUp(self):
        self._temporary_directory = temp_dir()
        self.repo = self._temporary_directory.__enter__()
        subprocess.run(
            ["git", "init", "--quiet", self.repo],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=git_test_env(),
        )
        self.create_complete_repository()
        self.git_add()

    def tearDown(self):
        self._temporary_directory.__exit__(None, None, None)

    def write(self, relative_path: str, content: str) -> Path:
        path = self.repo / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def create_complete_repository(self) -> None:
        workflow_ids = [item["id"] for item in CONFIG["workflows"]]
        readme = (
            "# Complete repository\n\n"
            "![workflow](docs/screenshots/workflow.png)\n\n"
            + " ".join(workflow_ids)
            + "\n\nהאפליקציה: https://example.com/app\n"
        )
        self.write("README.md", readme)
        self.write("docs/screenshots/workflow.png", "not a real image\n")
        self.write("templates/invoice.html", "<!doctype html><title>Invoice</title>\n")
        self.write("docs/rag/policy.md", "# Policy\n")
        self.write("config/submission.json", json.dumps(CONFIG, ensure_ascii=False))
        for item in CONFIG["workflows"]:
            self.write(
                f"workflows/{item['id']}-export.json",
                json.dumps({"nodes": [], "connections": {}}),
            )

    def git_add(self, *paths: str) -> None:
        command = ["git", "-C", self.repo, "add"]
        command.extend(paths or (".",))
        subprocess.run(
            command,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=git_test_env(),
        )

    def run_checker(self, *arguments: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, SCRIPT, "--root", self.repo, *arguments],
            check=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=git_test_env(),
        )

    def assert_status(
        self, completed: subprocess.CompletedProcess[str], status: str, requirement: str
    ) -> None:
        self.assertIn(f"{status:<4}  {requirement:<4}  ", completed.stdout)

    def test_complete_repository_passes_every_check(self):
        completed = self.run_checker()

        self.assertEqual(0, completed.returncode, completed.stderr)
        for requirement in (
            "R03",
            "R03b",
            "R04",
            "R04b",
            "R05",
            "R06",
            "R07",
            "R08",
            "R08b",
            "R08c",
        ):
            self.assert_status(completed, "PASS", requirement)
        self.assertIn("Summary: 10 PASS, 0 WARN, 0 FAIL", completed.stdout)

    def test_r03_fails_without_a_local_screenshot(self):
        (self.repo / "docs/screenshots/workflow.png").unlink()

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R03")

    def test_r03b_warns_when_readme_omits_a_workflow(self):
        readme = (self.repo / "README.md").read_text(encoding="utf-8")
        self.write("README.md", readme.replace(" WF13", ""))

        completed = self.run_checker()

        self.assertEqual(0, completed.returncode)
        self.assert_status(completed, "WARN", "R03b")

    def test_r04_fails_when_a_workflow_is_missing(self):
        (self.repo / "workflows/WF8-export.json").unlink()

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R04")

    def test_r04_fails_for_invalid_workflow_structure(self):
        self.write("workflows/WF8-export.json", json.dumps({"nodes": {}}))

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R04")
        self.assertIn("nodes is not an array", completed.stdout)
        self.assertIn("connections is missing", completed.stdout)

    def test_r04_pattern_does_not_confuse_wf1_with_wf13(self):
        (self.repo / "workflows/WF1-export.json").unlink()

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R04")
        self.assertIn("workflows/WF1*.json missing", completed.stdout)

    def test_r04b_warns_when_pin_data_is_not_empty(self):
        self.write(
            "workflows/WF8-export.json",
            json.dumps({"nodes": [], "connections": {}, "pinData": {"node": [{}]}}),
        )

        completed = self.run_checker()

        self.assertEqual(0, completed.returncode)
        self.assert_status(completed, "WARN", "R04b")

    def test_r05_fails_without_an_invoice_template(self):
        (self.repo / "templates/invoice.html").unlink()

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R05")

    def test_r06_fails_without_a_knowledge_document(self):
        (self.repo / "docs/rag/policy.md").unlink()

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R06")

    def test_r07_warns_without_an_application_link(self):
        readme = (self.repo / "README.md").read_text(encoding="utf-8")
        self.write("README.md", readme.replace("https://example.com/app", "not-published"))

        completed = self.run_checker()

        self.assertEqual(0, completed.returncode)
        self.assert_status(completed, "WARN", "R07")

    def test_r08_fails_when_secret_scanner_finds_a_value(self):
        fake_token = "sk" + "-" + "A" * 30
        self.write("leaked.txt", fake_token + "\n")

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R08")
        self.assertNotIn(fake_token, completed.stdout)
        self.assertNotIn(fake_token, completed.stderr)

    def test_r08b_ignores_repeated_character_placeholder(self):
        placeholder = "app" + "B" * 14
        self.write("config/public.json", json.dumps({"base": placeholder}))

        completed = self.run_checker()

        self.assertEqual(0, completed.returncode)
        self.assert_status(completed, "PASS", "R08b")

    def test_r08b_warns_for_realistic_identifier_next_to_placeholder(self):
        placeholder = "tbl" + "Z" * 14
        account_identifier = "app" + "".join(
            chr(code) for code in range(ord("A"), ord("A") + 14)
        )
        self.write(
            "config/public.json",
            json.dumps({"table": placeholder, "base": account_identifier}),
        )

        completed = self.run_checker()

        self.assertEqual(0, completed.returncode)
        self.assert_status(completed, "WARN", "R08b")
        self.assertIn("config/public.json", completed.stdout)
        self.assertNotIn(account_identifier, completed.stdout)

    def test_r08c_fails_when_a_private_file_is_tracked(self):
        self.write("docs/lecture-notes.md", "private notes\n")
        self.git_add("docs/lecture-notes.md")

        completed = self.run_checker()

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "FAIL", "R08c")

    def test_strict_turns_a_warning_into_exit_code_one(self):
        readme = (self.repo / "README.md").read_text(encoding="utf-8")
        self.write("README.md", readme.replace("https://example.com/app", "not-published"))

        completed = self.run_checker("--strict")

        self.assertEqual(1, completed.returncode)
        self.assert_status(completed, "WARN", "R07")

    def test_markdown_report_is_hebrew_and_contains_every_requirement(self):
        report = self.repo / "reports" / "submission.md"

        completed = self.run_checker("--md", os.fspath(report))

        self.assertEqual(0, completed.returncode, completed.stderr)
        markdown = report.read_text(encoding="utf-8")
        self.assertIn("# דוח מוכנות להגשה", markdown)
        self.assertRegex(
            markdown,
            r"נוצר: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} · "
            r"סיכום: 10 עבר, 0 אזהרה, 0 נכשל",
        )
        self.assertIn("| מזהה | דרישה | תוצאה | ממצא | מה לעשות |", markdown)
        self.assertIn("README mentions all 11 workflow(s)", markdown)
        for requirement in (
            "R03",
            "R03b",
            "R04",
            "R04b",
            "R05",
            "R06",
            "R07",
            "R08",
            "R08b",
            "R08c",
        ):
            self.assertIn(f"| {requirement} |", markdown)


if __name__ == "__main__":
    unittest.main()
