"""בונה את קוד ה-SDK של WF13 (ה-API של האפליקציה) מתוך התבנית והקוד שנבדק מקומית.

כך הקוד של כל צומת Code נכתב ונבדק במקום אחד (workflows/src/wf13-*.js, tests/wf13-*.test.js),
ונכנס ל-n8n בדיוק כמו שהוא. פלט: workflows/src/wf13.sdk.js (מחוץ לגיט), ל-validate_workflow / create_workflow_from_code.

המזהים נלקחים מ-config/n8n.local.json (מחוץ לגיט):
    AT_BASE_ID, AT_TABLE_{ORDERS,CUSTOMERS,PRODUCTS,INVOICES,LEADS,TASKS,ERRORLOG}, N8N_AIRTABLE_CRED_ID, WF3_WORKFLOW_ID, SERVICE_BRAIN_WORKFLOW_ID (WF5b)
בלי הקובץ נשארים ערכי דוגמה (appXXXXXXXXXXXXXX וכו'), כמו בייצוא ל-workflows/*.json.

הרצה מתוך ai-erp:  python scripts/build_wf13.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "workflows" / "src"
TEMPLATE = SRC / "wf13.sdk.template.js"
OUT = SRC / "wf13.sdk.js"
LOCAL_CONFIG = ROOT / "config" / "n8n.local.json"

# ממלא מקום בתבנית ← קובץ הקוד שנבדק
CODE = {
    "PUBLIC_CHECK": "wf13-public-check.js",
    "LEAD_REPLY": "wf13-lead-reply.js",
    "ORDER": "wf13-order.js",
    "PAYMENT": "wf13-payment.js",
    "PAYMENT_VERIFY": "wf13-payment-verify.js",
    "TRACK": "wf13-track.js",
    "CHAT_REPLY": "wf13-chat-reply.js",
    "STAFF_CHECK": "wf13-staff-check.js",
    "DASHBOARD": "wf13-dashboard.js",
    "LIST": "wf13-list.js",
    "ORDER_STATUS": "wf13-order-status.js",
    "WRITE_ERROR": "wf13-write-error.js",
}

DEFAULTS = {
    "AT_BASE_ID": "appXXXXXXXXXXXXXX",
    "AT_TABLE_ORDERS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_CUSTOMERS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_PRODUCTS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_INVOICES": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_LEADS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_TASKS": "tblXXXXXXXXXXXXXX",
    "AT_TABLE_ERRORLOG": "tblXXXXXXXXXXXXXX",
    "N8N_AIRTABLE_CRED_ID": "CREDENTIAL_ID",
    "WF3_WORKFLOW_ID": "WF3_WORKFLOW_ID",
    "SERVICE_BRAIN_WORKFLOW_ID": "SERVICE_BRAIN_WORKFLOW_ID",
}

S, N = "string", "number"
# עמודות לצמתי Airtable במיפוי defineBelow. update מקבל גם שורת id
SCHEMAS = {
    "CUSTOMER": (False, [("CustomerId", S), ("Name", S), ("Email", S), ("Phone", S), ("Company", S), ("Type", S), ("City", S), ("Notes", S)]),
    "ORDER": (False, [("OrderId", S), ("StoreOrderId", S), ("CustomerId", S), ("ProductId", S), ("Quantity", N), ("UnitPrice", N),
                      ("Total", N), ("Lines", S), ("Status", S), ("OrderDate", S)]),
    "ORDER_NOTES": (True, [("Notes", S)]),
    "ORDER_STATUS": (True, [("Status", S)]),
    "INVOICE": (False, [("DocType", S), ("CustomerId", S), ("OrderId", S), ("Description", S), ("Total", N), ("PaymentStatus", S), ("Status", S)]),
    "ERRORLOG": (False, [("Summary", S), ("Workflow", S), ("Node", S), ("Message", S), ("RecordRef", S), ("Severity", S), ("Status", S)]),
    "TASK": (False, [("Title", S), ("Status", S), ("DueDate", S), ("Priority", S), ("Type", S), ("Channel", S), ("RelatedId", S), ("Notes", S)]),
    "TASK_STATUS": (True, [("Status", S)]),
}
# קלטים של תתי-workflow (Execute Workflow Trigger): WF3 ומוח סוכן השירות
INPUTS = {
    "LEAD_INPUTS": ["Name", "Email", "Phone", "Company", "Interest", "Source"],
    "BRAIN_INPUTS": ["channel", "sessionId", "text"],
}
PLACEHOLDER_RE = re.compile(r"__[A-Z][A-Z0-9_]*__")


def schema(with_id: bool, fields: list[tuple[str, str]]) -> str:
    rows = []
    if with_id:
        rows.append("{ id: 'id', displayName: 'id', required: false, defaultMatch: true, display: true, type: 'string', readOnly: true, removed: false }")
    for name, ftype in fields:
        rows.append(f"{{ id: '{name}', displayName: '{name}', required: false, defaultMatch: false, display: true, type: '{ftype}', canBeUsedToMatch: true }}")
    return "[" + ", ".join(rows) + "]"


def inputs(names: list[str]) -> str:
    rows = [f"{{ id: '{n}', displayName: '{n}', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }}" for n in names]
    return "[" + ", ".join(rows) + "]"


def load_config() -> dict[str, str]:
    config = dict(DEFAULTS)
    if LOCAL_CONFIG.exists():
        local = json.loads(LOCAL_CONFIG.read_text(encoding="utf-8"))
        config.update({k: str(v) for k, v in local.items() if k in DEFAULTS and v})
    return config


def build(config: dict[str, str] | None = None) -> str:
    config = config or load_config()
    text = TEMPLATE.read_text(encoding="utf-8")
    for key, file in CODE.items():
        code = (SRC / file).read_text(encoding="utf-8").replace("\r\n", "\n")
        text = text.replace(f"__CODE_{key}__", json.dumps(code, ensure_ascii=False))
    for key, (with_id, fields) in SCHEMAS.items():
        text = text.replace(f"__SCHEMA_{key}__", schema(with_id, fields))
    for key, names in INPUTS.items():
        text = text.replace(f"__SCHEMA_{key}__", inputs(names))
    for key, value in config.items():
        text = text.replace(f"__{key}__", value)
    # ממלא מקום שנשאר מחוץ לקוד (בתוך הקוד עצמו מותר: למשל __proto__ לא קיים כאן, אבל לא בודקים בתוך מחרוזות JSON)
    outside = re.sub(r'jsCode: "(?:[^"\\]|\\.)*"', "jsCode: ''", text)
    leftover = sorted(set(PLACEHOLDER_RE.findall(outside)))
    if leftover:
        raise SystemExit(f"נשארו ממלאי מקום בתבנית: {leftover}")
    return text


if __name__ == "__main__":
    OUT.write_text(build(), encoding="utf-8", newline="\n")
    print(f"נכתב {OUT.relative_to(ROOT)}")
