"""בדיקות לניקוי ייצואי ה-workflows (scripts/export_workflows.py): Chat ID, משפטי מצב ישנים, ותווי \\u. בלי רשת."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import export_workflows as m  # noqa: E402

FAKE_CHAT = "1112223334"  # מספר בדוי


def settings_node(value):
    return {
        "name": "הגדרות",
        "type": "n8n-nodes-base.set",
        "parameters": {"assignments": {"assignments": [
            {"id": "a", "name": "ownerChatId", "value": value, "type": "string"},
            {"id": "b", "name": "model", "value": "gpt-4.1-mini", "type": "string"},
        ]}},
    }


class ChatIdTest(unittest.TestCase):
    def test_literal_chat_id_is_emptied(self):
        out = m.scrub(settings_node(FAKE_CHAT), {})
        values = {a["name"]: a["value"] for a in out["parameters"]["assignments"]["assignments"]}
        self.assertEqual(values["ownerChatId"], "")
        self.assertEqual(values["model"], "gpt-4.1-mini")

    def test_telegram_chat_field_literal_is_emptied_expression_kept(self):
        node = {"parameters": {"chatId": FAKE_CHAT}}
        self.assertEqual(m.scrub(node, {})["parameters"]["chatId"], "")
        expr = {"parameters": {"chatId": "={{ $json.chatId }}"}}
        self.assertEqual(m.scrub(expr, {}), expr)

    def test_check_flags_a_chat_id_left_in_a_file(self):
        wf = {"name": "AI-ERP · WF9 test", "nodes": [settings_node(FAKE_CHAT)], "connections": {}}
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "WF9x.json"
            path.write_text(json.dumps(wf, ensure_ascii=False), encoding="utf-8")
            self.assertTrue(any("Chat ID" in p for p in m.problems_in(path)))
            wf["nodes"] = [settings_node("")]
            path.write_text(json.dumps(wf, ensure_ascii=False), encoding="utf-8")
            self.assertEqual(m.problems_in(path), [])


class StaleStatusTest(unittest.TestCase):
    def wf(self):
        return {
            "description": "בוט שירות בטלגרם. לא מפורסם.",
            "nodes": [{"type": "n8n-nodes-base.stickyNote", "parameters": {
                "content": "## WF\nשורה\n**מצב:** לא מפורסם. נבדק בנתונים מוצמדים.\nטריגר *כבוי עד הפרסום.* ואז\nאחרי פרסום WF1, כשל כזה יירשם",
            }}],
        }

    def test_active_workflow_loses_stale_lines(self):
        out = m.drop_stale_status(self.wf(), active=True)
        self.assertEqual(out["description"], "בוט שירות בטלגרם.")
        content = out["nodes"][0]["parameters"]["content"]
        self.assertNotIn("**מצב:**", content)
        self.assertNotIn("כבוי עד הפרסום", content)
        self.assertIn("כשל כזה יירשם", content)
        self.assertNotIn("אחרי פרסום", content)

    def test_inactive_workflow_keeps_description_but_drops_status_line(self):
        out = m.drop_stale_status(self.wf(), active=False)
        self.assertEqual(out["description"], "בוט שירות בטלגרם. לא מפורסם.")
        self.assertNotIn("**מצב:**", out["nodes"][0]["parameters"]["content"])


class JsCharsTest(unittest.TestCase):
    def test_escape_and_literal_are_the_same_code(self):
        self.assertEqual(m.js_chars("card: '\\u26A0\\uFE0F x'"), "card: '⚠️ x'")
        self.assertEqual(m.js_chars("/[\\u200B-\\u200F]/u"), "/[​-‏]/u")

    def test_escaped_backslash_is_not_decoded(self):
        self.assertEqual(m.js_chars("'\\\\u0041'"), "'\\\\u0041'")


if __name__ == "__main__":
    unittest.main()
