#!/usr/bin/env python3
"""AI-ERP · קטלוג אחד: Products ו-Orders בנתוני הדוגמה של Airtable נבנים מתוך החנות.

המקור: app/shared/js/store-data.js (SE_DATA). הסקריפט מריץ node כדי לקרוא אותו, וכותב ל-airtable/seed.json:
    - Products: 27 הדגמים של החנות. ProductId = המק"ט (למשל SE-LT-1001), אותו מחיר, InStock = יש מלאי.
    - Orders: 16 ההזמנות של החנות, לפי הסדר, ORD-0001…ORD-0016. StoreOrderId = המספר בחנות (SE-…).
      ProductId/Quantity/UnitPrice = השורה הראשונה. Lines = כל השורות (ושורת משלוח אם שולם).
      Total = כל השורות + משלוח, בדיוק כמו totals() ב-store-db.js (כולל מע"מ).
Customers, Leads ו-Tasks לא נבנים כאן (הלקוחות כבר זהים לחנות).

הרצה מתוך ai-erp:
    python scripts/catalog_sync.py            כותב את airtable/seed.json
    python scripts/catalog_sync.py --check    קוד 1 אם seed.json לא תואם לחנות (לבדיקות). לא כותב
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORE_DATA = ROOT / "app" / "shared" / "js" / "store-data.js"
SEED_PATH = ROOT / "airtable" / "seed.json"

# מצבי החנות ← Orders.Status ב-Airtable (טקסט רגיל, R15). packing הוא שלב מחסן שקיים רק בחנות
STATUS = {
    "received": "New",
    "paid": "Paid",
    "packing": "Paid",
    "shipped": "Shipped",
    "delivered": "Delivered",
    "return_requested": "Delivered",
    "refunded": "Refunded",
    "cancelled": "Cancelled",
}

NODE_DUMP = r"""
globalThis.window = globalThis;
require(process.argv[1]);
const D = globalThis.SE_DATA;
process.stdout.write(JSON.stringify({
  categories: D.categories, products: D.products, orders: D.orders,
  shippingMethods: D.shippingMethods, freeShippingFrom: D.freeShippingFrom,
}));
"""


def load_store() -> dict:
    out = subprocess.run(["node", "-e", NODE_DUMP, str(STORE_DATA)], capture_output=True, check=True)
    return json.loads(out.stdout.decode("utf-8"))


def money(n: float) -> str:
    return f"{n:,.0f} ₪" if float(n).is_integer() else f"{n:,.2f} ₪"


def product_name(p: dict) -> str:
    """השם בחנות כבר כולל דגם ותיאור בעברית. מוסיפים את המותג רק אם הוא לא בתחילת השם."""
    name, brand = p["name"].strip(), p["brand"].strip()
    return name if name.lower().startswith(brand.lower()) else f"{brand} {name}"


def build_products(store: dict) -> list[dict]:
    cats = {c["id"]: c["name"] for c in store["categories"]}
    rows = []
    for p in store["products"]:
        parts = [p.get("summary", "").strip()]
        if p.get("highlights"):
            parts.append("עיקרי הדגם: " + "; ".join(p["highlights"]) + ".")
        parts.append(f"אחריות {p['warranty']} חודשים.")
        rows.append({
            "ProductId": p["sku"],
            "Name": product_name(p),
            "Category": cats.get(p["category"], p["category"]),
            "Price": p["price"],
            "InStock": p.get("stock", 0) > 0,
            "Description": " ".join(x for x in parts if x),
        })
    return rows


def shipping_cost(store: dict, method: str, subtotal: float) -> float:
    """אותו חישוב כמו shippingCost() ב-store-db.js."""
    methods = store["shippingMethods"]
    m = next((s for s in methods if s["id"] == method), methods[0])
    if m.get("freeAbove") and subtotal >= store["freeShippingFrom"]:
        return 0
    return m["price"]


def build_orders(store: dict) -> list[dict]:
    prices = {p["sku"]: p["price"] for p in store["products"]}
    methods = {m["id"]: m["name"] for m in store["shippingMethods"]}
    rows = []
    for i, o in enumerate(store["orders"], start=1):
        lines = [(sku, qty, prices[sku]) for sku, qty in o["lines"]]
        subtotal = sum(qty * price for _, qty, price in lines)
        method = o["shipping"]["method"]
        shipping = shipping_cost(store, method, subtotal) if lines else 0
        text_lines = [f"{sku} × {qty} · {money(price)}" for sku, qty, price in lines]
        if shipping:
            text_lines.append(f"משלוח ({methods.get(method, method)}) · {money(shipping)}")
        first_sku, first_qty, first_price = lines[0]
        row = {
            "OrderId": f"ORD-{i:04d}",
            "StoreOrderId": o["id"],
            "CustomerId": o["customerId"],
            "ProductId": first_sku,
            "Quantity": first_qty,
            "UnitPrice": first_price,
            "Total": subtotal + shipping,
            "Lines": "\n".join(text_lines),
            "Status": STATUS[o["status"]],
            "OrderDate": o["createdAt"],
        }
        if o.get("note"):
            row["Notes"] = o["note"]
        rows.append(row)
    return rows


def _inline(v) -> str:
    if isinstance(v, dict):
        return "{ " + ", ".join(f"{json.dumps(k, ensure_ascii=False)}: {_inline(x)}" for k, x in v.items()) + " }" if v else "{}"
    if isinstance(v, list):
        return "[" + ", ".join(_inline(x) for x in v) + "]"
    return json.dumps(v, ensure_ascii=False)


def _pretty(v, pad: str, key: str = "") -> str:
    inner = pad + "  "
    if isinstance(v, dict):
        rows = [f"{inner}{json.dumps(k, ensure_ascii=False)}: {_pretty(x, inner, k)}" for k, x in v.items()]
        return "{\n" + ",\n".join(rows) + "\n" + pad + "}"
    if isinstance(v, list) and v and all(isinstance(x, dict) for x in v):
        # רשומה בשורה אחת (seed.json, fields ב-schema). רק tables ב-schema נפרשת לכמה שורות
        rows = [inner + (_pretty(x, inner) if key == "tables" else _inline(x)) for x in v]
        return "[\n" + ",\n".join(rows) + "\n" + pad + "]"
    return _inline(v)


def dump_json(data: dict) -> str:
    """אותו פורמט כמו seed.json ו-schema.json בריפו: רשומה בשורה אחת, כדי שה-diff יראה רק מה שהשתנה."""
    return _pretty(data, "") + "\n"


def build_seed(seed: dict, store: dict) -> dict:
    out = dict(seed)
    out["Products"] = build_products(store)
    out["Orders"] = build_orders(store)
    return out


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    built = build_seed(seed, load_store())
    if "--check" in sys.argv[1:]:
        same = all(seed.get(k) == built[k] for k in ("Products", "Orders"))
        print("✅ seed.json תואם לחנות (27 דגמים, 16 הזמנות)" if same else "❌ seed.json לא תואם לחנות. להריץ: python scripts/catalog_sync.py")
        return 0 if same else 1
    SEED_PATH.write_text(dump_json(built), encoding="utf-8", newline="\n")
    print(f"✅ נכתב {SEED_PATH.relative_to(ROOT).as_posix()}: {len(built['Products'])} מוצרים, {len(built['Orders'])} הזמנות")
    return 0


if __name__ == "__main__":
    sys.exit(main())
