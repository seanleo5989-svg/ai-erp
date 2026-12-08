#!/usr/bin/env python3
"""AI-ERP · ניקוי ובדיקה של workflows שיוצאו מ-n8n, לפני שמירה בריפו.

הרצה מתוך תיקיית ai-erp:
    python scripts/export_workflows.py clean RAW_DIR            מנקה כל קובץ JSON ב-RAW_DIR וכותב ל-workflows/<קוד>.json
    python scripts/export_workflows.py clean RAW_DIR WF3 ...    כותב רק את הקודים שצוינו (השאר משמשים רק למיפוי מזהים)
    python scripts/export_workflows.py check                    בודק את כל workflows/WF*.json (קוד 0 = תקין)
    python scripts/export_workflows.py groups                   ממיר nodeNames ← nodeIds בקבצים הקיימים (ייבוא בלי קנבס ריק), ואז בודק

RAW_DIR הוא תיקייה מחוץ לריפו עם הייצוא הגולמי: קובץ Download מ-n8n, או תשובת get_workflow_details.
הייצוא הגולמי מכיל מזהים של החשבון, ולכן לא שומרים אותו בריפו.
כדאי לשים ב-RAW_DIR גם workflows שמפנים אליהם (למשל WF-ERR), כדי שהמזהה שלהם יוחלף בשם קריא.

הבדיקה גם מוודאת שהקוד בצמתי Code זהה לקובץ שנבדק מקומית ב-workflows/src (ראו SRC_CODE).

מה הניקוי עושה:
    - מזהי Airtable (app…, tbl…) ← appXXXXXXXXXXXXXX / tblXXXXXXXXXXXXXX. שם הטבלה נשאר ב-cachedResultName
    - מזהי workflows של הפרויקט ← <קוד>_WORKFLOW_ID (למשל WF8_WORKFLOW_ID). מזהה אחר ← REPLACE_WITH_WORKFLOW_ID
    - כתובת ה-instance (xxx.app.n8n.cloud) ← YOUR-N8N-INSTANCE.app.n8n.cloud
    - כתובת אשכול Qdrant (xxx.cloud.qdrant.io) ← YOUR-CLUSTER.cloud.qdrant.io:6333. WF6 עוצר עם הסבר עד שמדביקים כתובת
    - פרטי התחברות: נשאר רק השם, בלי id
    - testRecipient (כתובת הבדיקה של סוכן המכירות) ← ריק
    - שורות "**מצב:** …" בפתקים, ו"לא מפורסם" / "כבוי עד הפרסום" ב-workflow שכבר מפורסם: נמחקים (מצב רגעי, לא נכון בקובץ)
    - Chat ID של בעל העסק בטלגרם (ownerChatId / chatId שהוא מספר ממש) ← ריק. ביטויים כמו {{ $json.chatId }} נשארים
    - שדות של החשבון (id, versionId, scopes, תאריכים, תיקייה, גרסה פעילה) לא נכתבים

אחרי ייבוא ל-n8n אחר: בוחרים מחדש base וטבלאות ב-Airtable, פרטי התחברות, ואת WF8/WF-ERR ברשימה. ההסבר: workflows/README.md
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "workflows"

AIRTABLE_BASE = re.compile(r"\bapp[A-Za-z0-9]{14}\b")
AIRTABLE_TABLE = re.compile(r"\btbl[A-Za-z0-9]{14}\b")
INSTANCE = re.compile(r"https://[a-z0-9-]+\.app\.n8n\.cloud")
# כתובת האשכול ב-Qdrant Cloud (צומת "הגדרות" ב-WF6) מזהה את החשבון: לא נשמרת בריפו
QDRANT = re.compile(r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)*\.cloud\.qdrant\.io(?::\d+)?", re.IGNORECASE)
QDRANT_PLACEHOLDER = "https://YOUR-CLUSTER.cloud.qdrant.io:6333"
QDRANT_EXAMPLES = {QDRANT_PLACEHOLDER, "https://xxxx.cloud.qdrant.io:6333"}  # דוגמאות בהערות ובהודעות, לא כתובת אמיתית
CODE = re.compile(r"\b(WF-ERR|WF\d+[a-z]?)\b")
# כתובת הבדיקה של סוכן המכירות (D-17) היא כתובת אישית: לא נשמרת בריפו
TEST_RECIPIENT = re.compile(r'("testRecipient"\s*:\s*")([^"]*)(")')
# ה-Chat ID של בעל העסק בטלגרם (WF9 "הגדרות", WF-ERR) הוא מזהה אישי: לא נשמר בריפו.
# ערך ריק = הבוט במצב הגדרה ועונה רק עם ה-Chat ID, כמו בהתקנה חדשה (docs/manager-bot.md)
CHAT_FIELDS = {"ownerChatId", "chatId", "adminChatId"}
CHAT_LITERAL = re.compile(r"^\s*-?\d{5,15}\s*$")
# משפטי מצב שנכתבו לפני הפרסום ונשארו בפתקים/בתיאור. בקובץ המיוצא הם לא נכונים (ובייבוא ה-workflow ממילא כבוי)
STATUS_LINE = re.compile(r"^\*\*מצב:\*\*.*(?:\n|$)", re.MULTILINE)
STALE_WHEN_ACTIVE = [
    (re.compile(r"\s*לא מפורסם\.\s*$"), ""),  # סוף התיאור, רק כשה-workflow מפורסם בפועל
    (re.compile(r" \*כבוי עד הפרסום\.\*"), ""),
    (re.compile(r"אחרי פרסום (WF[0-9a-z]+), "), ""),
]


def drop_stale_status(wf: dict, active: bool) -> dict:
    def fix(text: str) -> str:
        text = STATUS_LINE.sub("", text)
        if active:
            for rx, repl in STALE_WHEN_ACTIVE:
                text = rx.sub(repl, text)
        return text

    if isinstance(wf.get("description"), str):
        wf["description"] = fix(wf["description"])
    for n in wf.get("nodes", []):
        p = n.get("parameters") or {}
        if n.get("type") == "n8n-nodes-base.stickyNote" and isinstance(p.get("content"), str):
            p["content"] = fix(p["content"])
    return wf
PLACEHOLDERS = {"appXXXXXXXXXXXXXX", "tblXXXXXXXXXXXXXX"}
# מילים של n8n שנראות כמו מזהה Airtable (app + 14 תווים), ואינן מזהה
NOT_IDS = {"appendAttribution"}
ALLOWED = PLACEHOLDERS | NOT_IDS
KEEP = ["name", "description", "nodes", "connections", "settings", "nodeGroups"]
# צמתי Code ← הקובץ שנבדק מקומית. הקוד בייצוא חייב להיות זהה לקובץ
SRC_CODE = {
    "WF1": [("בדיקת כללים", "src/wf1-rules.js")],
    "WF3": [("בדיקת הליד", "src/wf3-rules.js")],
    "WF4a": [("הכנת הפנייה", "src/wf4a-prepare.js"), ("בניית המייל", "src/wf4a-compose.js")],
    "WF4b": [("איתור תשובות", "src/wf4b-replies.js"), ("החלטה על התשובה", "src/wf4b-decide.js")],
    "WF5": [("בדיקת ההודעה", "src/wf5-telegram.js")],
    "WF5b": [("שומר סף", "src/wf5-guard.js"), ("בדיקת ההזמנה", "src/wf5-order.js"), ("בחירת קטעים", "src/wf5-context.js"), ("בדיקת התשובה", "src/wf5-answer.js"), ("תשובה סופית", "src/wf5-finish.js")],
    "WF6": [("חלוקה לקטעים", "src/wf6-chunks.js")],
    "WF7": [("בניית טקסט למוצרים", "src/wf7-products.js")],
    "WF10": [("הכנת ההודעה למנהל", "src/wf10-prepare.js"), ("בדיקת התשובה", "src/wf10-answer.js")],
    "WF9": [("שומר ונתב", "src/wf9-guard.js"), ("פענוח הכוונה", "src/wf9-intent.js"), ("חישוב הדוח", "src/wf9-report.js")],
    "WF13": [
        ("בדיקת הבקשה", "src/wf13-public-check.js"),
        ("תשובת ליד", "src/wf13-lead-reply.js"),
        ("חישוב ההזמנה", "src/wf13-order.js"),
        ("בדיקת התשלום", "src/wf13-payment.js"),
        ("אימות הסימון", "src/wf13-payment-verify.js"),
        ("תשובת מעקב", "src/wf13-track.js"),
        ("תשובת הצ'אט", "src/wf13-chat-reply.js"),
        ("בדיקת בקשת צוות", "src/wf13-staff-check.js"),
        ("חישוב לוח הבקרה", "src/wf13-dashboard.js"),
        ("סינון השדות", "src/wf13-list.js"),
        ("בדיקת מעבר סטטוס", "src/wf13-order-status.js"),
        ("כשל בשמירה (אתר)", "src/wf13-write-error.js"),
        ("כשל בשמירה (צוות)", "src/wf13-write-error.js"),
    ],
}


def fix_groups(wf: dict) -> dict:
    """קבוצות צמתים (nodeGroups) בפורמט ש-n8n מייבא.

    get_workflow_details (MCP) מחזיר בכל קבוצה nodeNames, אבל הממשק של n8n קורא nodeIds.
    בלי ההמרה הקנבס נפתח ריק אחרי ייבוא (שגיאה t.nodeIds is not iterable, נמצא ב-03.12.2026).
    """
    groups = wf.get("nodeGroups")
    if not groups:
        wf.pop("nodeGroups", None)
        return wf
    ids = {n.get("name"): n.get("id") for n in wf.get("nodes", [])}
    fixed = []
    for g in groups:
        g = dict(g)
        names = g.pop("nodeNames", None)
        if "nodeIds" not in g:
            g["nodeIds"] = [ids[name] for name in names or [] if ids.get(name)]
        fixed.append(g)
    wf["nodeGroups"] = fixed
    return wf


def load_raw(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    return data.get("workflow", data)  # get_workflow_details עוטף ב-workflow, Download לא


def code_of(wf: dict) -> str:
    m = CODE.search(wf.get("name", ""))
    if not m:
        raise SystemExit(f"❌ אין קוד WF בשם: {wf.get('name')!r}")
    return m.group(1)


def private_chat_ids(value, where: str = "") -> list[str]:
    """מקומות עם Chat ID אמיתי (מספר ממש, לא ביטוי): שדה chatId, או השמה בשם ownerChatId בצומת Set."""
    found = []
    if isinstance(value, dict):
        if value.get("name") in CHAT_FIELDS and CHAT_LITERAL.match(str(value.get("value", ""))):
            found.append(where or str(value["name"]))
        for k, v in value.items():
            if k in CHAT_FIELDS and isinstance(v, (str, int)) and CHAT_LITERAL.match(str(v)):
                found.append(where or k)
            else:
                found += private_chat_ids(v, where)
    elif isinstance(value, list):
        for v in value:
            found += private_chat_ids(v, where)
    return found


def scrub(value, ids: dict[str, str]):
    if isinstance(value, dict):
        out = {}
        if value.get("name") in CHAT_FIELDS and CHAT_LITERAL.match(str(value.get("value", ""))):
            value = {**value, "value": ""}
        for k, v in value.items():
            if k == "credentials" and isinstance(v, dict):
                out[k] = {t: {"name": c.get("name", "")} for t, c in v.items()}
            elif k in CHAT_FIELDS and isinstance(v, (str, int)) and CHAT_LITERAL.match(str(v)):
                out[k] = ""
            else:
                out[k] = scrub(v, ids)
        return out
    if isinstance(value, list):
        return [scrub(v, ids) for v in value]
    if isinstance(value, str):
        s = AIRTABLE_BASE.sub(lambda m: m.group(0) if m.group(0) in NOT_IDS else "appXXXXXXXXXXXXXX", value)
        s = AIRTABLE_TABLE.sub("tblXXXXXXXXXXXXXX", s)
        s = INSTANCE.sub("https://YOUR-N8N-INSTANCE.app.n8n.cloud", s)
        s = QDRANT.sub(lambda m: m.group(0) if m.group(0) in QDRANT_EXAMPLES else QDRANT_PLACEHOLDER, s)
        s = TEST_RECIPIENT.sub(r"\1\3", s)
        for real, placeholder in ids.items():
            s = s.replace(real, placeholder)
        return s
    return value


def clean(raw_dir: Path, only: list[str] | None = None) -> int:
    raws = [load_raw(p) for p in sorted(raw_dir.glob("*.json"))]
    if not raws:
        raise SystemExit(f"❌ אין קובצי JSON ב-{raw_dir}")
    ids = {wf["id"]: code_of(wf).replace("-", "_") + "_WORKFLOW_ID" for wf in raws if wf.get("id")}
    missing = set(only or []) - {code_of(wf) for wf in raws}
    if missing:
        raise SystemExit(f"❌ אין ב-{raw_dir} ייצוא של: {', '.join(sorted(missing))}")
    for wf in raws:
        if only and code_of(wf) not in only:
            continue
        out = {k: wf[k] for k in KEEP if k in wf}
        out["settings"] = dict(out.get("settings", {}))
        ew = out["settings"].get("errorWorkflow")
        if ew and ew not in ids:
            out["settings"]["errorWorkflow"] = "REPLACE_WITH_WORKFLOW_ID"
        out = drop_stale_status(fix_groups(scrub(out, ids)), bool(wf.get("active")))
        out["pinData"] = {}
        out["active"] = False
        target = OUT / f"{code_of(wf)}.json"
        target.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"   ✅ {target.relative_to(ROOT).as_posix():<24} {len(out['nodes'])} צמתים")
    return check()


JS_ESCAPE = re.compile(r"(?<!\\)\\u([0-9A-Fa-f]{4})")


def js_chars(code: str) -> str:
    """\\u26A0 ו-⚠ הם אותו תו ב-JavaScript. n8n שומר לפעמים את התו עצמו במקום הקוד שבקובץ המקומי."""
    return JS_ESCAPE.sub(lambda m: chr(int(m.group(1), 16)), code)


def problems_in(path: Path) -> list[str]:
    try:
        wf = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"לא נקרא כ-JSON: {e}"]
    found = []
    names = [n.get("name") for n in wf.get("nodes", [])]
    if not names:
        found.append("אין צמתים")
    if len(names) != len(set(names)):
        found.append("שמות צמתים כפולים")
    for src, outs in wf.get("connections", {}).items():
        if src not in names:
            found.append(f"חיבור יוצא מצומת שלא קיים: {src}")
        for branch in outs.get("main", []):
            for link in branch or []:
                if link.get("node") not in names:
                    found.append(f"חיבור לצומת שלא קיים: {link.get('node')}")
    text = path.read_text(encoding="utf-8")
    for rx, what in ((AIRTABLE_BASE, "מזהה base של Airtable"), (AIRTABLE_TABLE, "מזהה טבלה של Airtable")):
        if any(m not in ALLOWED for m in rx.findall(text)):
            found.append(what)
    if INSTANCE.search(text.replace("https://YOUR-N8N-INSTANCE.app.n8n.cloud", "")):
        found.append("כתובת ה-instance")
    if any(m.group(0) not in QDRANT_EXAMPLES for m in QDRANT.finditer(text)):
        found.append("כתובת אשכול Qdrant")
    for n in wf.get("nodes", []):
        for c in (n.get("credentials") or {}).values():
            if "id" in c:
                found.append(f"מזהה פרטי התחברות בצומת {n.get('name')}")
        if private_chat_ids(n.get("parameters") or {}):
            found.append(f"Chat ID של טלגרם בצומת {n.get('name')}")
        settings = (n.get("parameters") or {}).get("jsonOutput")
        if isinstance(settings, str) and any(m.group(2) for m in TEST_RECIPIENT.finditer(settings)):
            found.append(f"כתובת בדיקה (testRecipient) בצומת {n.get('name')}")
    if wf.get("pinData"):
        found.append("pinData לא ריק (נתוני בדיקה)")
    node_ids = {n.get("id") for n in wf.get("nodes", [])}
    for g in wf.get("nodeGroups") or []:
        if not isinstance(g.get("nodeIds"), list):
            found.append(f"קבוצה בלי nodeIds ({g.get('name')}): הקנבס ייפתח ריק אחרי ייבוא. להריץ: groups")
        elif any(i not in node_ids for i in g["nodeIds"]):
            found.append(f"קבוצה {g.get('name')} מפנה לצומת שלא קיים")
    for node_name, src in SRC_CODE.get(path.stem, []):
        code = next((n.get("parameters", {}).get("jsCode") for n in wf.get("nodes", []) if n.get("name") == node_name), None)
        expected = (OUT / src).read_text(encoding="utf-8").replace("\r\n", "\n")
        if code is None:
            found.append(f"אין צומת Code בשם {node_name}")
        elif code.replace("\r\n", "\n") != expected and js_chars(code.replace("\r\n", "\n")) != js_chars(expected):
            found.append(f"הקוד בצומת {node_name} שונה מ-workflows/{src}")
    return found


def check() -> int:
    files = sorted(OUT.glob("WF*.json"))
    if not files:
        print("❌ אין קבצים ב-workflows/WF*.json")
        return 1
    bad = 0
    for f in files:
        issues = problems_in(f)
        bad += bool(issues)
        status = "✅" if not issues else "❌ " + "; ".join(issues)
        print(f"{f.relative_to(ROOT).as_posix():<24} {status}")
    return 1 if bad else 0


def main() -> int:
    if len(sys.argv) >= 3 and sys.argv[1] == "clean":
        return clean(Path(sys.argv[2]), sys.argv[3:] or None)
    if len(sys.argv) == 2 and sys.argv[1] == "check":
        return check()
    if len(sys.argv) == 2 and sys.argv[1] == "groups":
        for f in sorted(OUT.glob("WF*.json")):
            wf = fix_groups(json.loads(f.read_text(encoding="utf-8")))
            f.write_text(json.dumps(wf, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return check()
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
