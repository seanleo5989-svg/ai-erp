"""בונה את קוד ה-SDK של WF9 (בוט המנהל בטלגרם) מתוך התבנית והקוד שנבדק מקומית.

כך הנעילה, הניתוב והחישובים נכתבים ונבדקים במקום אחד (tests/wf9-guard.test.js, tests/wf9-report.test.js),
ונכנסים ל-n8n בדיוק כמו שהם.
פלט: workflows/src/wf9.sdk.js (מחוץ לגיט), לשימוש ב-validate_workflow / create_workflow_from_code.

המזהים נלקחים מ-config/n8n.local.json, אם יש: הבסיס והטבלאות ב-Airtable ומזהי ה-credentials.
בלי הקובץ נשארים ממלאי מקום (REPLACE_WITH_…), ובוחרים אותם ב-n8n אחרי היצירה.
ownerChatId לא נכנס לכאן: מדביקים אותו ידנית בצומת "הגדרות" (docs/manager-bot.md).

הרצה מתוך ai-erp:  python scripts/build_wf9.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "workflows" / "src"
TEMPLATE = SRC / "wf9.sdk.template.js"
CODE = {
    "__GUARD_CODE__": SRC / "wf9-guard.js",
    "__INTENT_CODE__": SRC / "wf9-intent.js",
    "__REPORT_CODE__": SRC / "wf9-report.js",
}
OUT = SRC / "wf9.sdk.js"
LOCAL_CONFIG = ROOT / "config" / "n8n.local.json"

DEFAULTS = {
    "AT_BASE_ID": "REPLACE_WITH_AIRTABLE_BASE_ID",
    "AT_TABLE_INVOICES": "REPLACE_WITH_INVOICES_TABLE_ID",
    "AT_TABLE_CUSTOMERS": "REPLACE_WITH_CUSTOMERS_TABLE_ID",
    "AT_TABLE_ORDERS": "REPLACE_WITH_ORDERS_TABLE_ID",
    "AT_TABLE_LEADS": "REPLACE_WITH_LEADS_TABLE_ID",
    "AT_TABLE_TASKS": "REPLACE_WITH_TASKS_TABLE_ID",
    "AT_TABLE_ERRORLOG": "REPLACE_WITH_ERRORLOG_TABLE_ID",
    "N8N_AIRTABLE_CRED_ID": "REPLACE_WITH_AIRTABLE_CREDENTIAL_ID",
    "N8N_OPENAI_CRED_ID": "REPLACE_WITH_OPENAI_CREDENTIAL_ID",
    "N8N_TELEGRAM_MANAGER_CRED_ID": "REPLACE_WITH_TELEGRAM_MANAGER_CREDENTIAL_ID",
}
PLACEHOLDER = re.compile(r"__[A-Z][A-Z0-9_]*__")


def build() -> str:
    config = dict(DEFAULTS)
    if LOCAL_CONFIG.exists():
        local = json.loads(LOCAL_CONFIG.read_text(encoding="utf-8"))
        config.update({k: v for k, v in local.items() if k in DEFAULTS and v})
    text = TEMPLATE.read_text(encoding="utf-8")
    for key, value in config.items():
        text = text.replace(f"__{key}__", value)
    # הבדיקה לפני הכנסת הקוד, כדי שתווים בקוד עצמו לא ייחשבו ממלאי מקום
    leftover = sorted(set(PLACEHOLDER.findall(text)) - set(CODE))
    if leftover:
        raise SystemExit(f"נשארו ממלאי מקום בתבנית: {leftover}")
    for placeholder, path in CODE.items():
        if placeholder not in text:
            raise SystemExit(f"חסר {placeholder} בתבנית")
        code = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        text = text.replace(placeholder, json.dumps(code, ensure_ascii=False))
    return text


if __name__ == "__main__":
    OUT.write_text(build(), encoding="utf-8", newline="\n")
    print(f"נכתב {OUT.relative_to(ROOT)}")
