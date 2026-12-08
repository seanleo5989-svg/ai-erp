"""בדיקות לסורק הדליפות של העותק הציבורי (scripts/make_public_copy.py). בלי רשת. git רק בתיקייה זמנית."""

import shutil
import subprocess
import sys
import tempfile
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

    def test_server_address_allowed_only_in_site_config(self):
        import tempfile
        host = "https://myshop123.app.n8n.cloud/webhook"
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "app/shared/js").mkdir(parents=True)
            (root / "app/shared/js/api-config.js").write_text("baseUrl: '" + host + "'\n", encoding="utf-8")
            (root / "README.md").write_text("server " + host + "\n", encoding="utf-8")
            found = m.scan_dir(root)
        self.assertEqual([f[0] for f in found], ["README.md"])

    def test_missing_marker_is_caught(self):
        # נבנה בזמן ריצה, כדי שהסימון לא יופיע כמו שהוא גם בקובץ הבדיקה שבעותק
        self.assertLeak("- זמן ידני: `" + "[" * 2 + "חסר: כמה דקות]]`")
        self.assertClean("[[D-07]] ו-[חסר] בסוגר אחד")

    def test_internal_files_are_excluded(self):
        for path in ["docs/handoff/C1.md", "docs/tasks/C5.md", "docs/TASKS.md", "scripts/team.py", "team.cmd", "00-פתיחת-החנות-וה-CRM.cmd",
                     "config/n8n.local.json", ".env", ".env.local", "docs/lecture-notes.md"]:
            self.assertTrue(m.excluded(path), path)
        for path in [".env.example", "README.md", "docs/rag/01-shipping.md", "workflows/WF1.json", "config/n8n.example.json"]:
            self.assertFalse(m.excluded(path), path)

    def test_work_docs_stay_private(self):
        for path in ["STATUS.md", "AGENTS.md", "app/DESIGN.md", "docs/bot-tests.md", "docs/qa-report.md", "docs/system-map.md",
                     "docs/front-guide.md", "docs/edge-cases.md", "config/submission.json", "publish/README.md"]:
            self.assertTrue(m.excluded(path), path)
        for path in ["docs/decisions.md", "docs/service-bot.md", "docs/manager-bot.md", "docs/schema.md", "app/store/store.js"]:
            self.assertFalse(m.excluded(path), path)

    def test_required_files_are_public(self):
        for path in m.REQUIRED:
            self.assertFalse(m.excluded(path), path)

    @unittest.skipUnless((m.ROOT / m.OVERLAY_DIR).is_dir(), "רק בריפו המקומי, לא בעותק הציבורי")
    def test_required_files_exist(self):
        for path in m.REQUIRED:
            self.assertTrue((m.ROOT / path).is_file() or (m.ROOT / m.OVERLAY_DIR / path).is_file(), path)


@unittest.skipUnless(shutil.which("git"), "צריך git")
class GuardTest(unittest.TestCase):
    """--force לא מוחק ריפו עם היסטוריה, כמו העותק המקומי של הריפו הציבורי."""

    def git(self, cwd, *args):
        subprocess.run(["git", "-c", "user.email=t@example.com", "-c", "user.name=t", *args], cwd=cwd, check=True, capture_output=True)

    def make_repo(self, d, commits, remote=False):
        self.git(d, "init", "-q")
        for i in range(commits):
            (Path(d) / "f.txt").write_text(str(i), encoding="utf-8")
            self.git(d, "add", "f.txt")
            self.git(d, "commit", "-q", "-m", str(i))
        if remote:
            self.git(d, "remote", "add", "origin", "https://example.com/x.git")

    def test_default_out_is_not_the_public_clone(self):
        self.assertNotEqual(m.DEFAULT_OUT.name, "ai-erp-public")

    def test_repo_with_history_is_kept(self):
        with tempfile.TemporaryDirectory() as d:
            self.make_repo(d, 2)
            with self.assertRaises(SystemExit):
                m.guard_existing_repo(Path(d))

    def test_repo_with_remote_is_kept(self):
        with tempfile.TemporaryDirectory() as d:
            self.make_repo(d, 1, remote=True)
            with self.assertRaises(SystemExit):
                m.guard_existing_repo(Path(d))

    def test_fresh_build_can_be_rebuilt(self):
        with tempfile.TemporaryDirectory() as d:
            m.guard_existing_repo(Path(d))  # בלי .git
            self.make_repo(d, 1)
            m.guard_existing_repo(Path(d))  # קומיט אחד של --init, בלי remote


class TrimTest(unittest.TestCase):
    def run_rules(self, rules, text):
        m.TRIM["_t.md"] = rules
        try:
            return m.apply_trim("_t.md", text)
        finally:
            del m.TRIM["_t.md"]

    def test_intro_replace_and_drop(self):
        text = ("# כותרת\n\nמצב: בבנייה\nהרצה 712\n\n## 1. א\nטוב\nשורה לא כויל\n"
                "## 2. בדיקות\n```\n# לא כותרת\n```\nפנימי\n### 2.1 תת\nגם פנימי\n## 3. ב\nסוף\n")
        out = self.run_rules([
            ("intro", "פתיח נקי.\n"),
            ("drop_line", "שורה לא"),
            ("drop_section", "## 2. בדיקות"),
            ("replace", "## 3. ב", "## 2. ב"),
        ], text)
        self.assertEqual(out, "# כותרת\n\nפתיח נקי.\n\n## 1. א\nטוב\n## 2. ב\nסוף\n")

    def test_keeps_crlf(self):
        self.assertEqual(self.run_rules([("replace", "ישן", "חדש")], "א\r\nישן\r\n"), "א\r\nחדש\r\n")

    def test_rule_that_finds_nothing_stops_the_build(self):
        with self.assertRaises(ValueError):
            self.run_rules([("replace", "לא קיים", "x")], "טקסט")
        with self.assertRaises(ValueError):
            self.run_rules([("drop_section", "## אין")], "# א\n\n## ב\n")

    @unittest.skipUnless((m.ROOT / m.OVERLAY_DIR).is_dir(), "רק בריפו המקומי, לא בעותק הציבורי")
    def test_rules_match_the_current_docs(self):
        for path in m.TRIM:
            text = (m.ROOT / path).read_text(encoding="utf-8")
            m.apply_trim(path, text)  # זורק אם כלל לא מצא את הטקסט שלו


if __name__ == "__main__":
    unittest.main()
