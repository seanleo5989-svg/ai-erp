"""בונה את app/landing/proof.js: שכבת ההוכחות של עמוד "איך זה בנוי" (נפרד מהחנות).

כל מספר ומצב שמוצגים בעמוד נלקחים מכאן, ולא נכתבים ביד:
- מצב כל workflow: מהטבלה ב-docs/workflows.md (העמודה "מצב").
- בדיקות: מריץ בפועל את בדיקות Node ו-Python וסופר עבר/נכשל.
- מספר ההחלטות: שורות D-xx בטבלת docs/decisions.md.
- נתוני ההדגמה: ספירת רשומות ושלושה לידים בדויים מתוך airtable/seed.json.
- שם המותג: config/brand.json.

הרצה:  python scripts/build_proof.py          (מריץ גם את הבדיקות)
        python scripts/build_proof.py --skip-tests   (בלי בדיקות, משאיר "לא הורץ")
"""
from __future__ import annotations

import io
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "landing" / "proof.js"

STAGE_TITLES = {
    "2": "מסמכי מס",
    "3": "לידים ומכירות",
    "4": "ידע וסוכנים (RAG)",
    "5": "אפליקציה",
}


def now_il() -> datetime:
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("Asia/Jerusalem"))
    except Exception:  # אין tzdata במחשב: שעון המחשב (שון בישראל)
        return datetime.now()


def read(rel: str) -> str:
    return io.open(ROOT / rel, encoding="utf-8").read()


def status_kind(text: str) -> str:
    t = text.strip()
    if t.startswith("✅"):
        return "ok"
    if t.startswith("🟡"):
        return "partial"
    if t.startswith("מתוכנן"):
        return "planned"
    return "unknown"


def short_detail(text: str) -> str:
    """המשפט הראשון, ועוד סעיף "הרצה אמיתית" אם הוא מופיע בהמשך (כדי שלא ייעלם)."""
    t = re.sub(r"^[✅🟡⬜❓]\s*", "", text.strip())
    t = re.sub(r"`([^`]*)`", r"\1", t)
    first = re.split(r"(?<=[.])\s", t, maxsplit=1)[0].rstrip(".")
    real = re.search(r"הרצה אמיתית[^:]*:\s*[✅❌]?\s*[^,]*?(?=,|\.\s|\.?$)", t)
    if real and "הרצה אמיתית" not in first:
        clause = real.group(0)
        clause = re.sub(r"[✅❌]\s*", "", clause).strip().rstrip(",.")
        return f"{first} · {clause}"
    return first


def workflows() -> list[dict]:
    rows = []
    for line in read("docs/workflows.md").splitlines():
        if not line.startswith("| WF") or line.startswith("| WF |"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 6:
            continue
        code, name, _trigger, _what, stage, status = cells[:6]
        rows.append({
            "code": code,
            "name": name,
            "stage": stage,
            "stageTitle": STAGE_TITLES.get(stage, f"שלב {stage}"),
            "kind": status_kind(status),
            "detail": short_detail(status),
        })
    return rows


def decisions_count() -> int:
    return sum(1 for l in read("docs/decisions.md").splitlines() if re.match(r"^\| D-\d+", l))


def seed_info() -> dict:
    seed = json.loads(read("airtable/seed.json"))
    order = seed.get("order") or [k for k, v in seed.items() if isinstance(v, list)]
    tables = {k: len(seed[k]) for k in order if isinstance(seed.get(k), list)}
    leads = [
        {"name": l.get("Name", ""), "company": l.get("Company", ""), "status": l.get("Status", "")}
        for l in seed.get("Leads", [])[:3]
    ]
    return {"tables": tables, "records": sum(tables.values()), "sampleLeads": leads}


def run(cmd: list[str]) -> tuple[int, str]:
    p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return p.returncode, (p.stdout or "") + "\n" + (p.stderr or "")


def node_tests() -> dict:
    tests = sorted(str(p.relative_to(ROOT)).replace("\\", "/") for p in (ROOT / "tests").glob("*.test.js"))
    code, out = run(["node", "--test", "--test-isolation=none", "--test-reporter=tap", *tests])
    passed = re.search(r"^# pass (\d+)", out, re.M)
    failed = re.search(r"^# fail (\d+)", out, re.M)
    return {"suite": "Node", "pass": int(passed.group(1)) if passed else None,
            "fail": int(failed.group(1)) if failed else None, "exit": code}


def python_tests() -> dict:
    code, out = run([sys.executable, "-m", "unittest", "discover", "-s", "tests"])
    ran = re.search(r"Ran (\d+) tests?", out)
    total = int(ran.group(1)) if ran else None
    fails = 0
    m = re.search(r"FAILED \(([^)]*)\)", out)
    if m:
        fails = sum(int(n) for n in re.findall(r"=(\d+)", m.group(1)))
    return {"suite": "Python", "pass": (total - fails) if total is not None else None,
            "fail": fails if total is not None else None, "exit": code}


def main() -> int:
    skip = "--skip-tests" in sys.argv
    stamp = now_il()
    tests = [] if skip else [node_tests(), python_tests()]
    brand = json.loads(read("config/brand.json"))
    data = {
        "about": "נוצר אוטומטית ע\"י scripts/build_proof.py. לא לערוך ביד.",
        "generatedAt": stamp.isoformat(timespec="minutes"),
        "generatedLabel": stamp.strftime("%d.%m.%Y %H:%M"),
        "brand": {"name": brand.get("brandName", ""), "tagline": brand.get("brandTagline", "")},
        "workflows": workflows(),
        "decisions": decisions_count(),
        "tests": tests,
        "testsRan": not skip,
        "seed": seed_info(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(data, ensure_ascii=False, indent=1)
    OUT.write_text("/* נוצר אוטומטית ע\"י scripts/build_proof.py */\nwindow.AIERP_PROOF = " + body + ";\n",
                   encoding="utf-8", newline="\n")
    kinds = {}
    for w in data["workflows"]:
        kinds[w["kind"]] = kinds.get(w["kind"], 0) + 1
    summary = ", ".join(f"{t['suite']} {t['pass']}/{(t['pass'] or 0) + (t['fail'] or 0)}" for t in tests) or "tests skipped"
    print(f"proof.js: {len(data['workflows'])} workflows {kinds}; {summary}; D-{data['decisions']}")
    bad = [t for t in tests if t["exit"] != 0 or t["pass"] is None]
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
