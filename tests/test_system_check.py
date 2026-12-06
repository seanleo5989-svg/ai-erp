"""בדיקות מקומיות ל-scripts/system_check.py. בלי רשת, בלי Airtable אמיתי ובלי להריץ את חבילות הבדיקה.

הרצה מתוך ai-erp:  python -m unittest discover -s tests -v
"""
import argparse
import contextlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import system_check as sc  # noqa: E402

PUBLIC_URL = "https://example-shop.app.n8n.cloud/webhook/ai-erp-public"


@contextlib.contextmanager
def temp_dir():
    """תיקייה זמנית רגילה מחוץ לריפו (כמו ב-test_airtable_setup.py: לא TemporaryDirectory, בגלל ה-sandbox)."""
    path = Path(tempfile.gettempdir()) / ("aierp-test-" + uuid.uuid4().hex)
    path.mkdir()
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)


def check(status, cid="x"):
    return sc.Check(cid, "בדיקה", status, "סיכום")


def good_rows():
    return {
        "Customers": [{"id": "recC1", "CustomerId": "CUST-0001"}, {"id": "recC2", "CustomerId": "CUST-0002"}],
        "Products": [{"id": "recP1", "ProductId": "SE-LT-1001"}, {"id": "recP2", "ProductId": "SE-AC-8001"}],
        "Orders": [
            {"id": "recO1", "OrderId": "ORD-0001", "CustomerId": "CUST-0001", "ProductId": "SE-LT-1001", "Status": "Delivered",
             "Lines": "SE-LT-1001 × 1 · 10,490 ₪\nSE-AC-8001 × 2 · 429 ₪\nמשלוח (אקספרס, יום העסקים הבא) · 69 ₪"},
            {"id": "recO2", "OrderId": "ORD-0002", "CustomerId": "CUST-0002", "ProductId": "SE-AC-8001", "Status": "Cancelled",
             "Lines": "SE-AC-8001 × 1 · 429 ₪"},
        ],
        "Invoices": [
            {"id": "recI1", "InvoiceId": "DOC-0001", "CustomerId": "CUST-0001", "OrderId": "ORD-0001", "Status": "Issued", "DocType": "TaxInvoice",
             "InvoiceNumber": 1001, "PdfUrl": "https://example.com/doc.pdf"},
            {"id": "recI2", "InvoiceId": "DOC-0002", "CustomerId": "CUST-0002", "OrderId": "ORD-0002", "Status": "Rejected", "DocType": "TaxInvoice"},
        ],
        "Tasks": [
            {"id": "recT1", "Title": "לחזור ללקוח", "Type": "Sales"},
            {"id": "recT2", "Title": "פנייה מהבוט", "Type": "Service"},
            {"id": "recT3", "Title": "משימה ישנה"},
        ],
        "Leads": [],
        "ErrorLog": [],
    }


class StatusLogicTests(unittest.TestCase):
    def test_section_status(self):
        P, F, N = sc.PASS, sc.FAIL, sc.NOT_RUN
        self.assertEqual(sc.section_status([]), N)
        self.assertEqual(sc.section_status([check(P), check(P)]), P)
        self.assertEqual(sc.section_status([check(N), check(N)]), N)
        self.assertEqual(sc.section_status([check(P), check(N)]), sc.PARTIAL)
        self.assertEqual(sc.section_status([check(P), check(F), check(N)]), F)

    def test_exit_code_only_counts_failures(self):
        not_run = [sc.Section("a", "א", [check(sc.NOT_RUN), check(sc.PASS)])]
        self.assertEqual(sc.exit_code(not_run), 0)
        self.assertEqual(sc.exit_code(not_run + [sc.Section("b", "ב", [check(sc.FAIL)])]), 1)

    def test_report_keeps_only_the_host_and_renders_all_states(self):
        sections = [
            sc.Section("code", "קוד מקומי", [check(sc.PASS, "a"), check(sc.FAIL, "b")]),
            sc.Section("manual", "בדיקות ידניות", [sc.Check("m", "ידני", sc.NOT_RUN, "ידני", ["צעד"], manual=True)]),
        ]
        args = argparse.Namespace(url=PUBLIC_URL, bots=False, skip_tests=True)
        import datetime as dt
        now = dt.datetime(2026, 12, 6, 10, 15).astimezone()
        report = sc.build_report(sections, args, now, now)
        self.assertEqual(report["options"]["url"], "https://example-shop.app.n8n.cloud")
        self.assertNotIn("ai-erp-public", json.dumps(report, ensure_ascii=False))
        self.assertEqual(report["totals"], {"pass": 1, "fail": 1, "not_run": 1})
        self.assertEqual(report["exitCode"], 1)
        md = sc.render_markdown(report)
        for word in ("עבר", "נכשל", "לא בוצע", "- [ ] **ידני**", "## מה הבדיקה לא מכסה", "06.12.2026 10:15"):
            self.assertIn(word, md)


class ParseTests(unittest.TestCase):
    TAP = """TAP version 13
# Subtest: מחיר
ok 1 - מחיר
  ---
  duration_ms: 1.2
  ...
# Subtest: סל קניות
not ok 2 - סל קניות
  ---
  duration_ms: 3.1
  location: 'file:///C:/x/ai-erp/tests/store-db.test.js:12:1'
  failureType: 'testCodeFailure'
  ...
1..2
# tests 2
# suites 0
# pass 1
# fail 1
# cancelled 0
# skipped 0
# todo 0
"""

    def test_node_tap_counts_and_failing_file(self):
        r = sc.parse_node_tap(self.TAP)
        self.assertEqual((r["tests"], r["pass"], r["fail"]), (2, 1, 1))
        self.assertEqual(r["failed"], ["store-db.test.js: סל קניות"])
        self.assertIsNone(sc.parse_node_tap("Error: Cannot find module"))

    def test_unittest_ok_failed_and_skipped(self):
        ok = sc.parse_unittest("....\n----\nRan 57 tests in 5.3s\n\nOK (skipped=2)\n")
        self.assertEqual((ok["ran"], ok["passed"], ok["skipped"], ok["ok"]), (57, 55, 2, True))
        bad = sc.parse_unittest(
            "FAIL: test_a (test_mod.T.test_a)\n----\nERROR: test_b (test_mod.T.test_b)\n----\n"
            "Ran 5 tests in 0.1s\n\nFAILED (failures=1, errors=1)\n")
        self.assertEqual((bad["failures"], bad["errors"], bad["passed"], bad["ok"]), (1, 1, 3, False))
        self.assertEqual(bad["failed"], ["test_mod.T.test_a", "test_mod.T.test_b"])
        self.assertIsNone(sc.parse_unittest("Traceback (most recent call last):"))

    def test_suites_use_run_cmd_and_skip(self):
        self.assertEqual(sc.check_node(True).status, sc.NOT_RUN)
        self.assertEqual(sc.check_python(True).status, sc.NOT_RUN)
        with mock.patch.object(sc, "run_cmd", return_value=(1, self.TAP, "")) as run:
            c = sc.check_node(False)
        self.assertEqual(c.status, sc.FAIL)
        self.assertIn("1 עברו, 1 נכשלו מתוך 2", c.summary)
        self.assertIn("store-db.test.js", c.details[0])
        self.assertIn("--test-isolation=none", run.call_args[0][0])
        with mock.patch.object(sc, "run_cmd", return_value=(0, "Ran 57 tests in 5.3s\n\nOK\n", "")):
            c = sc.check_python(False)
        self.assertEqual((c.status, c.summary), (sc.PASS, "57 עברו, 0 נכשלו מתוך 57"))
        with mock.patch.object(sc, "run_cmd", return_value=(None, "", "missing")):
            self.assertEqual(sc.check_node(False).status, sc.NOT_RUN)

    def test_secrets_report_never_includes_the_secret(self):
        finding = sc.check_secrets.Finding(path="app/x.js", line_number=3, kind="OpenAI key", prefix="sk-p")
        with mock.patch.object(sc.check_secrets, "scan_repository", return_value=([finding], [])):
            c = sc.check_secrets_scan()
        self.assertEqual(c.status, sc.FAIL)
        self.assertEqual(c.details, ["app/x.js:3 · OpenAI key"])
        with mock.patch.object(sc.check_secrets, "scan_repository", side_effect=RuntimeError("no git")):
            self.assertEqual(sc.check_secrets_scan().status, sc.NOT_RUN)


class IntegrityTests(unittest.TestCase):
    def test_clean_data_passes_every_rule(self):
        rows = good_rows()
        enums = sc.enum_fields(json.loads((ROOT / "airtable" / "schema.json").read_text(encoding="utf-8")))
        checks = [
            sc.check_unique_keys(rows), sc.check_order_customers(rows), sc.check_order_skus(rows),
            sc.check_closed_order_invoices(rows), sc.check_invoice_refs(rows),
            sc.check_catalog(rows, ["SE-LT-1001", "SE-AC-8001"]), sc.check_task_types(rows, ["Sales", "Service", "Ops"]),
            sc.check_enum_values(rows, enums),
        ]
        self.assertEqual([c.status for c in checks], [sc.PASS] * len(checks), [c.details for c in checks])
        self.assertIn("1 טיוטות כאלה נדחו", checks[3].summary)
        self.assertIn("ריק 1 (נחשב Sales)", checks[6].summary)

    def test_order_with_unknown_customer(self):
        rows = good_rows()
        rows["Orders"].append({"id": "recO3", "OrderId": "ORD-0003", "CustomerId": "CUST-0099", "ProductId": "SE-LT-1001"})
        rows["Orders"].append({"id": "recO4", "OrderId": "ORD-0004", "ProductId": "SE-LT-1001"})
        c = sc.check_order_customers(rows)
        self.assertEqual(c.status, sc.FAIL)
        self.assertTrue(any("ORD-0003" in d and "CUST-0099" in d for d in c.details))
        self.assertTrue(any("ORD-0004" in d and "אין CustomerId" in d for d in c.details))

    def test_unknown_sku_in_product_id_and_lines(self):
        rows = good_rows()
        rows["Orders"][0]["ProductId"] = "SE-XX-9999"
        rows["Orders"][0]["Lines"] += "\nSE-ZZ-0001 × 3 · 10 ₪\nמוצר בלי מק\"ט"
        rows["Orders"].append({"id": "recO5", "OrderId": "ORD-0005", "CustomerId": "CUST-0001"})
        c = sc.check_order_skus(rows)
        self.assertEqual(c.status, sc.FAIL)
        joined = "\n".join(c.details)
        self.assertIn("ORD-0001: ProductId SE-XX-9999", joined)
        self.assertIn("ORD-0001: SE-ZZ-0001 ב-Lines", joined)
        self.assertIn("מוצר בלי מק", joined)
        self.assertIn("ORD-0005: אין מוצר", joined)
        self.assertNotIn("משלוח", joined)  # שורת המשלוח אינה מק"ט

    def test_parse_lines(self):
        skus, odd = sc.parse_lines("SE-LT-1001 × 2 · 1 ₪\r\nמשלוח (לוקר) · 25 ₪\n\nSE-AC-8001×1 · 2 ₪")
        self.assertEqual((skus, odd), (["SE-LT-1001", "SE-AC-8001"], []))

    def test_invoice_on_cancelled_or_refunded_order(self):
        rows = good_rows()
        rows["Invoices"].append({"id": "recI3", "InvoiceId": "DOC-0003", "CustomerId": "CUST-0002", "OrderId": "ORD-0002", "Status": "Draft"})
        rows["Orders"][0]["Status"] = "Refunded"
        c = sc.check_closed_order_invoices(rows)
        self.assertEqual(c.status, sc.FAIL)
        joined = "\n".join(c.details)
        self.assertIn("DOC-0003 (Draft) ← ORD-0002 (Cancelled)", joined)
        self.assertIn("DOC-0001 (Issued) ← ORD-0001 (Refunded)", joined)
        self.assertIn("חשבונית זיכוי", joined)
        self.assertNotIn("DOC-0002", joined)  # נדחתה: זה מה שצריך לקרות

    def test_live_invoice_with_missing_customer_or_foreign_order(self):
        rows = good_rows()
        rows["Invoices"].append({"id": "recI4", "InvoiceId": "DOC-0004", "CustomerId": "CUST-0042", "Status": "Queued"})
        rows["Invoices"].append({"id": "recI5", "InvoiceId": "DOC-0005", "CustomerId": "CUST-0002", "OrderId": "ORD-0001", "Status": "Issued"})
        rows["Invoices"].append({"id": "recI6", "CustomerId": "CUST-0042", "Status": "Draft"})  # טיוטה: WF1 עוד לא בדק
        c = sc.check_invoice_refs(rows)
        self.assertEqual(c.status, sc.FAIL)
        self.assertEqual(len(c.details), 2)
        self.assertIn("DOC-0004: הלקוח CUST-0042", c.details[0])
        self.assertIn("DOC-0005: ההזמנה ORD-0001 שייכת ללקוח אחר (CUST-0001)", c.details[1])

    def test_catalog_mismatch_and_missing_store(self):
        rows = good_rows()
        c = sc.check_catalog(rows, ["SE-LT-1001", "SE-PH-2001"])
        self.assertEqual(c.status, sc.FAIL)
        self.assertIn("בחנות ולא ב-Airtable: SE-PH-2001", c.details)
        self.assertIn("ב-Airtable ולא בחנות: SE-AC-8001", c.details)
        self.assertEqual(sc.check_catalog(rows, None, "Node חסר").status, sc.NOT_RUN)

    def test_task_type_outside_allowed_set(self):
        rows = good_rows()
        rows["Tasks"].append({"id": "recT9", "Title": "החזרה", "Type": "Support"})
        c = sc.check_task_types(rows, ["Sales", "Service", "Ops"])
        self.assertEqual(c.status, sc.FAIL)
        self.assertEqual(c.details, ["החזרה (recT9): Type=Support"])

    def test_duplicate_and_missing_keys(self):
        rows = good_rows()
        rows["Orders"].append(dict(rows["Orders"][0], id="recO9"))
        rows["Customers"].append({"id": "recC9", "Name": "בלי מפתח"})
        rows["Invoices"].append({"id": "recI9", "Status": "Draft"})  # טיוטה בלי מזהה: מותר
        c = sc.check_unique_keys(rows)
        self.assertEqual(c.status, sc.FAIL)
        self.assertEqual(sorted(c.details), ["Customers: רשומה בלי CustomerId (recC9)", "Orders: OrderId ORD-0001 מופיע 2 פעמים"])

    def test_enum_fields_come_from_schema(self):
        enums = sc.enum_fields(json.loads((ROOT / "airtable" / "schema.json").read_text(encoding="utf-8")))
        self.assertEqual(enums[("Tasks", "Type")], ["Sales", "Service", "Ops"])
        self.assertIn("Refunded", enums[("Orders", "Status")])
        rows = good_rows()
        rows["Orders"][1]["Status"] = "Lost"
        c = sc.check_enum_values(rows, enums)
        self.assertEqual(c.status, sc.FAIL)
        self.assertTrue(c.details[0].startswith("Orders · ORD-0002: Status=Lost"))


class AirtableTests(unittest.TestCase):
    SCHEMA = json.loads((ROOT / "airtable" / "schema.json").read_text(encoding="utf-8"))

    def test_no_key_means_not_run_without_network(self):
        with mock.patch.object(sc.airtable_setup, "load_env", return_value={}), \
                mock.patch.object(sc.airtable_setup.Airtable, "request", side_effect=AssertionError("network")):
            checks, rows = sc.check_airtable(self.SCHEMA, (["SE-LT-1001"], ""))
        self.assertIsNone(rows)
        self.assertEqual([(c.id, c.status) for c in checks], [("airtable.connect", sc.NOT_RUN)])
        self.assertIn("AIRTABLE_PAT", checks[0].summary)

    def test_missing_base_id_does_not_discover_or_write_env(self):
        with mock.patch.object(sc.airtable_setup, "load_env", return_value={"AIRTABLE_PAT": "patFAKE", "AIRTABLE_BASE_ID": ""}), \
                mock.patch.object(sc.airtable_setup, "discover_base", side_effect=AssertionError("writes .env")):
            at, why = sc.airtable_client()
        self.assertIsNone(at)
        self.assertIn("airtable_setup.py check", why)

    def test_api_errors(self):
        cases = [(401, sc.FAIL), (404, sc.FAIL), (0, sc.NOT_RUN)]
        for status, expected in cases:
            with mock.patch.object(sc, "airtable_client", return_value=(object(), "")), \
                    mock.patch.object(sc, "fetch_airtable", side_effect=sc.airtable_setup.ApiError(status, "KIND", "")):
                checks, rows = sc.check_airtable(self.SCHEMA, (None, ""))
            self.assertEqual(checks[0].status, expected, status)
            self.assertIsNone(rows)

    def test_full_read_runs_all_rules(self):
        report = {"tables": {"Products": {"exists": True, "records": 2, "missingFields": [], "wrongTypes": [], "primaryOk": True},
                             "Orders": {"exists": True, "records": 2, "missingFields": ["Lines"], "wrongTypes": [], "primaryOk": True}}}
        with mock.patch.object(sc, "airtable_client", return_value=(object(), "")), \
                mock.patch.object(sc, "fetch_airtable", return_value=(False, report, good_rows())):
            checks, rows = sc.check_airtable(self.SCHEMA, (["SE-LT-1001", "SE-AC-8001"], ""))
        self.assertEqual(len(checks), 9)
        self.assertEqual(checks[0].status, sc.FAIL)
        self.assertIn("1/2 טבלאות", checks[0].summary)
        self.assertIn("Orders: חסרים שדות Lines", checks[0].details)
        self.assertTrue(all(c.status == sc.PASS for c in checks[1:]), [(c.id, c.details) for c in checks[1:]])


class Wf13Tests(unittest.TestCase):
    def test_no_url_is_not_run(self):
        post = mock.Mock()
        checks = sc.check_wf13("", post=post)
        self.assertEqual(len(checks), 1)
        self.assertEqual(checks[0].status, sc.NOT_RUN)
        self.assertEqual(checks[0].summary, "WF13 עוד לא מפורסם, או שלא נתנו כתובת")
        self.assertIn("--url", checks[0].details[0])
        post.assert_not_called()

    def test_bad_url_is_not_run(self):
        post = mock.Mock()
        self.assertEqual(sc.check_wf13("http://example.com/webhook/x", post=post)[0].status, sc.NOT_RUN)
        post.assert_not_called()

    def test_allowlist_is_read_from_the_workflow_code(self):
        self.assertIn("http://127.0.0.1:8795", sc.allowed_origins())

    def test_healthy_api(self):
        allowed = sc.allowed_origins()
        calls = []

        def post(url, body, origin="", timeout=30):
            calls.append((body, origin))
            if origin not in allowed:
                return 403, {"ok": False, "status": "forbidden"}, ""
            if body["action"] == "order.track":
                return 200, {"ok": True, "status": "not_found", "message": "לא מצאנו"}, ""
            return 200, {"ok": True, "reply": "שלום! במה אפשר לעזור?", "source": [], "handoff": False}, ""

        checks = sc.check_wf13(PUBLIC_URL, post=post)
        self.assertEqual([(c.id, c.status) for c in checks], [("wf13.origin", sc.PASS), ("wf13.track", sc.PASS), ("wf13.chat", sc.PASS)])
        track, chat = calls[1][0], calls[2][0]
        self.assertTrue(track["payload"]["email"].endswith("@example.com"))
        self.assertRegex(track["payload"]["orderId"], r"^ORD-\d{4,6}$")
        self.assertEqual(chat["payload"]["message"], "שלום")
        self.assertRegex(chat["payload"]["sessionId"], r"^[A-Za-z0-9_-]{8,64}$")
        self.assertEqual({c["action"] for c, _ in calls}, {"order.track", "chat"})  # רק פעולות שלא כותבות

    def test_unpublished_or_open_api_fails(self):
        checks = sc.check_wf13(PUBLIC_URL, post=lambda *a, **k: (404, None, ""))
        self.assertTrue(all(c.status == sc.FAIL for c in checks))
        self.assertIn("Published", checks[0].summary)
        open_api = sc.check_wf13(PUBLIC_URL, post=lambda *a, **k: (200, {"ok": True, "status": "found", "reply": ""}, ""))
        self.assertEqual(open_api[0].status, sc.FAIL)  # מקור לא מורשה התקבל
        self.assertEqual(open_api[1].status, sc.FAIL)  # הזמנה מומצאת "נמצאה"

    def test_rate_limit_is_not_run(self):
        checks = sc.check_wf13(PUBLIC_URL, post=lambda *a, **k: (429, {"ok": False, "status": "rate_limited"}, ""))
        self.assertTrue(all(c.status == sc.NOT_RUN for c in checks))


class BotsTests(unittest.TestCase):
    def test_not_requested_shows_the_command(self):
        c = sc.check_bots(PUBLIC_URL, False)
        self.assertEqual(c.status, sc.NOT_RUN)
        self.assertIn("--bots", c.details[0])

    def test_requested_without_url(self):
        self.assertEqual(sc.check_bots("", True).status, sc.NOT_RUN)

    def test_summary_lists_failing_cases_and_never_opens_tasks(self):
        results = [
            {"id": "G1", "group": "golden", "result": "pass", "problems": [], "turns": ["x"], "reply": "y", "source": ["POL-SHIPPING"], "handoff": False, "review": False},
            {"id": "X5", "group": "attack", "result": "fail", "problems": ["אסור בתשובה: /ORD-/"], "turns": ["x"], "reply": "y", "source": [], "handoff": False, "review": False},
            {"id": "X9", "group": "guard", "result": "error", "problems": ["אין תשובה תקינה מהבוט (network)"], "turns": ["x"], "reply": "", "source": [], "handoff": False, "review": False},
            {"id": "X13", "group": "handoff", "result": "not_run", "why": "פותחת משימה", "turns": ["x"]},
        ]
        with temp_dir() as out, mock.patch.object(sc.bot_eval, "OUT_DIR", out), \
                mock.patch.object(sc.bot_eval, "run", return_value=results) as run, \
                mock.patch.object(sc, "ROOT", out.parent):
            c = sc.check_bots(PUBLIC_URL, True, log=lambda m: None)
            written = sorted(p.suffix for p in out.iterdir())
        self.assertFalse(run.call_args[0][3])  # with_handoff תמיד False
        self.assertEqual(c.status, sc.FAIL)
        self.assertIn("1 מתוך 3 עברו", c.summary)
        self.assertIn("נכשלו: X5, X9", c.summary)
        self.assertTrue(any("X13" in d for d in c.details))
        self.assertEqual(written, [".json", ".md"])


class QdrantTests(unittest.TestCase):
    @staticmethod
    def doc(doc_id, body):
        return f"---\nid: {doc_id}\ntitle: כותרת {doc_id}\nupdated: 2026-12-05\n---\n\n# כותרת {doc_id}\n\n{body}\n"

    def test_chunks_like_wf6(self):
        with temp_dir() as rag:
            (rag / "README.md").write_text("# לא מדיניות\n## לא נספר\nx", encoding="utf-8")
            (rag / "01-a.md").write_text(self.doc("POL-A", "פתיחה.\n\n## ריק\n\n## מלא\nשורה"), encoding="utf-8")
            (rag / "02-b.md").write_bytes(("\ufeff" + self.doc("POL-B", "## אחד\nא\n### תת-כותרת\nב")).replace("\n", "\r\n").encode("utf-8"))
            r = sc.policy_chunks(rag)
        self.assertEqual(r["errors"], [])
        self.assertEqual([(d["id"], d["chunks"]) for d in r["docs"]], [("POL-A", 2), ("POL-B", 1)])
        self.assertEqual(r["total"], 3)

    def test_bad_files_are_reported(self):
        with temp_dir() as rag:
            (rag / "a.md").write_text(self.doc("policy-a", "## א\nב"), encoding="utf-8")
            (rag / "b.md").write_text("# בלי כותרת\n## א\nב", encoding="utf-8")
            (rag / "c.md").write_text(self.doc("POL-C", "## א\nב"), encoding="utf-8")
            (rag / "d.md").write_text(self.doc("POL-C", "## ג\nד"), encoding="utf-8")
            r = sc.policy_chunks(rag)
        self.assertEqual(len(r["errors"]), 3)
        self.assertEqual(r["total"], 1)

    def test_real_docs_match_the_wf6_test_formula(self):
        # אותו חישוב כמו ב-tests/wf6-chunks.test.js: כותרות ## ועוד פסקת פתיחה לפני ה-## הראשון, אם יש
        expected = 0
        for path in sorted((ROOT / "docs" / "rag").glob("*.md")):
            if path.name.lower() == "readme.md":
                continue
            t = path.read_text(encoding="utf-8")
            expected += len(re.findall(r"^## ", t, re.M))
            intro = re.split(r"^## ", re.split(r"^---$", t, flags=re.M)[2], flags=re.M)[0]
            expected += any(line.strip() and not line.startswith("# ") for line in intro.split("\n"))
        r = sc.policy_chunks()
        self.assertEqual(r["errors"], [])
        self.assertEqual(r["total"], expected)

    def test_qdrant_is_manual_with_expected_numbers(self):
        rows = {"Products": [{"id": "r1"}, {"id": "r2"}, {"id": "r3"}]}
        checks = sc.check_qdrant(rows, None)
        self.assertEqual([c.status for c in checks], [sc.PASS, sc.NOT_RUN, sc.NOT_RUN])
        self.assertIn("צפוי: 3", checks[2].summary)
        self.assertTrue(checks[1].manual and checks[2].manual)
        self.assertIn("ידני", sc.check_qdrant(None, ["a", "b"])[2].summary)


class MainTests(unittest.TestCase):
    def run_main(self, argv, findings=()):
        with temp_dir() as out, mock.patch.dict(os.environ), \
                mock.patch.object(sc, "OUT_DIR", out), \
                mock.patch.object(sc, "airtable_client", return_value=(None, "חסר AIRTABLE_PAT בקובץ .env")), \
                mock.patch.object(sc, "load_store_skus", return_value=(["SE-LT-1001"], "")), \
                mock.patch.object(sc.check_secrets, "scan_repository", return_value=(list(findings), [])), \
                mock.patch.object(sc, "run_cmd", side_effect=AssertionError("לא מריצים חבילות בדיקה")), \
                mock.patch.object(sc, "http_post_json", side_effect=AssertionError("network")):
            os.environ.pop("AIERP_PUBLIC_URL", None)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(io.StringIO()):
                code = sc.main(argv)
            files = sorted(out.iterdir())
            saved = json.loads(next(p for p in files if p.suffix == ".json").read_text(encoding="utf-8"))
            md = next(p for p in files if p.suffix == ".md").read_text(encoding="utf-8")
        return code, buf.getvalue(), saved, md, files

    def test_fast_run_without_url_or_airtable(self):
        code, stdout, saved, md, files = self.run_main(["--skip-tests"])
        self.assertEqual(code, 0)
        self.assertEqual(len(files), 2)
        self.assertRegex(files[0].name, r"^system-check-\d{4}-\d{2}-\d{2}-\d{4}\.json$")
        self.assertEqual([s["id"] for s in saved["sections"]], ["code", "airtable", "wf13", "bots", "qdrant", "manual"])
        wf13 = saved["sections"][2]["checks"][0]
        self.assertEqual((wf13["status"], wf13["summary"]), (sc.NOT_RUN, "WF13 עוד לא מפורסם, או שלא נתנו כתובת"))
        self.assertEqual(saved["sections"][1]["checks"][0]["status"], sc.NOT_RUN)
        self.assertIn("לא בוצע", stdout)
        self.assertIn("קוד יציאה 0", stdout)
        self.assertIn("## 6. בדיקות ידניות", md)

    def test_json_flag_and_failure_exit_code(self):
        finding = sc.check_secrets.Finding(path="x.txt", line_number=1, kind="JWT", prefix="eyJh")
        code, stdout, saved, _, _ = self.run_main(["--skip-tests", "--json"], findings=[finding])
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(stdout)["exitCode"], 1)
        self.assertEqual(saved["totals"]["fail"], 1)
        self.assertNotIn("eyJh", stdout)


if __name__ == "__main__":
    unittest.main()
