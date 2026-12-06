"""בדיקות מקומיות לסקריפט ההקמה ולקובצי הסכמה והנתונים. בלי רשת ובלי מפתחות.

הרצה מתוך ai-erp:  python -m unittest discover -s tests -v
"""
import contextlib
import datetime as dt
import io
import json
import re
import shutil
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import airtable_setup as s  # noqa: E402
import catalog_sync as cat  # noqa: E402


@contextlib.contextmanager
def temp_dir():
    """תיקייה זמנית רגילה מחוץ לריפו.

    לא TemporaryDirectory: ב-Python 3.13+ ב-Windows היא נוצרת עם הרשאה למשתמש הנוכחי בלבד,
    וה-sandbox של Codex (טוקן מוגבל אחר) לא יכול לכתוב בתוכה. נבדק 02.12.2026.
    מחיקה ב-sandbox חסומה, ולכן ניקוי שנכשל לא מפיל את הבדיקה.
    """
    path = Path(tempfile.gettempdir()) / ("aierp-test-" + uuid.uuid4().hex)
    path.mkdir()
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)

SCHEMA = json.loads((ROOT / "airtable" / "schema.json").read_text(encoding="utf-8"))
SEED = json.loads((ROOT / "airtable" / "seed.json").read_text(encoding="utf-8"))
TABLES = {t["name"]: t for t in SCHEMA["tables"]}

# שדות שמסמך הגמר דורש בשם זהה בדיוק (§9)
DOC_FIELDS = {
    "Invoices": ["InvoiceNumber", "CustomerId", "Amount", "VatAmount", "Total", "Status", "PdfUrl", "Created"],
    "Leads": ["Name", "Email", "Company", "Status", "Created"],
    "Products": ["Name", "Category", "Price", "Description", "InStock"],
    "Tasks": ["Title", "Status"],
}


class SchemaTests(unittest.TestCase):
    def test_doc_fields_exist_with_exact_names(self):
        for table, fields in DOC_FIELDS.items():
            names = [f["name"] for f in TABLES[table]["fields"]]
            for f in fields:
                self.assertIn(f, names, f"{table}.{f} חסר")

    def test_created_is_created_time_and_status_is_text(self):
        for table in ("Invoices", "Leads"):
            types = {f["name"]: f["type"] for f in TABLES[table]["fields"]}
            self.assertEqual(types["Created"], "createdTime")
        for t in SCHEMA["tables"]:
            for f in t["fields"]:
                if f["name"] == "Status":
                    self.assertEqual(f["type"], "singleLineText", f"{t['name']}.Status חייב להיות טקסט")

    def test_unique_field_names_and_primary_is_writable(self):
        for t in SCHEMA["tables"]:
            names = [f["name"].lower() for f in t["fields"]]
            self.assertEqual(len(names), len(set(names)), t["name"])
            self.assertNotIn(t["fields"][0]["type"], s.COMPUTED_TYPES, f"{t['name']}: שדה ראשי מחושב")

    def test_no_single_select_anywhere(self):
        for t in SCHEMA["tables"]:
            for f in t["fields"]:
                self.assertNotIn(f["type"], {"singleSelect", "multipleSelects"}, f"{t['name']}.{f['name']}")


class SeedTests(unittest.TestCase):
    def test_seed_fields_exist_in_schema_and_are_writable(self):
        for table in SEED["order"]:
            spec = {f["name"]: f["type"] for f in TABLES[table]["fields"]}
            for row in SEED[table]:
                for key in row:
                    self.assertIn(key, spec, f"{table}.{key} לא בסכמה")
                    self.assertNotIn(spec[key], s.COMPUTED_TYPES)

    def test_primary_field_filled(self):
        for table in SEED["order"]:
            primary = TABLES[table]["fields"][0]["name"]
            for row in SEED[table]:
                self.assertTrue(row.get(primary), f"{table}: רשומה בלי {primary}")

    def test_only_reserved_example_domains(self):
        email = re.compile(r"^[a-z0-9._-]+@example\.(com|org|net)$")
        for table in ("Customers", "Leads"):
            for row in SEED[table]:
                self.assertRegex(row["Email"], email)

    def test_foreign_keys_resolve(self):
        customers = {c["CustomerId"] for c in SEED["Customers"]}
        products = {p["ProductId"]: p for p in SEED["Products"]}
        line = re.compile(r"^(SE-[A-Z]{2}-\d{4}) × (\d+) · ([\d,.]+) ₪$")
        ship = re.compile(r"^משלוח \(.+\) · ([\d,.]+) ₪$")
        for o in SEED["Orders"]:
            self.assertIn(o["CustomerId"], customers)
            self.assertIn(o["ProductId"], products)
            self.assertEqual(o["UnitPrice"], products[o["ProductId"]]["Price"], o["OrderId"])
            # Total = כל השורות + משלוח (כמו totals() בחנות). השורה הראשונה = ProductId/Quantity/UnitPrice
            items, shipping = [], 0
            for text in o["Lines"].split("\n"):
                m, sm = line.match(text), ship.match(text)
                self.assertTrue(m or sm, f"{o['OrderId']}: שורה לא מוכרת {text!r}")
                if m:
                    sku, qty, price = m.group(1), int(m.group(2)), float(m.group(3).replace(",", ""))
                    self.assertIn(sku, products, o["OrderId"])
                    self.assertEqual(price, products[sku]["Price"], o["OrderId"])
                    items.append((sku, qty, price))
                else:
                    shipping += float(sm.group(1).replace(",", ""))
            self.assertEqual(items[0], (o["ProductId"], o["Quantity"], o["UnitPrice"]), o["OrderId"])
            self.assertEqual(o["Total"], sum(q * pr for _, q, pr in items) + shipping, o["OrderId"])
        for lead in SEED["Leads"]:
            if lead.get("CustomerId"):
                self.assertIn(lead["CustomerId"], customers)

    def test_task_references_resolve(self):
        orders = {o["OrderId"] for o in SEED["Orders"]}
        products = {p["ProductId"] for p in SEED["Products"]}
        for task in SEED["Tasks"]:
            ref = task.get("RelatedId", "")
            if ref.startswith("ORD-"):
                self.assertIn(ref, orders, task["Title"])
            elif ref.startswith("SE-"):
                self.assertIn(ref, products, task["Title"])
            for word in re.findall(r"ORD-\d{4}", task["Title"]):
                self.assertIn(word, orders, task["Title"])

    def test_unique_keys(self):
        for table, key in (("Products", "ProductId"), ("Customers", "CustomerId"), ("Orders", "OrderId"), ("Orders", "StoreOrderId")):
            values = [r[key] for r in SEED[table]]
            self.assertEqual(len(values), len(set(values)), table)

    def test_status_values_are_known(self):
        allowed = {}
        for t in SCHEMA["tables"]:
            for f in t["fields"]:
                if f["name"] == "Status":
                    allowed[t["name"]] = {v.strip() for v in f["description"].split("|")}
        for table in SEED["order"]:
            for row in SEED[table]:
                if "Status" in row:
                    self.assertIn(row["Status"], allowed[table], f"{table}: {row['Status']}")


class CatalogTests(unittest.TestCase):
    """קטלוג אחד: Products ו-Orders ב-Airtable = החנות (app/shared/js/store-data.js)."""

    @classmethod
    def setUpClass(cls):
        cls.store = cat.load_store()

    def test_products_are_the_27_store_models(self):
        store = [(p["sku"], p["price"]) for p in self.store["products"]]
        seed = [(p["ProductId"], p["Price"]) for p in SEED["Products"]]
        self.assertEqual(len(store), 27)
        self.assertEqual(seed, store)
        stock = {p["sku"]: p.get("stock", 0) > 0 for p in self.store["products"]}
        self.assertEqual({p["ProductId"]: p["InStock"] for p in SEED["Products"]}, stock)

    def test_seed_is_in_sync_with_store(self):
        built = cat.build_seed(SEED, self.store)
        self.assertEqual(SEED["Products"], built["Products"], "להריץ: python scripts/catalog_sync.py")
        self.assertEqual(SEED["Orders"], built["Orders"], "להריץ: python scripts/catalog_sync.py")

    def test_orders_follow_store_orders_and_statuses(self):
        self.assertEqual([o["StoreOrderId"] for o in SEED["Orders"]], [o["id"] for o in self.store["orders"]])
        self.assertEqual([o["OrderId"] for o in SEED["Orders"]], [f"ORD-{i:04d}" for i in range(1, 17)])
        self.assertEqual(set(cat.STATUS), {o["status"] for o in self.store["orders"]} | set(cat.STATUS))
        by_store = {o["id"]: o for o in self.store["orders"]}
        for o in SEED["Orders"]:
            self.assertEqual(o["Status"], cat.STATUS[by_store[o["StoreOrderId"]]["status"]], o["OrderId"])
            self.assertEqual(o["CustomerId"], by_store[o["StoreOrderId"]]["customerId"], o["OrderId"])

    def test_shipping_matches_store_rules(self):
        # שליח חינם מ-499 ₪, לוקר תמיד בתשלום (כמו shippingCost() בחנות)
        self.assertEqual(cat.shipping_cost(self.store, "courier", 499), 0)
        self.assertGreater(cat.shipping_cost(self.store, "courier", 498), 0)
        self.assertGreater(cat.shipping_cost(self.store, "locker", 5000), 0)


class FakeAirtable:
    """Airtable מדומה ל-reset: רושם כל קריאה, בלי רשת."""

    def __init__(self, counts):
        self.records = {name: [{"id": f"rec{name[:3]}{i}"} for i in range(n)] for name, n in counts.items()}
        self.calls = []

    def tables(self):
        return [{"id": f"tbl{n}", "name": n, "primaryFieldId": "f1", "fields": [{"id": "f1", "name": "Id", "type": "singleLineText"}]}
                for n in self.records]

    def _name(self, table_id):
        return table_id[3:]

    def count(self, table_id, primary):
        return len(self.records[self._name(table_id)])

    def all_records(self, table_id):
        return list(self.records[self._name(table_id)])

    def first_record(self, table_id):
        return self.records[self._name(table_id)][:1]

    def delete_records(self, table_id, ids):
        name = self._name(table_id)
        for i in range(0, len(ids), s.BATCH):
            self.calls.append(("delete", name, len(ids[i:i + s.BATCH])))
        self.records[name] = [r for r in self.records[name] if r["id"] not in set(ids)]
        return len(ids)


class ResetTests(unittest.TestCase):
    COUNTS = {"Products": 30, "Orders": 15, "Invoices": 5, "ErrorLog": 1, "Leads": 16, "Tasks": 9, "Customers": 12}

    def test_customers_are_never_wiped(self):
        self.assertNotIn("Customers", s.RESET_TABLES)
        self.assertEqual(set(s.RESET_TABLES), {"Products", "Orders", "Invoices", "ErrorLog", "Leads", "Tasks"})

    def test_dry_run_deletes_nothing(self):
        fake = FakeAirtable(self.COUNTS)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertTrue(s.reset(fake, SCHEMA, SEED, confirmed=False))
        self.assertEqual(fake.calls, [])
        self.assertEqual(sum(len(v) for v in fake.records.values()), sum(self.COUNTS.values()))

    def test_plan_counts(self):
        fake = FakeAirtable(self.COUNTS)
        with contextlib.redirect_stdout(io.StringIO()):
            rows = {r["name"]: r for r in s.reset_plan(fake, SEED)}
        self.assertEqual(rows["Products"], {"name": "Products", "id": "tblProducts", "delete": 30, "create": 27})
        self.assertEqual(rows["Orders"]["create"], 16)
        self.assertEqual(rows["Invoices"]["create"], 0)
        self.assertEqual(rows["Customers"]["delete"], 0)
        self.assertEqual(rows["Customers"]["create"], 0)  # יש בה רשומות: seed מדלג

    def test_confirmed_backs_up_first_then_deletes_in_batches(self):
        fake = FakeAirtable(self.COUNTS)
        order = []
        with temp_dir() as d:
            def fake_backup(at):
                order.append("backup")
                target = d / "backup.json"
                target.write_text(json.dumps({"tables": {k: list(v) for k, v in at.records.items()}}), encoding="utf-8")
                return target
            patches = {"backup": fake_backup, "apply_schema": lambda at, sc: order.append("schema"),
                       "seed": lambda at, sc, data: order.append("seed"), "verify": lambda at, sc: order.append("verify") or True}
            saved = {k: getattr(s, k) for k in patches}
            try:
                for k, v in patches.items():
                    setattr(s, k, v)
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertTrue(s.reset(fake, SCHEMA, SEED, confirmed=True))
            finally:
                for k, v in saved.items():
                    setattr(s, k, v)
        self.assertEqual(order, ["backup", "schema", "seed", "verify"])
        self.assertEqual(len(fake.records["Customers"]), 12)
        for name in s.RESET_TABLES:
            self.assertEqual(fake.records[name], [], name)
        self.assertTrue(all(n <= 10 for _, _, n in fake.calls))
        self.assertEqual([c for c in fake.calls if c[1] == "Products"], [("delete", "Products", 10)] * 3)


class HelperTests(unittest.TestCase):
    def test_resolve_relative_dates(self):
        today = dt.datetime.now().astimezone().date()
        self.assertEqual(s.resolve_relative("@today", "date"), today.isoformat())
        self.assertEqual(s.resolve_relative("@today-3", "date"), (today - dt.timedelta(days=3)).isoformat())
        self.assertEqual(s.resolve_relative("@today+2", "date"), (today + dt.timedelta(days=2)).isoformat())
        stamp = s.resolve_relative("@today-1", "dateTime")
        self.assertTrue(stamp.startswith((today - dt.timedelta(days=1)).isoformat() + "T10:00:00"))
        self.assertEqual(s.resolve_relative("טקסט רגיל", "date"), "טקסט רגיל")
        self.assertEqual(s.resolve_relative(5, "number"), 5)

    def test_field_payload(self):
        created = s.field_payload({"name": "Created", "type": "createdTime"})
        self.assertEqual(created, {"name": "Created", "type": "createdTime"})  # Airtable דוחה options כאן
        price = s.field_payload({"name": "Price", "type": "currency", "options": {"precision": 2, "symbol": "₪"}})
        self.assertEqual(price["options"]["symbol"], "₪")

    def test_plan_on_empty_base_creates_every_table(self):
        actions = s.plan(SCHEMA, [])
        self.assertEqual([a[1] for a in actions], [t["name"] for t in SCHEMA["tables"]])

    def test_plan_detects_missing_field_and_type_mismatch(self):
        fake = [{
            "id": "tbl1", "name": "Tasks", "primaryFieldId": "f1",
            "fields": [{"id": "f1", "name": "Title", "type": "singleLineText"},
                       {"id": "f2", "name": "Status", "type": "singleSelect"}],
        }]
        actions = s.plan(SCHEMA, fake)
        kinds = {(a[0], a[1]) for a in actions}
        self.assertIn(("mismatch", "Tasks"), kinds)
        self.assertIn(("field", "Tasks"), kinds)

    def test_env_parser_strips_quotes_and_comments(self):
        # תיקייה זמנית של המערכת: בדיקה לא כותבת לתוך הריפו
        with temp_dir() as d:
            tmp = d / "_test.env"
            tmp.write_text('# הערה\nA="x"\nB = y \n\nC=\n', encoding="utf-8")
            env = s.load_env(tmp)
            self.assertEqual(env, {"A": "x", "B": "y", "C": ""})

    def test_pick_base_prefers_name_then_single(self):
        a = {"id": "appAAAAAAAAAAAAAA", "name": "AI-ERP"}
        b = {"id": "appBBBBBBBBBBBBBB", "name": "Other"}
        self.assertEqual(s.pick_base([b, a]), a)
        self.assertEqual(s.pick_base([{"id": a["id"], "name": " ai-erp "}])["id"], a["id"])
        self.assertEqual(s.pick_base([b]), b)
        self.assertIsNone(s.pick_base([b, {"id": "appC", "name": "Third"}]))
        self.assertIsNone(s.pick_base([]))

    def test_save_base_id_fills_only_empty_line_and_keeps_rest(self):
        with temp_dir() as d:
            tmp = d / "_test_base.env"
            tmp.write_text("# הערה\nAIRTABLE_PAT=patFAKE\nAIRTABLE_BASE_ID=\n", encoding="utf-8")
            s.save_base_id(tmp, "appAAAAAAAAAAAAAA")
            self.assertEqual(s.load_env(tmp), {"AIRTABLE_PAT": "patFAKE", "AIRTABLE_BASE_ID": "appAAAAAAAAAAAAAA"})
            self.assertTrue(tmp.read_text(encoding="utf-8").startswith("# הערה\n"))
            s.save_base_id(tmp, "appZZZZZZZZZZZZZZ")  # כבר מלא: לא משנה
            self.assertEqual(s.load_env(tmp)["AIRTABLE_BASE_ID"], "appAAAAAAAAAAAAAA")


if __name__ == "__main__":
    unittest.main()
