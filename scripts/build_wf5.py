"""בונה את קוד ה-SDK של בוט השירות: WF5b (המוח, sub-workflow) ו-WF5 (הדלת של טלגרם).

הקוד של צומתי ה-Code נכתב ונבדק במקום אחד (workflows/src/wf5-*.js, tests/wf5-*.test.js)
ונכנס ל-n8n בדיוק כמו שהוא. פלט (מחוץ לגיט):
    workflows/src/wf5b.sdk.js   ← validate_workflow / create_workflow_from_code
    workflows/src/wf5.sdk.js

המזהים נלקחים מ-config/n8n.local.json (מחוץ לגיט):
    N8N_AIRTABLE_CRED_ID, N8N_OPENAI_CRED_ID, N8N_QDRANT_CRED_ID, N8N_TELEGRAM_SERVICE_CRED_ID,
    AT_BASE_ID, AT_TABLE_CUSTOMERS, AT_TABLE_ORDERS, AT_TABLE_TASKS, WF5B_WORKFLOW_ID
WF5 צריך את המזהה של המוח. אם הוא עוד לא בקובץ:  python scripts/build_wf5.py --brain-id <id>

הרצה מתוך ai-erp:  python scripts/build_wf5.py
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "workflows" / "src"
LOCAL_CONFIG = ROOT / "config" / "n8n.local.json"

# תבנית ← (קובץ פלט, {ממלא מקום בקוד: קובץ JS})
BUILDS = {
    "wf5b": ("wf5b.sdk.template.js", "wf5b.sdk.js", {
        "__GUARD_CODE__": "wf5-guard.js",
        "__ORDER_CODE__": "wf5-order.js",
        "__CONTEXT_CODE__": "wf5-context.js",
        "__ANSWER_CODE__": "wf5-answer.js",
        "__FINISH_CODE__": "wf5-finish.js",
    }),
    "wf5": ("wf5.sdk.template.js", "wf5.sdk.js", {
        "__TELEGRAM_CODE__": "wf5-telegram.js",
    }),
}

DEFAULTS = {
    "N8N_AIRTABLE_CRED_ID": "REPLACE_WITH_AIRTABLE_CREDENTIAL_ID",
    "N8N_OPENAI_CRED_ID": "REPLACE_WITH_OPENAI_CREDENTIAL_ID",
    "N8N_QDRANT_CRED_ID": "REPLACE_WITH_QDRANT_CREDENTIAL_ID",
    "N8N_TELEGRAM_SERVICE_CRED_ID": "REPLACE_WITH_TELEGRAM_SERVICE_CREDENTIAL_ID",
    "AT_BASE_ID": "appXXXXXXXXXXXXXX",
    "AT_TABLE_CUSTOMERS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_ORDERS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_TASKS": "tblXXXXXXXXXXXXXX",
    "WF5B_WORKFLOW_ID": "WF5B_WORKFLOW_ID",
    "WF10_WORKFLOW_ID": "WF10_WORKFLOW_ID",
}
ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def load_config(brain_id: str | None = None) -> dict[str, str]:
    config = dict(DEFAULTS)
    if LOCAL_CONFIG.exists():
        local = json.loads(LOCAL_CONFIG.read_text(encoding="utf-8"))
        config.update({k: str(v) for k, v in local.items() if k in DEFAULTS and v})
    if brain_id:
        config["WF5B_WORKFLOW_ID"] = brain_id
    bad = [k for k, v in config.items() if not ID_PATTERN.match(v)]
    if bad:
        raise SystemExit(f"מזהה לא תקין ב-config/n8n.local.json: {bad}")
    return config


def build(name: str, config: dict[str, str]) -> str:
    template, _, codes = BUILDS[name]
    text = (SRC / template).read_text(encoding="utf-8").replace("\r\n", "\n")
    for placeholder, file_name in codes.items():
        code = (SRC / file_name).read_text(encoding="utf-8").replace("\r\n", "\n")
        text = text.replace(placeholder, json.dumps(code, ensure_ascii=False))
    for key, value in config.items():
        text = text.replace(f"__{key}__", value)
    leftover = sorted(set(re.findall(r"__[A-Z0-9_]+__", text)))
    if leftover:
        raise SystemExit(f"נשארו ממלאי מקום בתבנית {template}: {leftover}")
    return text


def main() -> None:
    parser = argparse.ArgumentParser(description="בונה את WF5b ו-WF5 מהתבניות")
    parser.add_argument("--brain-id", help="המזהה של WF5b ב-n8n, אם עוד לא ב-config/n8n.local.json")
    parser.add_argument("--only", choices=sorted(BUILDS), help="לבנות רק אחד")
    args = parser.parse_args()
    config = load_config(args.brain_id)
    for name in [args.only] if args.only else BUILDS:
        out = SRC / BUILDS[name][1]
        out.write_text(build(name, config), encoding="utf-8", newline="\n")
        print(f"נכתב {out.relative_to(ROOT)}")
    if config["WF5B_WORKFLOW_ID"] == DEFAULTS["WF5B_WORKFLOW_ID"] and args.only != "wf5b":
        print("שימו לב: ב-WF5 אין עדיין מזהה של המוח (WF5B_WORKFLOW_ID). בונים שוב עם --brain-id.")


if __name__ == "__main__":
    main()
