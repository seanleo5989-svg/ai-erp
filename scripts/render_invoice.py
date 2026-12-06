"""תצוגה מקדימה של תבנית מסמך המס, בלי n8n.

משתיל את templates/sample-invoice.json בתבנית templates/invoice.html
וכותב את התוצאה ל-data/private/preview/invoice-sample.html.
פרטי המותג נלקחים מ-config/brand.json, כמו ב-WF8.

שימוש:  python scripts/render_invoice.py [data.json]
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "templates" / "invoice.html"
SAMPLE = ROOT / "templates" / "sample-invoice.json"
BRAND = ROOT / "config" / "brand.json"
OUT = ROOT / "data" / "private" / "preview" / "invoice-sample.html"

PLACEHOLDER = re.compile(r"\{\{\s*\$json\.([A-Za-z0-9_]+)\s*\}\}")


def placeholders(text: str) -> set[str]:
    return set(PLACEHOLDER.findall(text))


def render(text: str, data: dict) -> str:
    def sub(m: re.Match) -> str:
        key = m.group(1)
        if key not in data:
            raise KeyError(f"חסר שדה בנתונים: {key}")
        return html.escape(str(data[key]), quote=False)
    return PLACEHOLDER.sub(sub, text)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    data_path = Path(sys.argv[1]) if len(sys.argv) > 1 else SAMPLE
    brand = {k: v for k, v in json.loads(BRAND.read_text(encoding="utf-8")).items() if k.startswith("brand")}
    data = {**brand, **json.loads(data_path.read_text(encoding="utf-8"))}
    out = render(TEMPLATE.read_text(encoding="utf-8"), data)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(out, encoding="utf-8")
    print(f"✅ נכתב {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
