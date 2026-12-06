"""בונה את קוד ה-SDK של WF7 (העלאת המוצרים ל-Qdrant) מתוך התבנית והקוד שנבדק מקומית.

כך הטקסט של כל מוצר נכתב ונבדק במקום אחד (tests/wf7-products.test.js), ונכנס ל-n8n בדיוק כמו שהוא.
פלט: workflows/src/wf7.sdk.js (מחוץ לגיט), לשימוש ב-validate_workflow / create_workflow_from_code.

המזהים נלקחים מ-config/n8n.local.json, אם יש:
    AT_BASE_ID, AT_TABLE_PRODUCTS, N8N_AIRTABLE_CRED_ID, N8N_QDRANT_CRED_ID, N8N_OPENAI_CRED_ID, QDRANT_URL
בלי הקובץ נשארים ממלאי מקום, ו-WF7 עוצר עם הסבר עד שמדביקים כתובת בצומת "הגדרות".

הרצה מתוך ai-erp:  python scripts/build_wf7.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "workflows" / "src"
TEMPLATE = SRC / "wf7.sdk.template.js"
CODE = SRC / "wf7-products.js"
OUT = SRC / "wf7.sdk.js"
LOCAL_CONFIG = ROOT / "config" / "n8n.local.json"

DEFAULTS = {
    "AT_BASE_ID": "appXXXXXXXXXXXXXX",
    "AT_TABLE_PRODUCTS": "tblXXXXXXXXXXXXXX",
    "N8N_AIRTABLE_CRED_ID": "REPLACE_WITH_AIRTABLE_CREDENTIAL_ID",
    "N8N_QDRANT_CRED_ID": "REPLACE_WITH_QDRANT_CREDENTIAL_ID",
    "N8N_OPENAI_CRED_ID": "REPLACE_WITH_OPENAI_CREDENTIAL_ID",
    "QDRANT_URL": "https://PASTE-YOUR-CLUSTER-URL:6333",
}


def build() -> str:
    config = dict(DEFAULTS)
    if LOCAL_CONFIG.exists():
        local = json.loads(LOCAL_CONFIG.read_text(encoding="utf-8"))
        config.update({k: v for k, v in local.items() if k in DEFAULTS and v})
    text = TEMPLATE.read_text(encoding="utf-8")
    code = CODE.read_text(encoding="utf-8").replace("\r\n", "\n")
    text = text.replace("__PRODUCTS_CODE__", json.dumps(code, ensure_ascii=False))
    for key, value in config.items():
        text = text.replace(f"__{key}__", value)
    leftover = [p for p in ("__PRODUCTS_CODE__", "__N8N_", "__AT_", "__QDRANT_URL__") if p in text]
    if leftover:
        raise SystemExit(f"נשארו ממלאי מקום בתבנית: {leftover}")
    return text


if __name__ == "__main__":
    OUT.write_text(build(), encoding="utf-8", newline="\n")
    print(f"נכתב {OUT.relative_to(ROOT)}")
