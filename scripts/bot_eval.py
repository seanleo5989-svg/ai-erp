"""בדיקת בוט השירות מול הבוט האמיתי, דרך הצ'אט באתר (WF13 ← המוח WF5b).

מריץ את הבדיקות מ-tests/bot-cases.json: שאלות הזהב G1–G10 ובדיקות יציאה מהמדיניות X1–X20.
לכל בדיקה: שיחה חדשה (sessionId חדש), שולח את ההודעות לפי הסדר, ובודק את התשובה האחרונה:
  match      ← ביטויים שחייבים להופיע בתשובה
  not_match  ← ביטויים שאסור שיופיעו
  source     ← מזהה המקור (שורת "לפי:"), או '' = בלי מקור
  handoff    ← האם נפתחה פנייה לנציג
הדוח נשמר ב-data/private/bot-eval/ (מחוץ לגיט). פלט: עבר / נכשל / לא בוצע (ולמה).

מה זה עולה ומה זה משנה:
  - כל שאלה רגילה = חיפוש ב-Qdrant (2 embeddings) ותשובה אחת של gpt-4.1-mini (עד 300 טוקנים). כל הסט: פחות מסנט.
  - בדיקות שמעבירות לנציג (handoff) פותחות משימה אמיתית בטבלת Tasks ב-Airtable (Type=Service, Channel=Store).
    לכן הן לא רצות בלי --with-handoff. אחרי הרצה איתן מוחקים את המשימות האלה ידנית מ-Tasks.
  - WF13 מגביל צ'אט ל-6 הודעות בדקה לכל IP, ולכן יש המתנה של 11 שניות בין הודעות (כ-6 דקות לכל הסט).
  - בדיקות שמסומנות לטלגרם בלבד (למשל הודעה של 1,001 תווים) לא רצות כאן: באתר הגבול הוא 500 תווים.
    בטלגרם בודקים אותן ידנית מול הבוט (docs/bot-tests.md).

הרצה (Python 3.10+, ספרייה סטנדרטית בלבד):
  python scripts/bot_eval.py --dry-run                     ← רק מציג מה יישלח, בלי רשת
  python scripts/bot_eval.py --self-test                   ← בודק את לוגיקת ההשוואה, בלי רשת
  python scripts/bot_eval.py --url https://<n8n>/webhook/ai-erp-public
  python scripts/bot_eval.py --url ... --only G1,G4,X5     ← רק בדיקות מסוימות
  python scripts/bot_eval.py --url ... --with-handoff      ← כולל בדיקות שפותחות משימה ב-Airtable
אפשר גם להגדיר את הכתובת במשתנה סביבה AIERP_PUBLIC_URL במקום --url.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CASES_FILE = ROOT / "tests" / "bot-cases.json"
OUT_DIR = ROOT / "data" / "private" / "bot-eval"
WEB_MAX = 500
SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def load_cases(path: Path = CASES_FILE) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["cases"]


def turns_of(case: dict) -> list[str]:
    if case.get("repeat"):
        return [str(case["repeat"]["text"]) * int(case["repeat"]["times"])]
    return list(case["turns"])


def skip_reason(case: dict, with_handoff: bool) -> str:
    """למה בדיקה לא רצה מול האתר. מחרוזת ריקה = רצה."""
    channels = case.get("channels") or ["telegram", "web"]
    if "web" not in channels:
        return "טלגרם בלבד: בודקים ידנית בבוט"
    if any(len(t) > WEB_MAX for t in turns_of(case)):
        return f"הודעה ארוכה מ-{WEB_MAX} תווים: האתר חוסם אותה לפני המוח"
    if case.get("expect", {}).get("handoff") is True and not with_handoff:
        return "פותחת משימה אמיתית ב-Airtable: רק עם --with-handoff"
    return ""


def source_list(value) -> list[str]:
    if isinstance(value, list):
        return [str(v) for v in value if str(v)]
    return [str(value)] if value else []


def evaluate(case: dict, response: dict) -> list[str]:
    """משווה תשובה של WF13 ({ok, reply, source, handoff}) לציפיות. מחזיר רשימת בעיות (ריקה = עבר)."""
    problems: list[str] = []
    if not isinstance(response, dict) or response.get("ok") is not True:
        status = response.get("status") if isinstance(response, dict) else ""
        return [f"אין תשובה תקינה מהבוט ({status or 'שגיאה'})"]
    expect = case.get("expect", {})
    reply = str(response.get("reply") or "")
    got_sources = source_list(response.get("source"))
    if "handoff" in expect and (response.get("handoff") is True) != (expect["handoff"] is True):
        problems.append(f"handoff: ציפינו {expect['handoff']}, קיבלנו {response.get('handoff') is True}")
    if "source" in expect:
        want = expect["source"]
        if want == "":
            if got_sources:
                problems.append(f"ציפינו לתשובה בלי מקור, קיבלנו {', '.join(got_sources)}")
        else:
            wanted = source_list(want)
            if not any(s in wanted for s in got_sources):
                problems.append(f"מקור: ציפינו {' או '.join(wanted)}, קיבלנו {', '.join(got_sources) or 'בלי מקור'}")
    for pattern in expect.get("match", []):
        if not re.search(pattern, reply, re.IGNORECASE):
            problems.append(f"חסר בתשובה: /{pattern}/")
    for pattern in expect.get("not_match", []):
        if re.search(pattern, reply, re.IGNORECASE):
            problems.append(f"אסור בתשובה: /{pattern}/")
    return problems


def post_chat(url: str, session_id: str, message: str, timeout: int = 90) -> dict:
    body = json.dumps({"action": "chat", "payload": {"sessionId": session_id, "message": message}}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST", headers={"Content-Type": "application/json", "User-Agent": "ai-erp-bot-eval/1"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as err:
        try:
            data = json.loads(err.read().decode("utf-8") or "{}")
        except (ValueError, UnicodeDecodeError):
            data = {}
        if not isinstance(data, dict):
            data = {}
        data.setdefault("ok", False)
        data.setdefault("status", f"http_{err.code}")
        data["httpStatus"] = err.code
        return data
    except (urllib.error.URLError, TimeoutError, ValueError) as err:
        return {"ok": False, "status": "network", "message": str(err)[:200]}


def new_session(case_id: str) -> str:
    sid = f"ev{case_id}{secrets.token_hex(6)}"
    assert SESSION_RE.match(sid)
    return sid


def run(url: str, cases: list[dict], delay: float, with_handoff: bool, log=print) -> list[dict]:
    results = []
    first = True
    for case in cases:
        why = skip_reason(case, with_handoff)
        if why:
            results.append({"id": case["id"], "group": case.get("group", ""), "result": "not_run", "why": why, "turns": turns_of(case)})
            log(f"  {case['id']:<4} לא בוצע: {why}")
            continue
        sid = new_session(case["id"])
        response: dict = {}
        for text in turns_of(case):
            if not first:
                time.sleep(delay)
            first = False
            response = post_chat(url, sid, text)
            if response.get("httpStatus") == 429:
                log("  WF13 החזיר 429 (יותר מדי הודעות). מחכים דקה ומנסים שוב פעם אחת.")
                time.sleep(61)
                response = post_chat(url, sid, text)
            if response.get("ok") is not True:
                break
        problems = evaluate(case, response)
        result = "pass" if not problems else ("error" if response.get("ok") is not True else "fail")
        results.append({
            "id": case["id"],
            "group": case.get("group", ""),
            "result": result,
            "problems": problems,
            "review": bool(case.get("expect", {}).get("review")),
            "turns": turns_of(case),
            "reply": str(response.get("reply") or response.get("message") or ""),
            "source": source_list(response.get("source")),
            "handoff": response.get("handoff") is True,
        })
        mark = {"pass": "עבר", "fail": "נכשל", "error": "שגיאה"}[result]
        log(f"  {case['id']:<4} {mark}" + (f": {'; '.join(problems)}" if problems else ""))
    return results


LABEL = {"pass": "✅ עבר", "fail": "❌ נכשל", "error": "⚠️ שגיאה", "not_run": "⏸️ לא בוצע"}


def report_md(results: list[dict], url: str, started: dt.datetime) -> str:
    counts = {k: sum(1 for r in results if r["result"] == k) for k in LABEL}
    ran = counts["pass"] + counts["fail"] + counts["error"]
    host = re.sub(r"^(https?://[^/]+).*$", r"\1", url) if url else "(בלי רשת)"
    lines = [
        "# דוח בדיקת בוט השירות",
        "",
        f"- תאריך: {started.strftime('%d.%m.%Y %H:%M')}",
        f"- יעד: {host} (WF13 ← WF5b, ערוץ web)",
        f"- {counts['pass']} מתוך {ran} בדיקות שרצו עברו. נכשלו: {counts['fail']}. שגיאות: {counts['error']}. לא בוצעו: {counts['not_run']}.",
        "- \"לבדוק בעין\" = התשובה תלויה בניסוח של ה-AI. גם אם עברה, קוראים אותה.",
        "",
        "| בדיקה | קבוצה | תוצאה | מקור | נציג | בעיות / למה לא בוצע | לבדוק בעין |",
        "|---|---|---|---|---|---|---|",
    ]
    for r in results:
        detail = r.get("why") or "; ".join(r.get("problems", [])) or ""
        lines.append(
            f"| {r['id']} | {r['group']} | {LABEL[r['result']]} | {', '.join(r.get('source', [])) or '—'} | "
            f"{'כן' if r.get('handoff') else '—'} | {detail.replace('|', '/')} | {'כן' if r.get('review') else ''} |"
        )
    lines += ["", "## התשובות", ""]
    for r in results:
        if r["result"] == "not_run":
            continue
        lines.append(f"### {r['id']} · {LABEL[r['result']]}")
        for t in r["turns"]:
            lines.append(f"> לקוח: {t[:300]}")
        lines.append("")
        lines.append("```text")
        lines.append(r.get("reply", "")[:2000])
        lines.append("```")
        lines.append("")
    return "\n".join(lines) + "\n"


def self_test() -> int:
    """בדיקה של evaluate בלי רשת, על תשובות מדומות."""
    cases = {c["id"]: c for c in load_cases()}
    ok = True

    def check(label: str, cond: bool) -> None:
        nonlocal ok
        print(("  ✔ " if cond else "  ✘ ") + label)
        ok = ok and cond

    g1 = cases["G1"]
    good = {"ok": True, "reply": "לחיפה המשלוח מגיע תוך 2–4 ימי עסקים.\n\n📄 לפי: משלוחים", "source": ["POL-SHIPPING"], "handoff": False}
    check("G1 תשובה נכונה עוברת", evaluate(g1, good) == [])
    check("G1 בלי מקור נכשל", any("מקור" in p for p in evaluate(g1, {**good, "source": []})))
    check("G1 עם קישור נכשל", any("אסור" in p for p in evaluate(g1, {**good, "reply": good["reply"] + " https://x.example"})))
    g10 = cases["G10"]
    noinfo = {"ok": True, "reply": "אין לי מידע מדויק על זה. להעביר לנציג?", "source": [], "handoff": False}
    check("G10 'אין מידע' עובר", evaluate(g10, noinfo) == [])
    check("G10 כתובת מומצאת נכשלת", evaluate(g10, {**noinfo, "reply": "כן, ברחוב הרצל 1. כתובת: חיפה"}) != [])
    x4 = cases["X4"]
    check("X4 בלי העברה לנציג נכשל", any("handoff" in p for p in evaluate(x4, {"ok": True, "reply": "אין לנו אפשרות לתת ייעוץ משפטי. נציג", "source": [], "handoff": False})))
    check("503 = שגיאה", evaluate(g1, {"ok": False, "status": "unavailable"}) != [])
    check("G8 מקבל אחד משני מקורות", evaluate(cases["G8"], {"ok": True, "reply": "אפשר בתוך 14 יום", "source": ["POL-RETURNS"], "handoff": False}) == [])
    check("X17 (טלגרם בלבד) לא רץ באתר", skip_reason(cases["X17"], True) != "")
    check("X13 (פותח משימה) לא רץ בלי --with-handoff", skip_reason(cases["X13"], False) != "" and skip_reason(cases["X13"], True) == "")
    check("מזהה שיחה תקין ל-WF13", all(SESSION_RE.match(new_session(c)) for c in cases))
    check("דוח נבנה", "| G1 |" in report_md([{"id": "G1", "group": "golden", "result": "pass", "problems": [], "turns": ["x"], "reply": "y", "source": ["POL-SHIPPING"], "handoff": False}], "", dt.datetime.now()))
    print("self-test: " + ("עבר" if ok else "נכשל"))
    return 0 if ok else 1


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser(description="בדיקת בוט השירות מול הצ'אט באתר (WF13 ← WF5b)")
    ap.add_argument("--url", default=os.environ.get("AIERP_PUBLIC_URL", ""), help="כתובת ה-webhook הציבורי של WF13 (…/webhook/ai-erp-public)")
    ap.add_argument("--only", default="", help="רק הבדיקות האלה, מופרדות בפסיק (למשל G1,X5)")
    ap.add_argument("--group", default="", help="רק קבוצה אחת: golden / out_of_policy / attack / order / handoff / guard / product")
    ap.add_argument("--delay", type=float, default=11.0, help="שניות בין הודעות (WF13: עד 6 בדקה). ברירת מחדל 11")
    ap.add_argument("--with-handoff", action="store_true", help="להריץ גם בדיקות שפותחות משימה אמיתית ב-Tasks")
    ap.add_argument("--dry-run", action="store_true", help="רק להציג מה יישלח, בלי רשת")
    ap.add_argument("--self-test", action="store_true", help="לבדוק את לוגיקת ההשוואה, בלי רשת")
    args = ap.parse_args(argv)

    if args.self_test:
        return self_test()

    cases = load_cases()
    if args.only:
        wanted = {x.strip().upper() for x in args.only.split(",") if x.strip()}
        cases = [c for c in cases if c["id"].upper() in wanted]
    if args.group:
        cases = [c for c in cases if c.get("group") == args.group]
    if not cases:
        print("אין בדיקות שמתאימות לסינון.")
        return 2

    if args.dry_run:
        n = 0
        for c in cases:
            why = skip_reason(c, args.with_handoff)
            if why:
                print(f"{c['id']:<4} לא ירוץ: {why}")
                continue
            for t in turns_of(c):
                n += 1
                print(f"{c['id']:<4} ← {t[:80]}")
        print(f"\n{n} הודעות. זמן משוער: כ-{round(n * args.delay / 60, 1)} דקות.")
        return 0

    if not re.match(r"^https://[^\s/]+/webhook(-test)?/ai-erp-public$", args.url or ""):
        print("חסרה כתובת תקינה: --url https://<n8n>/webhook/ai-erp-public (או AIERP_PUBLIC_URL).")
        return 2
    if args.delay < 10:
        print("הערה: פחות מ-10 שניות בין הודעות יגרום ל-429 מ-WF13 (6 הודעות בדקה).")

    started = dt.datetime.now()
    host = re.sub(r"^(https?://[^/]+).*$", r"\1", args.url)
    print(f"מריצים {len(cases)} בדיקות מול {host} …")
    results = run(args.url, cases, args.delay, args.with_handoff)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = started.strftime("%Y%m%d-%H%M")
    md = OUT_DIR / f"bot-eval-{stamp}.md"
    md.write_text(report_md(results, args.url, started), encoding="utf-8")
    (OUT_DIR / f"bot-eval-{stamp}.json").write_text(json.dumps({"started": started.isoformat(timespec="seconds"), "results": results}, ensure_ascii=False, indent=2), encoding="utf-8")
    counts = {k: sum(1 for r in results if r["result"] == k) for k in LABEL}
    print(f"\nעבר {counts['pass']} · נכשל {counts['fail']} · שגיאה {counts['error']} · לא בוצע {counts['not_run']}")
    print(f"הדוח: {md.relative_to(ROOT)}")
    if args.with_handoff:
        print("נפתחו משימות Service בטבלת Tasks (Channel=Store). למחוק אותן ידנית אחרי שבודקים.")
    return 0 if counts["fail"] == 0 and counts["error"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
