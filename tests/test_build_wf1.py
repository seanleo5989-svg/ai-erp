"""בדיקות לבניית קוד ה-SDK של WF1 מהתבנית ומהגדרות מקומיות."""
import contextlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "scripts" / "build_wf1.py"
TEMPLATE = ROOT / "workflows" / "src" / "wf1.sdk.template.js"
EXAMPLE = ROOT / "config" / "n8n.example.json"


@contextlib.contextmanager
def temp_dir():
    """תיקייה רגילה מתחת לתיקייה הזמנית, בהתאם לכללי ה-sandbox."""
    path = Path(tempfile.gettempdir()) / ("aierp-test-" + uuid.uuid4().hex)
    path.mkdir()
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)


def fake_config() -> dict[str, str]:
    return {
        "AT_BASE_ID": "appAAAAAAAAAAAAAA",
        "AT_TABLE_INVOICES": "tblBBBBBBBBBBBBBB",
        "AT_TABLE_CUSTOMERS": "tblCCCCCCCCCCCCCC",
        "AT_TABLE_ORDERS": "tblDDDDDDDDDDDDDD",
        "AT_TABLE_PRODUCTS": "tblEEEEEEEEEEEEEE",
        "N8N_AIRTABLE_CRED_ID": "credential-for-test",
    }


def run_build(*args: Path | str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(BUILD), *(str(arg) for arg in args)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )


class BuildWf1Tests(unittest.TestCase):
    def test_template_contains_only_placeholders_for_n8n_ids(self):
        code = TEMPLATE.read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"app[A-Za-z0-9]{14}", code))
        self.assertIsNone(re.search(r"tbl[A-Za-z0-9]{14}", code))
        self.assertIn("id: '__N8N_AIRTABLE_CRED_ID__'", code)
        self.assertIn("baseId: atBase", code)
        self.assertIn("tableId: tInvoices", code)

    def test_build_replaces_every_config_value_and_placeholder(self):
        with temp_dir() as directory:
            config_path = directory / "n8n.json"
            out_path = directory / "wf1.js"
            config = fake_config()
            config_path.write_text(json.dumps(config), encoding="utf-8")

            result = run_build("--config", config_path, "--out", out_path, "--check")

            self.assertEqual(result.returncode, 0, result.stderr)
            output = out_path.read_text(encoding="utf-8")
            for value in config.values():
                self.assertIn(value, output)
            self.assertIsNone(re.search(r"__[A-Z][A-Z0-9_]*__", output))

    def test_example_config_fails_check(self):
        with temp_dir() as directory:
            out_path = directory / "wf1.js"
            result = run_build("--config", EXAMPLE, "--out", out_path, "--check")

            self.assertEqual(result.returncode, 1)
            self.assertTrue(out_path.exists())
            self.assertIn("ערכי דוגמה", result.stderr)

    def test_invalid_base_id_has_clear_error_and_creates_no_output(self):
        with temp_dir() as directory:
            config_path = directory / "bad.json"
            out_path = directory / "wf1.js"
            config = fake_config()
            config["AT_BASE_ID"] = "app-short"
            config_path.write_text(json.dumps(config), encoding="utf-8")

            result = run_build("--config", config_path, "--out", out_path)

            self.assertNotEqual(result.returncode, 0)
            self.assertIn("AT_BASE_ID", result.stderr)
            self.assertIn("14", result.stderr)
            self.assertFalse(out_path.exists())

    def test_invalid_table_id_has_clear_error_and_creates_no_output(self):
        with temp_dir() as directory:
            config_path = directory / "bad.json"
            out_path = directory / "wf1.js"
            config = fake_config()
            config["AT_TABLE_ORDERS"] = "table-orders"
            config_path.write_text(json.dumps(config), encoding="utf-8")

            result = run_build("--config", config_path, "--out", out_path)

            self.assertNotEqual(result.returncode, 0)
            self.assertIn("AT_TABLE_ORDERS", result.stderr)
            self.assertFalse(out_path.exists())


if __name__ == "__main__":
    unittest.main()
