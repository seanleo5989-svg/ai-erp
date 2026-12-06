#!/usr/bin/env python3
"""AI-ERP · טיוטות הדגמה למסמכי מס, ובדיקת מצבן.

הרצה מתוך תיקיית ai-erp:
    python scripts/demo_invoices.py drafts   יוצר 4 טיוטות בדויות בטבלת Invoices (Status=Draft)
    python scripts/demo_invoices.py status   מציג את כל המסמכים: סוג, מספר, מצב, סיבה, קישור
    python scripts/demo_invoices.py redraft  מחזיר מסמכים שנדחו או נכשלו (Rejected/Error) ל-Draft ומנקה את הסיבה

הטיוטות מכסות את מה שצריך להראות בהגשה:
    1-2  שתי חשבוניות מס: מקבלות 1001 ו-1002 באותה סדרה
    3    קבלה: סדרה נפרדת, מתחילה גם היא ב-1001, בלי מע"מ מפורט
    4    טיוטה עם לקוח שלא קיים: WF1 דוחה אותה עם סיבה

אחרי יצירת הטיוטות מריצים את WF1 ב-n8n (Execute). WF1 מעביר לתור ומפעיל את WF8.
הסקריפט לא יוצר טיוטות אם כבר יש טיוטות פתוחות, כדי לא לשכפל. הוא לא מוחק רשומות.
redraft משנה רק Status ו-ErrorReason של מסמכים שנדחו או נכשלו, כמו שמנהל עושה אחרי תיקון.
מסמך שנכשל חוזר ל-Draft ולא ישר לתור, כדי שיעבור שוב את כל הבדיקות של WF1.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from airtable_setup import ApiError, by_name, connect, fail  # noqa: E402

TABLE = "Invoices"

# נתונים בדויים בלבד. הלקוחות וההזמנות קיימים ב-seed (חוץ מ-CUST-0999, בכוונה)
DRAFTS = [
    {"DocType": "TaxInvoice", "CustomerId": "CUST-0005", "OrderId": "ORD-0002", "PaymentStatus": "Unpaid", "Status": "Draft"},
    {"DocType": "TaxInvoice", "CustomerId": "CUST-0008", "OrderId": "ORD-0004", "PaymentStatus": "Unpaid", "Status": "Draft"},
    {"DocType": "Receipt", "CustomerId": "CUST-0005", "OrderId": "ORD-0009", "Total": 698, "Status": "Draft"},
    {
        "DocType": "TaxInvoiceReceipt",
        "CustomerId": "CUST-0999",
        "Total": 500,
        "Description": "בדיקה: לקוח שלא קיים, אמור להידחות",
        "Status": "Draft",
    },
]

SHOW = ["InvoiceId", "DocType", "InvoiceNumber", "Status", "CustomerId", "OrderId", "Total", "IssueDate", "PdfUrl", "ErrorReason"]


def table_id(at) -> str:
    tables = by_name(at.tables())
    if TABLE.lower() not in tables:
        fail(f"הטבלה {TABLE} לא קיימת. הרץ קודם את airtable_setup.py all", 2)
    return tables[TABLE.lower()]["id"]


def all_records(at, tid: str) -> list[dict]:
    rows, offset = [], None
    while True:
        query = [("pageSize", 100)] + [("fields[]", f) for f in SHOW + ["Created"]]
        if offset:
            query.append(("offset", offset))
        page = at.request("GET", f"/{at.base}/{tid}", query=query)
        rows += page.get("records", [])
        offset = page.get("offset")
        if not offset:
            return rows


def create_drafts(at, tid: str) -> int:
    open_drafts = [r for r in all_records(at, tid) if r.get("fields", {}).get("Status") == "Draft"]
    if open_drafts:
        print(f"⏸️ יש כבר {len(open_drafts)} טיוטות פתוחות. לא יצרתי חדשות, כדי לא לשכפל.")
        return 1
    # אחת-אחת, כדי שסדר הכניסה לתור (Created) יהיה ברור
    for d in DRAFTS:
        at.create_records(tid, [d])
        print(f"   ➕ {d['DocType']:<18} {d['CustomerId']}  {d.get('OrderId', '—')}")
    print(f"✅ נוצרו {len(DRAFTS)} טיוטות. עכשיו מריצים את WF1 ב-n8n.")
    return 0


def show_status(at, tid: str) -> int:
    rows = sorted(all_records(at, tid), key=lambda r: r.get("fields", {}).get("Created", ""))
    if not rows:
        print("אין מסמכים בטבלה.")
        return 0
    for r in rows:
        f = r.get("fields", {})
        reason = (f.get("ErrorReason") or "").replace("\n", " ")
        print(
            f"{f.get('InvoiceId', '—'):<9} {f.get('DocType', '—'):<18} "
            f"מס׳ {str(f.get('InvoiceNumber', '—')):<5} {f.get('Status', '—'):<10} "
            f"{f.get('CustomerId', '—'):<9} {f.get('OrderId', '—'):<8} "
            f"סה״כ {f.get('Total', '—')!s:<8} {f.get('IssueDate', '—'):<10} "
            f"{'PDF ✔' if f.get('PdfUrl') else 'אין PDF'}"
            + (f"  ⚠️ {reason[:120]}" if reason else "")
        )
    counts: dict[str, int] = {}
    for r in rows:
        s = r.get("fields", {}).get("Status", "—")
        counts[s] = counts.get(s, 0) + 1
    print("סיכום: " + ", ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    return 0


def redraft(at, tid: str) -> int:
    rejected = [r for r in all_records(at, tid) if r.get("fields", {}).get("Status") in ("Rejected", "Error")]
    if not rejected:
        print("אין מסמכים שנדחו או נכשלו.")
        return 0
    for i in range(0, len(rejected), 10):
        chunk = [{"id": r["id"], "fields": {"Status": "Draft", "ErrorReason": ""}} for r in rejected[i : i + 10]]
        at.request("PATCH", f"/{at.base}/{tid}", {"records": chunk, "typecast": False})
    for r in rejected:
        f = r.get("fields", {})
        print(f"   ↩️ {f.get('InvoiceId', '—'):<9} {f.get('DocType', '—'):<18} חזר ל-Draft")
    print(f"✅ {len(rejected)} מסמכים חזרו ל-Draft. עכשיו מריצים שוב את WF1.")
    return 0


def main() -> int:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd not in {"drafts", "status", "redraft"}:
        print(__doc__)
        return 2
    at = connect()
    try:
        tid = table_id(at)
        if cmd == "drafts":
            return create_drafts(at, tid)
        if cmd == "redraft":
            return redraft(at, tid)
        return show_status(at, tid)
    except ApiError as e:
        fail(f"Airtable החזיר שגיאה: {e.status} {e.kind} {e.message}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
