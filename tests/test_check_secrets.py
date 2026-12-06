from __future__ import annotations

import contextlib
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_secrets.py"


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


class CheckSecretsTests(unittest.TestCase):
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

    def tearDown(self):
        self._temporary_directory.__exit__(None, None, None)

    def write(self, relative_path: str, content: str) -> Path:
        path = self.repo / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def write_bytes(self, relative_path: str, content: bytes) -> Path:
        path = self.repo / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        return path

    def run_scanner(self) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, SCRIPT, self.repo],
            check=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=git_test_env(),
        )

    @staticmethod
    def fake_secrets() -> dict[str, str]:
        return {
            "airtable": "pat" + "A" * 14 + "." + "a" * 64,
            "openai": "sk" + "-" + "B" * 30,
            "telegram": "123456789" + ":" + "C" * 35,
            "bearer": "D" * 28,
            "private_key": "-----BEGIN " + "PRIVATE KEY-----",
            "jwt": "ey" + "Jheader" + "." + "ey" + "Jpayload" + ".signature",
            "google": "AI" + "za" + "G" * 35,
        }

    def test_detects_required_types_with_line_numbers_and_redaction(self):
        secrets = self.fake_secrets()
        authorization = "Author" + "ization: " + "Bearer " + secrets["bearer"]
        lines = [
            "AIRTABLE_PAT=" + secrets["airtable"],
            "OPENAI_API_KEY=" + secrets["openai"],
            "TELEGRAM_BOT_TOKEN=" + secrets["telegram"],
            authorization,
            secrets["private_key"],
            secrets["jwt"],
            secrets["google"],
        ]
        self.write("config/findings.txt", "\n".join(lines) + "\n")

        result = self.run_scanner()

        self.assertEqual(1, result.returncode, result.stderr)
        expected = (
            (1, "Airtable token", secrets["airtable"][:4]),
            (2, "OpenAI key", secrets["openai"][:4]),
            (3, "Telegram bot token", secrets["telegram"][:4]),
            (4, "Authorization bearer token", secrets["bearer"][:4]),
            (5, "Private key", secrets["private_key"][:4]),
            (6, "JWT", secrets["jwt"][:4]),
            (7, "Google API key", secrets["google"][:4]),
        )
        for line_number, kind, prefix in expected:
            self.assertIn(
                f"config/findings.txt:{line_number}: {kind}: {prefix}...",
                result.stdout,
            )
        for secret in secrets.values():
            self.assertNotIn(secret, result.stdout)
            self.assertNotIn(secret, result.stderr)

    def test_scans_tracked_and_untracked_files(self):
        secrets = self.fake_secrets()
        self.write("tracked.txt", secrets["airtable"] + "\n")
        self.write("untracked.txt", secrets["openai"] + "\n")
        subprocess.run(
            ["git", "-C", self.repo, "add", "tracked.txt"],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=git_test_env(),
        )

        result = self.run_scanner()

        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn("tracked.txt:1: Airtable token: patA...", result.stdout)
        self.assertIn("untracked.txt:1: OpenAI key: sk-B...", result.stdout)

    def test_skips_git_ignored_files(self):
        secret = self.fake_secrets()["telegram"]
        self.write(".gitignore", "ignored.txt\n")
        self.write("ignored.txt", secret + "\n")

        result = self.run_scanner()

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("", result.stdout)
        self.assertNotIn(secret, result.stderr)

    def test_clean_repository_returns_zero(self):
        self.write(
            "README.md",
            "No credentials: pattern.regex and path.parent are ordinary code.\n",
        )

        result = self.run_scanner()

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("", result.stdout)
        self.assertEqual("", result.stderr)

    def test_airtable_pattern_ignores_long_code_name_starting_with_pat(self):
        self.write(
            "helpers.py",
            "patternMatchingHelpers = path.parent / 'ordinary-code'\n",
        )

        result = self.run_scanner()

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("", result.stdout)

    def test_skips_binary_file_with_nul_in_first_8kb(self):
        secret = self.fake_secrets()["google"].encode("ascii")
        self.write_bytes("document.pdf", b"PDF" + b"\0" + secret + b"\n")

        result = self.run_scanner()

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("", result.stdout)
        self.assertNotIn(secret.decode("ascii"), result.stderr)

    def test_non_repository_returns_two_without_echoing_file_contents(self):
        marker = "not" + "-a-secret-value"
        with temp_dir() as non_repo:
            (non_repo / "plain.txt").write_text(marker + "\n", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, SCRIPT, non_repo],
                check=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=git_test_env(),
            )

        self.assertEqual(2, result.returncode)
        self.assertNotIn(marker, result.stdout)
        self.assertNotIn(marker, result.stderr)


if __name__ == "__main__":
    unittest.main()
