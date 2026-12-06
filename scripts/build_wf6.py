"""בונה את קוד ה-SDK של WF6 (העלאת המדיניות ל-Qdrant) מתוך התבנית והקוד שנבדק מקומית.

כך חלוקת המסמכים נכתבת ונבדקת במקום אחד (tests/wf6-chunks.test.js), ונכנסת ל-n8n בדיוק כמו שהיא.
פלט: workflows/src/wf6.sdk.js (מחוץ לגיט), לשימוש ב-validate_workflow / create_workflow_from_code.

מזהי ה-credentials וכתובת Qdrant נלקחים מ-config/n8n.local.json, אם יש:
    N8N_QDRANT_CRED_ID, N8N_OPENAI_CRED_ID, QDRANT_URL
בלי הקובץ נשארים ממלאי מקום, ו-WF6 עוצר עם הסבר עד שמדביקים כתובת בצומת "הגדרות".

הרצה מתוך ai-erp:  python scripts/build_wf6.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "workflows" / "src"
TEMPLATE = SRC / "wf6.sdk.template.js"
CODE = SRC / "wf6-chunks.js"
OUT = SRC / "wf6.sdk.js"
LOCAL_CONFIG = ROOT / "config" / "n8n.local.json"

DEFAULTS = {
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
    text = text.replace("__CHUNKS_CODE__", json.dumps(code, ensure_ascii=False))
    for key, value in config.items():
        text = text.replace(f"__{key}__", value)
    leftover = [p for p in ("__CHUNKS_CODE__", "__N8N_", "__QDRANT_URL__") if p in text]
    if leftover:
        raise SystemExit(f"נשארו ממלאי מקום בתבנית: {leftover}")
    return text


if __name__ == "__main__":
    OUT.write_text(build(), encoding="utf-8", newline="\n")
    print(f"נכתב {OUT.relative_to(ROOT)}")
