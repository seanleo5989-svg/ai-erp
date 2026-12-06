"""בונה את קוד ה-SDK של WF1 מתוך התבנית, הכללים והגדרות n8n המקומיות.

כך הכללים נכתבים ונבדקים במקום אחד (tests/wf1-rules.test.js), ונכנסים ל-n8n בדיוק כמו שהם.
פלט: workflows/src/wf1.sdk.js (קוד ל-validate_workflow / create_workflow_from_code).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RULES = ROOT / "workflows" / "src" / "wf1-rules.js"
TEMPLATE = ROOT / "workflows" / "src" / "wf1.sdk.template.js"
OUT = ROOT / "workflows" / "src" / "wf1.sdk.js"
LOCAL_CONFIG = ROOT / "config" / "n8n.local.json"
EXAMPLE_CONFIG = ROOT / "config" / "n8n.example.json"

DRAFT_FIELDS = ["InvoiceId", "InvoiceNumber", "DocType", "CustomerId", "OrderId",
                "Description", "Amount", "Total", "IssueDate", "PaymentStatus"]
CONFIG_PLACEHOLDERS = {
    "AT_BASE_ID": "__AT_BASE_ID__",
    "AT_TABLE_INVOICES": "__AT_TABLE_INVOICES__",
    "AT_TABLE_CUSTOMERS": "__AT_TABLE_CUSTOMERS__",
    "AT_TABLE_ORDERS": "__AT_TABLE_ORDERS__",
    "AT_TABLE_PRODUCTS": "__AT_TABLE_PRODUCTS__",
    "N8N_AIRTABLE_CRED_ID": "__N8N_AIRTABLE_CRED_ID__",
}
TABLE_KEYS = tuple(key for key in CONFIG_PLACEHOLDERS if key.startswith("AT_TABLE_"))
EXAMPLE_VALUES = {"appXXXXXXXXXXXXXX", "tblXXXXXXXXXXXXXX", "CREDENTIAL_ID"}
PLACEHOLDER_RE = re.compile(r"__[A-Z][A-Z0-9_]*__")


class ConfigError(ValueError):
    """שגיאת הגדרה שאפשר להציג למשתמש בלי traceback."""


def schema(fields: list[tuple[str, str]]) -> str:
    rows = ["          { id: 'id', displayName: 'id', required: false, defaultMatch: true, display: true, "
            "type: 'string', readOnly: true, removed: false }"]
    for name, ftype in fields:
        rows.append(f"          {{ id: '{name}', displayName: '{name}', required: false, defaultMatch: false, "
                    f"display: true, type: '{ftype}', canBeUsedToMatch: true }}")
    return ",\n".join(rows)


def normalize_assignments() -> str:
    rows = ["          { id: 'n00', name: 'recordId', value: expr('{{ $json.id }}'), type: 'string' }"]
    for i, f in enumerate(DRAFT_FIELDS, 1):
        rows.append(f"          {{ id: 'n{i:02d}', name: '{f}', "
                    f"value: expr('{{{{ String($json.fields?.{f} ?? $json.{f} ?? \"\") }}}}'), type: 'string' }}")
    return ",\n".join(rows)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="בניית קוד ה-SDK של WF1")
    parser.add_argument("--config", type=Path, help="קובץ הגדרות n8n (ברירת מחדל: מקומי, ואז דוגמה)")
    parser.add_argument("--out", type=Path, default=OUT, help="נתיב קובץ הפלט")
    parser.add_argument("--check", action="store_true", help="כישלון אם הפלט מכיל מצייני מקום או ערכי דוגמה")
    return parser.parse_args(argv)


def choose_config(requested: Path | None) -> tuple[Path, bool]:
    if requested is not None:
        return requested, False
    if LOCAL_CONFIG.exists():
        return LOCAL_CONFIG, False
    return EXAMPLE_CONFIG, True


def load_config(path: Path) -> dict[str, str]:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise ConfigError(f"קובץ ההגדרות לא נמצא: {path}") from exc
    except (OSError, json.JSONDecodeError) as exc:
        raise ConfigError(f"אי אפשר לקרוא את קובץ ההגדרות {path}: {exc}") from exc
    if not isinstance(raw, dict):
        raise ConfigError("קובץ ההגדרות חייב להכיל אובייקט JSON")
    missing = [key for key in CONFIG_PLACEHOLDERS if key not in raw]
    if missing:
        raise ConfigError(f"חסרות הגדרות: {', '.join(missing)}")
    return {key: raw[key] for key in CONFIG_PLACEHOLDERS}


def validate_config(config: dict[str, str]) -> None:
    for key, value in config.items():
        if not isinstance(value, str):
            raise ConfigError(f"הערך {key} חייב להיות מחרוזת")
    if not re.fullmatch(r"app[A-Za-z0-9]{14}", config["AT_BASE_ID"]):
        raise ConfigError("הערך AT_BASE_ID חייב להיות app ואחריו 14 אותיות או ספרות")
    for key in TABLE_KEYS:
        if not re.fullmatch(r"tbl[A-Za-z0-9]{14}", config[key]):
            raise ConfigError(f"הערך {key} חייב להיות tbl ואחריו 14 אותיות או ספרות")
    if not config["N8N_AIRTABLE_CRED_ID"].strip():
        raise ConfigError("הערך N8N_AIRTABLE_CRED_ID לא יכול להיות ריק")


def js_single_quoted(value: str) -> str:
    """בורח ערך שנכנס לתוך מחרוזת JavaScript עם גרש יחיד."""
    return value.replace("\\", "\\\\").replace("'", "\\'").replace("\r", "\\r").replace("\n", "\\n")


def render(config: dict[str, str]) -> str:
    code = TEMPLATE.read_text(encoding="utf-8")
    parts = {
        **{placeholder: js_single_quoted(config[key]) for key, placeholder in CONFIG_PLACEHOLDERS.items()},
        "__NORMALIZE__": normalize_assignments(),
        "__JSCODE__": json.dumps(RULES.read_text(encoding="utf-8"), ensure_ascii=False),
        "__QUEUE_SCHEMA__": schema([("InvoiceId", "string"), ("DocType", "string"), ("Description", "string"),
                                    ("Amount", "number"), ("VatRate", "number"), ("VatAmount", "number"),
                                    ("Total", "number"), ("PaymentStatus", "string"), ("Status", "string"),
                                    ("ErrorReason", "string")]),
        "__ORDER_SCHEMA__": schema([("InvoiceId", "string")]),
        "__REJECT_SCHEMA__": schema([("InvoiceId", "string"), ("Status", "string"), ("ErrorReason", "string")]),
    }
    for key, value in parts.items():
        if key not in code:
            raise ConfigError(f"חסר {key} בתבנית")
        code = code.replace(key, value)
    return code


def unsafe_output(code: str) -> list[str]:
    problems = sorted(set(PLACEHOLDER_RE.findall(code)))
    if any(value in code for value in EXAMPLE_VALUES):
        problems.append("ערכי דוגמה")
    return problems


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
    args = parse_args(argv)
    config_path, using_example = choose_config(args.config)
    if using_example:
        print("⚠️  config/n8n.local.json לא נמצא; נבנה עם ערכי דוגמה והפלט לא מתאים להעלאה ל-n8n")
    try:
        config = load_config(config_path)
        validate_config(config)
        code = render(config)
    except ConfigError as exc:
        print(f"❌ שגיאת הגדרות: {exc}", file=sys.stderr)
        return 2
    args.out.write_text(code, encoding="utf-8")
    print(f"✅ נכתב {args.out} ({len(code)} תווים)")
    if args.check:
        problems = unsafe_output(code)
        if problems:
            print(f"❌ הפלט אינו מוכן להעלאה: {', '.join(problems)}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
