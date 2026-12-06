#!/usr/bin/env python3
"""AI-ERP · הקמת בסיס Airtable.

יוצר טבלאות ושדות חסרים לפי airtable/schema.json, ממלא טבלאות ריקות מ-airtable/seed.json,
ובודק שהבסיס תואם לסכמה. לא מוחק ולא משנה טבלה, שדה או רשומה קיימים,
חוץ מ-reset --yes שמוחק רשומות (לא טבלאות ולא שדות), ורק אחרי גיבוי.

הרצה מתוך תיקיית ai-erp:
    python scripts/airtable_setup.py check    בדיקת מפתח, הרשאות ותוכנית. לא משנה כלום
    python scripts/airtable_setup.py schema   יצירת טבלאות ושדות חסרים
    python scripts/airtable_setup.py seed     מילוי טבלאות ריקות בנתוני דוגמה בדויים
    python scripts/airtable_setup.py verify   השוואה לסכמה וספירת רשומות
    python scripts/airtable_setup.py all      schema ואז seed ואז verify
    python scripts/airtable_setup.py docs     יצירת docs/schema.md מתוך הסכמה. בלי רשת
    python scripts/airtable_setup.py backup   גיבוי כל הרשומות ל-backups/airtable-<תאריך>.json. קריאה בלבד
    python scripts/airtable_setup.py reset    הרצה יבשה: מה יימחק ומה ייווצר בכל טבלה. לא משנה כלום
    python scripts/airtable_setup.py reset --yes
                                              התחלה מאפס: גיבוי → מחיקת כל הרשומות ב-Products, Orders,
                                              Invoices, ErrorLog, Leads, Tasks (לא Customers) → schema → seed → verify

הסודות נקראים מ-.env (AIRTABLE_PAT, AIRTABLE_BASE_ID) ואינם מודפסים לעולם.
ספרייה סטנדרטית של Python בלבד, בלי התקנות.
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "airtable" / "schema.json"
SEED_PATH = ROOT / "airtable" / "seed.json"
ENV_PATH = ROOT / ".env"
REPORT_PATH = ROOT / "data" / "private" / "airtable-report.json"

API = "https://api.airtable.com/v0"
REQUIRED_SCOPES = {"data.records:read", "data.records:write", "schema.bases:read", "schema.bases:write"}
MIN_INTERVAL = 0.25  # Airtable: עד 5 בקשות בשנייה לבסיס
BATCH = 10  # Airtable: עד 10 רשומות בבקשת יצירה

# שדות שאי אפשר לכתוב אליהם ושנוצרים בנפרד אחרי הטבלה
COMPUTED_TYPES = {"createdTime"}

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


class ApiError(Exception):
    def __init__(self, status: int, kind: str, message: str):
        super().__init__(f"{status} {kind}: {message}")
        self.status, self.kind, self.message = status, kind, message


def load_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not path.exists():
        return env
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


class Airtable:
    def __init__(self, token: str, base_id: str):
        self._token = token
        self.base = base_id
        self._last = 0.0

    def request(self, method: str, path: str, body: dict | None = None, query: list | None = None) -> dict:
        url = API + path + ("?" + urllib.parse.urlencode(query, doseq=True) if query else "")
        data = json.dumps(body).encode("utf-8") if body is not None else None
        for attempt in range(4):
            wait = MIN_INTERVAL - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            req = urllib.request.Request(url, data=data, method=method)
            req.add_header("Authorization", f"Bearer {self._token}")
            if data is not None:
                req.add_header("Content-Type", "application/json")
            try:
                with urllib.request.urlopen(req, timeout=30) as resp:
                    raw = resp.read()
                    return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as e:
                try:
                    payload = json.loads(e.read() or b"{}")
                except ValueError:
                    payload = {}
                err = payload.get("error", {})
                kind = err.get("type", "") if isinstance(err, dict) else str(err)
                message = err.get("message", "") if isinstance(err, dict) else ""
                if e.code == 429 and attempt < 3:
                    print("   ⏳ Airtable ביקש להאט (429). ממתין 30 שניות…")
                    time.sleep(30)
                    continue
                raise ApiError(e.code, kind, message) from None
            except urllib.error.URLError as e:
                if attempt < 3:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise ApiError(0, "NETWORK", str(e.reason)) from None
        raise ApiError(0, "RETRY_EXHAUSTED", path)

    # --- מטא-דאטה ---
    def whoami(self) -> dict:
        return self.request("GET", "/meta/whoami")

    def tables(self) -> list[dict]:
        return self.request("GET", f"/meta/bases/{self.base}/tables").get("tables", [])

    def create_table(self, spec: dict) -> dict:
        return self.request("POST", f"/meta/bases/{self.base}/tables", spec)

    def create_field(self, table_id: str, spec: dict) -> dict:
        return self.request("POST", f"/meta/bases/{self.base}/tables/{table_id}/fields", spec)

    # --- רשומות ---
    def first_record(self, table_id: str) -> list[dict]:
        return self.request("GET", f"/{self.base}/{table_id}", query=[("pageSize", 1)]).get("records", [])

    def count(self, table_id: str, primary: str) -> int:
        total, offset = 0, None
        while True:
            query = [("pageSize", 100), ("fields[]", primary)]
            if offset:
                query.append(("offset", offset))
            page = self.request("GET", f"/{self.base}/{table_id}", query=query)
            total += len(page.get("records", []))
            offset = page.get("offset")
            if not offset:
                return total

    def all_records(self, table_id: str) -> list[dict]:
        rows, offset = [], None
        while True:
            query = [("pageSize", 100)] + ([("offset", offset)] if offset else [])
            page = self.request("GET", f"/{self.base}/{table_id}", query=query)
            rows += page.get("records", [])
            offset = page.get("offset")
            if not offset:
                return rows

    def delete_records(self, table_id: str, ids: list[str]) -> int:
        deleted = 0
        for i in range(0, len(ids), BATCH):
            query = [("records[]", rid) for rid in ids[i : i + BATCH]]
            res = self.request("DELETE", f"/{self.base}/{table_id}", query=query)
            deleted += sum(1 for r in res.get("records", []) if r.get("deleted"))
        return deleted

    def create_records(self, table_id: str, records: list[dict]) -> int:
        created = 0
        for i in range(0, len(records), BATCH):
            chunk = [{"fields": r} for r in records[i : i + BATCH]]
            res = self.request("POST", f"/{self.base}/{table_id}", {"records": chunk, "typecast": False})
            created += len(res.get("records", []))
        return created


# ---------- עזרים ----------

def field_payload(field: dict) -> dict:
    out = {"name": field["name"], "type": field["type"]}
    if field.get("description"):
        out["description"] = field["description"]
    if field["type"] == "createdTime":
        # Airtable דוחה options ביצירת createdTime דרך ה-API (נבדק 01.12.2026).
        # השדה נוצר בפורמט ברירת המחדל; את תצוגת התאריך אפשר לשנות בממשק.
        pass
    elif field.get("options"):
        out["options"] = field["options"]
    return out


def resolve_relative(value, ftype: str):
    """'@today', '@today-3', '@today+2' → תאריך יחסי ליום ההרצה."""
    if not (isinstance(value, str) and value.startswith("@today")):
        return value
    rest = value[len("@today"):]
    days = int(rest) if rest else 0
    now = dt.datetime.now().astimezone()
    day = now.date() + dt.timedelta(days=days)
    if ftype == "date":
        return day.isoformat()
    moment = dt.datetime.combine(day, dt.time(10, 0), tzinfo=now.tzinfo)
    return moment.isoformat()


def by_name(items: list[dict]) -> dict[str, dict]:
    return {i["name"].lower(): i for i in items}


def primary_name(table: dict) -> str:
    pid = table.get("primaryFieldId")
    for f in table["fields"]:
        if f["id"] == pid:
            return f["name"]
    return table["fields"][0]["name"]


def fail(msg: str, code: int = 1):
    print(f"❌ {msg}")
    sys.exit(code)


BASE_NAME = "AI-ERP"


def pick_base(bases: list[dict]) -> dict | None:
    """בוחר את הבסיס מתוך הבסיסים שהמפתח רואה: קודם לפי השם AI-ERP, אחרת אם יש רק אחד."""
    named = [b for b in bases if b.get("name", "").strip().lower() == BASE_NAME.lower()]
    if len(named) == 1:
        return named[0]
    if not named and len(bases) == 1:
        return bases[0]
    return None


def save_base_id(path: Path, base_id: str) -> None:
    """כותב את ה-Base ID ל-.env רק אם השורה ריקה. שאר הקובץ (כולל המפתח) נשאר כמו שהוא."""
    text = path.read_text(encoding="utf-8-sig")
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if line.strip() == "AIRTABLE_BASE_ID=":
            lines[i] = f"AIRTABLE_BASE_ID={base_id}"
            break
    else:
        return
    with open(path, "w", encoding="utf-8", newline="") as fh:
        fh.write("\n".join(lines) + "\n")


def discover_base(at: Airtable) -> str:
    bases, offset = [], None
    while True:
        page = at.request("GET", "/meta/bases", query=[("offset", offset)] if offset else None)
        bases += page.get("bases", [])
        offset = page.get("offset")
        if not offset:
            break
    chosen = pick_base(bases)
    if not chosen:
        names = ", ".join(b.get("name", "?") for b in bases) or "אף בסיס"
        fail(f"לא הצלחתי לבחור בסיס. המפתח רואה: {names}. צור בסיס בשם {BASE_NAME} והוסף אותו ל-Access של המפתח.", 2)
    print(f"   🔗 נמצא הבסיס \"{chosen.get('name')}\" ({chosen['id']}). שמרתי את ה-ID ב-.env.")
    save_base_id(ENV_PATH, chosen["id"])
    return chosen["id"]


def connect() -> Airtable:
    env = load_env(ENV_PATH)
    token, base = env.get("AIRTABLE_PAT", ""), env.get("AIRTABLE_BASE_ID", "")
    if not token:
        fail("חסר AIRTABLE_PAT בקובץ .env", 2)
    if not token.startswith("pat"):
        fail("AIRTABLE_PAT לא נראה כמו Personal Access Token (אמור להתחיל ב-pat)", 2)
    if base and not (base.startswith("app") and len(base) == 17):
        fail("AIRTABLE_BASE_ID צריך להיות 17 תווים שמתחילים ב-app (או להשאיר ריק ואמצא לבד)", 2)
    at = Airtable(token, base)
    if not base:
        try:
            at.base = discover_base(at)
        except ApiError as e:
            fail(f"המפתח לא התקבל ({e.status} {e.kind}). ייתכן שהוא הועתק חלקית או בוטל.")
    return at


# ---------- פעולות ----------

def check(at: Airtable, schema: dict) -> bool:
    print("🔎 בדיקת מפתח והרשאות")
    try:
        who = at.whoami()
    except ApiError as e:
        fail(f"המפתח לא התקבל ({e.status} {e.kind}). ייתכן שהוא הועתק חלקית או בוטל.")
    if "scopes" in who:  # Airtable מחזיר scopes רק למפתחות OAuth
        scopes = set(who["scopes"])
        missing = REQUIRED_SCOPES - scopes
        print(f"   הרשאות קיימות: {', '.join(sorted(scopes & REQUIRED_SCOPES)) or 'אין'}")
        if missing:
            print(f"   ❌ חסרות הרשאות: {', '.join(sorted(missing))}")
    else:
        missing = set()
        print("   ℹ️  במפתח אישי Airtable לא מחזיר רשימת הרשאות. הן נבדקות בפועל: קריאה עכשיו, כתיבה בהקמה.")
    try:
        tables = at.tables()
    except ApiError as e:
        if e.status in (401, 403, 404):
            fail("אין גישה לבסיס. בדוק שה-Base ID נכון ושהבסיס נוסף ל-Access של המפתח.")
        raise
    print(f"   ✅ יש גישה לבסיס. טבלאות קיימות: {', '.join(t['name'] for t in tables) or 'אין'}")
    plan(schema, tables)
    return not missing


def plan(schema: dict, tables: list[dict]) -> list[tuple]:
    existing = by_name(tables)
    actions: list[tuple] = []
    for spec in schema["tables"]:
        current = existing.get(spec["name"].lower())
        if not current:
            actions.append(("table", spec["name"], len(spec["fields"])))
            continue
        fields = by_name(current["fields"])
        for f in spec["fields"]:
            have = fields.get(f["name"].lower())
            if not have:
                actions.append(("field", spec["name"], f["name"]))
            elif have["type"] != f["type"]:
                actions.append(("mismatch", spec["name"], f"{f['name']}: קיים {have['type']}, נדרש {f['type']}"))
    extra = [t["name"] for t in tables if t["name"].lower() not in {s["name"].lower() for s in schema["tables"]}]
    print("📋 תוכנית:")
    if not actions:
        print("   אין מה ליצור. המבנה תואם.")
    for kind, table, detail in actions:
        if kind == "table":
            print(f"   ➕ טבלה חדשה {table} ({detail} שדות)")
        elif kind == "field":
            print(f"   ➕ שדה חדש {table}.{detail}")
        else:
            print(f"   ⚠️  סוג שדה שונה ב-{table}: {detail} (לא משנים אוטומטית)")
    if extra:
        print(f"   ℹ️  טבלאות שלא בסכמה (לא נוגעים בהן): {', '.join(extra)}")
    return actions


def apply_schema(at: Airtable, schema: dict) -> list[str]:
    print("🏗️  יצירת מבנה")
    manual: list[str] = []
    for spec in schema["tables"]:
        existing = by_name(at.tables())
        current = existing.get(spec["name"].lower())
        if not current:
            writable = [field_payload(f) for f in spec["fields"] if f["type"] not in COMPUTED_TYPES]
            body = {"name": spec["name"], "fields": writable}
            if spec.get("description"):
                body["description"] = spec["description"]
            current = at.create_table(body)
            print(f"   ✅ נוצרה טבלה {spec['name']}")
        have = by_name(current["fields"])
        for f in spec["fields"]:
            if f["name"].lower() in have:
                continue
            try:
                at.create_field(current["id"], field_payload(f))
                print(f"   ✅ נוסף שדה {spec['name']}.{f['name']} ({f['type']})")
            except ApiError as e:
                manual.append(f"{spec['name']}.{f['name']} ({f['type']})")
                print(f"   ⚠️  לא נוצר {spec['name']}.{f['name']}: {e.kind} {e.message}")
    if manual:
        print("✋ שדות שצריך להוסיף ידנית ב-Airtable:")
        for m in manual:
            print(f"   - {m}")
    return manual


def seed(at: Airtable, schema: dict, data: dict) -> dict[str, str]:
    print("🌱 מילוי נתוני דוגמה")
    tables = by_name(at.tables())
    types = {t["name"]: {f["name"]: f["type"] for f in t["fields"]} for t in schema["tables"]}
    result: dict[str, str] = {}
    for name in data["order"]:
        current = tables.get(name.lower())
        if not current:
            result[name] = "חסרה טבלה"
            print(f"   ❌ {name}: הטבלה לא קיימת. הרץ קודם schema")
            continue
        if at.first_record(current["id"]):
            result[name] = "דולג (יש נתונים)"
            print(f"   ⏭️  {name}: כבר יש בה רשומות. לא נוגעים")
            continue
        rows = [{k: resolve_relative(v, types[name].get(k, "")) for k, v in r.items()} for r in data[name]]
        n = at.create_records(current["id"], rows)
        result[name] = f"נוצרו {n}"
        print(f"   ✅ {name}: נוצרו {n} רשומות")
    return result


def backup(at: Airtable) -> Path:
    """קריאה בלבד: כל הרשומות של כל הטבלאות לקובץ JSON אחד ב-backups/ (מחוץ לגיט)."""
    import hashlib
    from datetime import datetime
    print("💾 גיבוי Airtable")
    out = {"takenAt": datetime.now().astimezone().isoformat(timespec="seconds"), "tables": {}}
    for t in at.tables():
        rows = at.all_records(t["id"])
        out["tables"][t["name"]] = rows
        print(f"   ✅ {t['name']}: {len(rows)} רשומות")
    body = json.dumps(out, ensure_ascii=False, indent=1)
    target = ROOT / "backups" / f"airtable-{datetime.now():%Y-%m-%d-%H%M}.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(body, encoding="utf-8")
    digest = hashlib.sha256(body.encode("utf-8")).hexdigest()
    print(f"   📄 {target.relative_to(ROOT).as_posix()} · SHA-256 {digest[:16]}…")
    return target


# טבלאות שמתרוקנות ב-reset. Customers נשארת: 12 הלקוחות כבר זהים לחנות, ו-seed מדלג על טבלה שיש בה נתונים
RESET_TABLES = ["Products", "Orders", "Invoices", "ErrorLog", "Leads", "Tasks"]


def reset_plan(at: Airtable, data: dict) -> list[dict]:
    """קריאה בלבד: כמה רשומות יימחקו וכמה ייווצרו מ-seed.json בכל טבלה."""
    tables = by_name(at.tables())
    rows: list[dict] = []
    print("🧹 תוכנית התחלה מאפס")
    for name in RESET_TABLES + ["Customers"]:
        current = tables.get(name.lower())
        have = at.count(current["id"], primary_name(current)) if current else 0
        wipe = name in RESET_TABLES
        create = len(data.get(name, [])) if (wipe or have == 0) and name in data.get("order", []) else 0
        rows.append({"name": name, "id": current["id"] if current else None, "delete": have if wipe else 0, "create": create})
        if not current:
            print(f"   ➕ {name}: אין טבלה. תיווצר ב-schema · ייווצרו {create}")
        elif wipe:
            print(f"   🗑️  {name}: יימחקו {have} · ייווצרו {create}")
        else:
            print(f"   🔒 {name}: נשארת ({have} רשומות) · ייווצרו {create}")
    total = sum(r["delete"] for r in rows)
    print(f"   סה\"כ: יימחקו {total} רשומות, ייווצרו {sum(r['create'] for r in rows)}. לפני מחיקה נשמר גיבוי ב-backups/.")
    return rows


def reset(at: Airtable, schema: dict, data: dict, confirmed: bool) -> bool:
    rows = reset_plan(at, data)
    if not confirmed:
        print("ℹ️  הרצה יבשה. שום דבר לא נמחק. להתחלה מאפס: python scripts/airtable_setup.py reset --yes")
        return True
    target = backup(at)
    saved = json.loads(target.read_text(encoding="utf-8"))["tables"]
    for r in rows:
        if r["delete"] and len(saved.get(r["name"], [])) < r["delete"]:
            fail(f"הגיבוי של {r['name']} חלקי. עוצרים לפני מחיקה.")
    print("🗑️  מחיקת רשומות")
    for r in rows:
        if not r["delete"]:
            continue
        ids = [rec["id"] for rec in at.all_records(r["id"])]
        n = at.delete_records(r["id"], ids)
        print(f"   ✅ {r['name']}: נמחקו {n}")
        if at.first_record(r["id"]):
            fail(f"ב-{r['name']} נשארו רשומות אחרי המחיקה. עוצרים לפני seed. הגיבוי: {target.relative_to(ROOT).as_posix()}")
    apply_schema(at, schema)
    seed(at, schema, data)
    return verify(at, schema)


def verify(at: Airtable, schema: dict) -> bool:
    print("🧪 בדיקה מול הסכמה")
    tables = by_name(at.tables())
    ok = True
    report = {"checkedAt": dt.datetime.now().astimezone().isoformat(timespec="seconds"), "tables": {}}
    for spec in schema["tables"]:
        current = tables.get(spec["name"].lower())
        if not current:
            ok = False
            print(f"   ❌ {spec['name']}: חסרה")
            report["tables"][spec["name"]] = {"exists": False}
            continue
        have = by_name(current["fields"])
        missing = [f["name"] for f in spec["fields"] if f["name"].lower() not in have]
        wrong = [
            f"{f['name']}={have[f['name'].lower()]['type']}"
            for f in spec["fields"]
            if f["name"].lower() in have and have[f["name"].lower()]["type"] != f["type"]
        ]
        primary = primary_name(current)
        primary_ok = primary == spec["fields"][0]["name"]
        count = at.count(current["id"], primary)
        status = "✅" if not missing and not wrong and primary_ok else "❌"
        ok &= status == "✅"
        extra = f" · חסרים: {', '.join(missing)}" if missing else ""
        extra += f" · סוג שגוי: {', '.join(wrong)}" if wrong else ""
        extra += "" if primary_ok else f" · שדה ראשי: {primary}"
        print(f"   {status} {spec['name']}: {len(spec['fields']) - len(missing)}/{len(spec['fields'])} שדות · {count} רשומות{extra}")
        report["tables"][spec["name"]] = {
            "exists": True, "records": count, "missingFields": missing, "wrongTypes": wrong, "primaryOk": primary_ok,
        }
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"   דוח נשמר: {REPORT_PATH.relative_to(ROOT)}")
    return ok


TYPE_LABELS = {
    "singleLineText": "טקסט", "multilineText": "טקסט ארוך", "email": "מייל", "url": "קישור",
    "phoneNumber": "טלפון", "number": "מספר", "currency": "כסף ₪", "percent": "אחוז",
    "checkbox": "תיבת סימון", "date": "תאריך", "dateTime": "תאריך ושעה", "createdTime": "Created time",
}


def write_docs(schema: dict) -> Path:
    """יוצר את docs/schema.md מתוך schema.json, כדי שהתיעוד לא ייפרד מהקוד."""
    lines = [
        "# סכמת הנתונים (Airtable)",
        "",
        "> הקובץ נוצר אוטומטית מ-`airtable/schema.json` בפקודה `python scripts/airtable_setup.py docs`. לא עורכים אותו ידנית.",
        "",
        "## כללים",
        "",
    ]
    lines += [f"- {v}" for v in schema["conventions"].values()]
    lines += ["", "## הטבלאות", "", "| טבלה | שדות | תפקיד |", "|---|---|---|"]
    lines += [f"| [{t['name']}](#{t['name'].lower()}) | {len(t['fields'])} | {t['description']} |" for t in schema["tables"]]
    for t in schema["tables"]:
        lines += ["", f"## {t['name']}", "", t["description"], "", "| שדה | סוג | נדרש במסמך | הסבר |", "|---|---|---|---|"]
        for i, f in enumerate(t["fields"]):
            name = f"**{f['name']}** (ראשי)" if i == 0 else f["name"]
            lines.append(f"| {name} | {TYPE_LABELS.get(f['type'], f['type'])} | {'✓' if f.get('doc') else ''} | {f.get('description', '')} |")
    out = ROOT / "docs" / "schema.md"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out


def main() -> int:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    if cmd not in {"check", "schema", "seed", "verify", "all", "docs", "backup", "reset"}:
        print(__doc__)
        return 2
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    if cmd == "docs":
        print(f"📝 נוצר {write_docs(schema).relative_to(ROOT)}")
        return 0
    at = connect()
    try:
        if cmd == "check":
            return 0 if check(at, schema) else 1
        if cmd == "backup":
            backup(at)
            return 0
        if not check(at, schema):
            return 1
        if cmd == "reset":
            data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
            return 0 if reset(at, schema, data, confirmed="--yes" in sys.argv[2:]) else 1
        if cmd in ("schema", "all"):
            apply_schema(at, schema)
        if cmd in ("seed", "all"):
            seed(at, schema, json.loads(SEED_PATH.read_text(encoding="utf-8")))
        if cmd in ("verify", "all"):
            return 0 if verify(at, schema) else 1
        return 0
    except ApiError as e:
        fail(f"Airtable החזיר שגיאה: {e.status} {e.kind} {e.message}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
