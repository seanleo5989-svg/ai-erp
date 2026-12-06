"""בדיקות לסורק הדליפות של העותק הציבורי (scripts/make_public_copy.py). בלי רשת ובלי git."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import make_public_copy as m  # noqa: E402


class LeakScanTest(unittest.TestCase):
    def assertLeak(self, text):
        self.assertTrue(m.scan_text(text), "צריך היה להיתפס: " + text)

    def assertClean(self, text):
        self.assertEqual(m.scan_text(text), [], "לא צריך היה להיתפס: " + text)

    def test_real_values_are_caught(self):
        self.assertLeak(r"C:\Users\someone\AppData\Local\Temp\x.js")
        self.assertLeak("mail me at someone.private@gmail.com")
        self.assertLeak("https://myshop123.app.n8n.cloud/webhook/ai-erp-public")
        self.assertLeak("https://0a1b2c3d-1111-2222.eu-central-1-0.aws.cloud.qdrant.io:6333")
        self.assertLeak("base appQw3rTy7uI9oP1a")
        self.assertLeak("table tblZx8cV6bN4mL2kJ")
        # נבנים בזמן ריצה, כדי שסריקת הסודות של הריפו לא תתפוס את קובץ הבדיקה
        self.assertLeak("123456789:" + "Ab1" * 11 + "Ab")
        self.assertLeak("key " + "sk" + "-proj-" + "a1" * 12)
        self.assertLeak("user folder " + Path.home().name + " here")

    def test_placeholders_are_allowed(self):
        self.assertClean("https://YOUR-N8N-INSTANCE.app.n8n.cloud/webhook/ai-erp-public")
        self.assertClean("xxx.app.n8n.cloud")
        self.assertClean("https://YOUR-CLUSTER.cloud.qdrant.io:6333")
        self.assertClean("https://example-cluster.eu-central-1-0.aws.cloud.qdrant.io:6333")
        self.assertClean("appXXXXXXXXXXXXXX tblXXXXXXXXXXXXXX appAAAAAAAAAAAAAA")
        self.assertClean("options.appendAttribution = false")
        self.assertClean("shop@example.com")

    def test_internal_files_are_excluded(self):
        for path in ["docs/handoff/C1.md", "docs/tasks/C5.md", "docs/TASKS.md", "scripts/team.py", "team.cmd",
                     "config/n8n.local.json", ".env", ".env.local", "docs/lecture-notes.md"]:
            self.assertTrue(m.excluded(path), path)
        for path in [".env.example", "README.md", "docs/rag/01-shipping.md", "workflows/WF1.json", "config/n8n.example.json"]:
            self.assertFalse(m.excluded(path), path)


if __name__ == "__main__":
    unittest.main()
