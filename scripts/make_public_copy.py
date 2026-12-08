#!/usr/bin/env python3
"""AI-ERP · עותק נקי לריפו הציבורי של ההגשה.

הרצה מתוך תיקיית ai-erp:
    python scripts/make_public_copy.py                 בונה עותק ובודק אותו (ברירת מחדל: ~/ai-erp-public-next, מחוץ ל-OneDrive)
    python scripts/make_public_copy.py --out DIR       תיקיית יעד אחרת (חייבת להיות מחוץ לריפו)
    python scripts/make_public_copy.py --init          וגם יוצר בעותק ריפו git חדש עם קומיט אחד. בלי remote ובלי push

למה עותק ולא הריפו הקיים:
    - בהיסטוריה הישנה של git יש מזהי Airtable אמיתיים. עותק חדש = קומיט אחד, בלי היסטוריה.
    - העותק נבנה מהקומיט האחרון (git archive HEAD), לא מהקבצים בתיקייה. מה שלא נשמר בקומיט לא עולה.
    - הריפו הציבורי מציג רק את המוצר: החנות, מערכת הצוות, התהליכים והתיעוד שלהם.
      מסמכי העבודה (סטטוס, בדיקות, תיעוד בנייה, עבודת הצוות עם Codex) נשארים בריפו המקומי (EXCLUDE).
    - קבצים תחת publish/ מחליפים בעותק את הקובץ באותו נתיב (README נקי, ארכיטקטורה, החלטות וכו').
      התיקייה publish/ עצמה לא עולה.
    - TRIM מסיר ממסמכים שעולים כמו שהם שורות וסעיפים של מצב עבודה. כלל שלא מצא את הטקסט שלו
      עוצר את הבנייה, כדי ששינוי במסמך המקור לא ידליף בשקט.
    - --force לא מוחק תיקייה עם ריפו שיש בו היסטוריה או remote (כמו העותק של הריפו הציבורי).
    - קובץ מ-REQUIRED שחסר בעותק עוצר את הבנייה.

הבדיקה עוצרת (קוד 1) אם בעותק נמצא: נתיב אישי, כתובת מייל אמיתית, כתובת ה-instance של n8n,
כתובת אשכול Qdrant, מזהה Airtable אמיתי, token של בוט טלגרם, מפתח API או סימון של מידע חסר ("חסר" בתוך סוגריים מרובעים כפולים). סריקת הסודות של
scripts/check_secrets.py רצה גם היא על העותק.
את הדחיפה ל-GitHub והפיכת הריפו לציבורי עושים רק באישור של שון.
"""

from __future__ import annotations

import argparse
import fnmatch
import io
import os
import re
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# מחוץ ל-OneDrive: הסנכרון נועל קבצים, ו-git לא אוהב תיקייה מסונכרנת
# תיקייה נפרדת מהעותק של הריפו הציבורי (~/ai-erp-public), כדי ש---force לא ימחק אותו
DEFAULT_OUT = Path.home() / "ai-erp-public-next"


def _force_remove(func, path, _exc):
    """קובצי האובייקטים של git הם לקריאה בלבד ב-Windows. מורידים את הסימון ומנסים שוב."""
    os.chmod(path, 0o700)
    func(path)

# קבצים פנימיים שלא עולים לריפו הציבורי (glob יחסי לשורש ai-erp)
EXCLUDE = [
    "docs/handoff/*",  # יומני משימות של Codex, עם נתיבים במחשב של שון
    "docs/tasks/*",
    "docs/TASKS.md",
    "scripts/team.py",  # כלי הצוות המקומי
    "scripts/codex_task.sh",
    "team.cmd",
    "00-פתיחת-החנות-וה-CRM.cmd",  # קיצור הפעלה ב-Windows לשון. בריפו הציבורי: python scripts/serve_local.py
    "docs/lecture-notes.md",  # ציטוטי מרצה. כבר ב-.gitignore, כאן ליתר ביטחון
    # מסמכי עבודה: מצב, בדיקות והרצות, תיעוד בנייה. נשארים בריפו המקומי ובמדריך הפרטי
    "STATUS.md",
    "AGENTS.md",
    "app/DESIGN.md",
    "docs/brief.md",
    "docs/edge-cases.md",
    "docs/front-guide.md",
    "docs/bot-tests.md",
    "docs/qa-report.md",
    "docs/system-check.md",
    "docs/system-map.md",
    "docs/workflow-inventory.md",
    "docs/image-prompts.md",
    "scripts/product_images.py",
    "config/submission.json",
    "scripts/check_submission.py",
    "tests/test_check_submission.py",
    "publish/*",  # שכבת ההחלפה עצמה (OVERLAY_DIR)
    "config/*.local.json",
    "backups/*",
    "data/private/*",
    ".env",
    ".env.*",
]
KEEP = [".env.example"]

# קובץ ב-publish/<נתיב> מחליף בעותק את <נתיב> (או נוסף, אם אין כזה)
OVERLAY_DIR = "publish"

# קבצים שה-README מפנה אליהם. אם אחד מהם חסר בעותק, הבנייה נעצרת
REQUIRED = [
    "README.md",
    "docs/evaluation.md",
    "docs/api-contract.md",
    "docs/architecture.md",
    "docs/decisions.md",
    "docs/workflows.md",
    "docs/service-bot.md",
    "docs/manager-bot.md",
    "templates/README.md",
]

# ניקוי מסמכים שעולים כמו שהם. לכל קובץ רשימת פעולות, לפי הסדר:
#   ("intro", טקסט)        מחליף את מה שבין כותרת H1 לכותרת ## הראשונה
#   ("replace", ישן, חדש)  מחרוזת מדויקת
#   ("re", דפוס, חדש)      regex (MULTILINE)
#   ("drop_line", התחלה)   מוחק שורות שמתחילות בטקסט הזה
#   ("drop_section", כותרת) מוחק את הכותרת ואת כל מה שתחתיה עד כותרת באותה רמה או גבוהה ממנה
# פעולה שלא מצאה את הטקסט שלה עוצרת את הבנייה.
TRIM: dict[str, list[tuple[str, ...]]] = {
    "docs/service-bot.md": [
        ("intro", "בוט שירות הלקוחות של Shon Electronics. עונה בטלגרם ובצ'אט באתר, מתוך מדיניות החנות וקטלוג המוצרים, "
                  "ומציג הזמנה רק אחרי אימות. שלושה workflows ב-n8n:\n"
                  "- **WF5 · בוט שירות לקוחות בטלגרם:** הדלת מטלגרם.\n"
                  "- **WF5b · המוח של בוט השירות:** sub-workflow אחד לטלגרם ולאתר. כל ההחלטות נמצאות בו.\n"
                  "- **WF10 · אישור מנהל לפנייה לנציג:** בעל העסק עונה ללקוח מבוט המנהל, דרך טופס.\n"),
        ("replace", "הקוד ב-n8n נבדק כזהה לקבצים (סכום ביקורת של כל צומת Code, 06.12). הבנייה מחדש:", "הבנייה מחדש:"),
        ("replace", "זו תוספת על R37 (D-18 ב-docs/decisions.md, ממתינה לאישור של שון).", "(D-18 ב-[decisions.md](decisions.md))"),
        ("re", r"\*\*הוא נשמר רק בהרצות אמיתיות\*\*, לא בהרצת בדיקה מהעורך\..*$",
               "הוא נשמר רק כשה-workflow פעיל, לא בהרצת בדיקה מהעורך."),
        ("drop_line", "- **הספים כוילו מול 30 שאלות אמיתיות"),
        ("drop_line", "- **ענף התקלה ב-WF5 לא נבדק**"),
        ("replace", "חזרה ללקוח בטלגרם: WF10 (סעיף 4), עדיין לא מופעל.", "חזרה ללקוח בטלגרם: WF10 (סעיף 4)."),
        ("drop_line", "**מצב ב-08.12:** WF10 לא מפורסם"),
        ("drop_section", "## 7. מה צריך לפני הרצה אמיתית"),
        ("replace", "## 8. טקסטים להעתקה ל-BotFather", "## 7. טקסטים להעתקה ל-BotFather"),
        ("re", r"^\*\*`/setuserpic`\*\*:.*$", "**`/setuserpic`**: שולחים את תמונת הפרופיל של הבוט."),
    ],
    "docs/manager-bot.md": [
        ("intro", "בוט פרטי לבעל העסק: **WF9 · בוט מנהל בטלגרם**. נעול לבעלים, 8 דוחות ודוח יומי ב-19:00.\n"),
        ("re", r" העלות להודעה ב-WF9 עוד לא נמדדה\..*$", ""),
        ("replace", "- **רץ רק כש-WF9 מפורסם.** כל עוד הוא לא מפורסם, אין דוח יומי.", "- הדוח היומי רץ כש-WF9 פעיל ב-n8n."),
        ("drop_section", "## 7. לפני פרסום"),
        ("replace", "## 8. טקסטים להעתקה ל-BotFather", "## 7. טקסטים להעתקה ל-BotFather"),
        ("drop_section", "## 9. בדיקות"),
        ("replace", "## 10. קבצים", "## 8. קבצים"),
    ],
    "docs/rag/07-hours-contact.md": [
        ("re", r"^source: .*$", "source: עמוד יצירת הקשר בחנות, app/store/store.js (צור קשר, אזור אישי)"),
    ],
    ".gitignore": [
        ("re", r"^# הערות פרטיות מהמפגשים.*\ndocs/lecture-notes\.md\n\n?", ""),
        ("re", r"^# הגדרות מקומיות של המחשב של שון.*$", "# הגדרות מקומיות (מזהי החשבון ב-n8n)"),
        ("re", r"^# פלט בנייה עם מזהי החשבון.*$", "# פלט בנייה עם מזהי החשבון. התבנית בגיט, והפלט נבנה מקומית (scripts/build_wf*.py)"),
    ],
}

# דפוסים שאסור שיופיעו בעותק. כל אחד: (שם, regex)
LEAKS = [
    # שם המשתמש במחשב נלקח בזמן ריצה, כדי שהוא לא יופיע בקוד עצמו
    ("נתיב אישי במחשב", re.compile(r"[A-Za-z]:\\Users\\|/Users/[a-z]|OneDrive[\\/]|\b" + re.escape(Path.home().name) + r"\b", re.I)),
    ("כתובת מייל אמיתית", re.compile(r"[A-Za-z0-9._%+-]+@(?:gmail|yahoo|hotmail|outlook|walla)\.(?:com|co\.il)", re.I)),
    ("ה-instance של n8n", re.compile(r"(?<![A-Za-z0-9-])[a-z0-9-]+\.app\.n8n\.cloud", re.I)),
    ("אשכול Qdrant", re.compile(r"(?<![A-Za-z0-9-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.cloud\.qdrant\.io", re.I)),
    ("מזהה Airtable אמיתי", re.compile(r"\b(?:app|tbl|fld|rec|viw)(?=[A-Za-z0-9]{14}\b)(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*[0-9])[A-Za-z0-9]{14}\b")),
    ("token של בוט טלגרם", re.compile(r"\b\d{8,10}:[A-Za-z0-9_-]{35}\b")),
    ("מפתח API", re.compile(r"\b(?:sk-[A-Za-z0-9_-]{20,}|pat[A-Za-z0-9]{14}\.[a-f0-9]{20,}|ghp_[A-Za-z0-9]{30,})")),
    # לא דליפה, אבל אסור בעותק: סימון של מידע שעוד חסר
    ("סימון של מידע חסר שלא הושלם", re.compile(r"\[\[חסר")),
]
# הבדיקות של הסורק עצמו מכילות דוגמאות בדויות של דליפות, בכוונה
SCAN_SKIP = {"tests/test_make_public_copy.py"}
# ממלאי מקום שמותר שיופיעו (החלק הראשון של הכתובת)
# כתובות בדויות שמופיעות בבדיקות (tests/api-client.test.js, tests/test_system_check.py). לא instance אמיתי
PLACEHOLDER_HOSTS = {"your-n8n-instance", "xxx", "xxxx", "your-cluster", "example-cluster", "example", "example-shop", "demo", "demo-shop"}
# כתובת השרת של החנות ציבורית בכוונה (D-21), ומותרת רק בקובץ ההגדרות של האתר. בכל קובץ אחר היא עדיין נחסמת
PUBLIC_ON_PURPOSE = {("app/shared/js/api-config.js", "ה-instance של n8n")}
TEXT_SUFFIXES = {".md", ".js", ".json", ".py", ".html", ".css", ".txt", ".cmd", ".sh", ".svg", ".yml", ".yaml", ".example", ".vtt", ""}


def excluded(path: str) -> bool:
    if path in KEEP:
        return False
    return any(fnmatch.fnmatch(path, pat) for pat in EXCLUDE)


def _drop_section(text: str, heading: str) -> str:
    """מוחק כותרת Markdown ואת התוכן שלה, עד הכותרת הבאה ברמה שלה או גבוהה ממנה (לא בתוך בלוק קוד)."""
    lines = text.split("\n")
    try:
        start = lines.index(heading)
    except ValueError:
        raise ValueError("לא נמצאה הכותרת: " + heading) from None
    level = len(heading) - len(heading.lstrip("#"))
    end, fence = len(lines), False
    for i in range(start + 1, len(lines)):
        line = lines[i]
        if line.startswith("```"):
            fence = not fence
            continue
        if not fence and line.startswith("#"):
            hashes = len(line) - len(line.lstrip("#"))
            if hashes <= level and line[hashes:hashes + 1] == " ":
                end = i
                break
    return "\n".join(lines[:start] + lines[end:])


def apply_trim(path: str, text: str) -> str:
    """מפעיל את כללי TRIM של הקובץ. כלל שלא מצא את הטקסט שלו זורק ValueError."""
    rules = TRIM.get(path)
    if not rules:
        return text
    crlf = "\r\n" in text
    text = text.replace("\r\n", "\n")
    for rule in rules:
        kind = rule[0]
        if kind == "intro":
            new, n = re.subn(r"\A(# [^\n]*\n\n).*?(?=^## )", lambda m: m.group(1) + rule[1] + "\n", text, count=1, flags=re.S | re.M)
        elif kind == "replace":
            n = text.count(rule[1])
            new = text.replace(rule[1], rule[2])
        elif kind == "re":
            new, n = re.subn(rule[1], rule[2], text, flags=re.M)
        elif kind == "drop_line":
            kept = [ln for ln in text.split("\n") if not ln.startswith(rule[1])]
            n = text.count("\n") + 1 - len(kept)
            new = "\n".join(kept)
        elif kind == "drop_section":
            new, n = _drop_section(text, rule[1]), 1
        else:
            raise ValueError("כלל לא מוכר: " + kind)
        if not n:
            raise ValueError(f"{path}: הכלל {rule[:2]} לא מצא את הטקסט שלו")
        text = new
    return text.replace("\n", "\r\n") if crlf else text


def scan_text(text: str) -> list[tuple[str, str]]:
    """מחזיר [(שם הדפוס, ההתאמה)] לכל דליפה בטקסט."""
    hits = []
    for name, rx in LEAKS:
        for m in rx.finditer(text):
            first = m.group(0).split(".")[0].lower()
            if first in PLACEHOLDER_HOSTS:
                continue
            hits.append((name, m.group(0)))
    return hits


def scan_dir(out: Path) -> list[tuple[str, int, str, str]]:
    found = []
    for p in sorted(out.rglob("*")):
        if not p.is_file() or ".git" in p.relative_to(out).parts:
            continue
        if p.suffix.lower() not in TEXT_SUFFIXES:
            continue
        try:
            lines = p.read_text(encoding="utf-8").splitlines()
        except UnicodeDecodeError:
            continue
        rel = p.relative_to(out).as_posix()
        if rel in SCAN_SKIP:
            continue
        for no, line in enumerate(lines, 1):
            for name, hit in scan_text(line):
                if (rel, name) in PUBLIC_ON_PURPOSE:
                    continue
                found.append((rel, no, name, hit))
    return found


def guard_existing_repo(out: Path) -> None:
    """לא מוחקים ריפו עם היסטוריה (למשל העותק של הריפו הציבורי). עותק שנבנה כאן מכיל לכל היותר קומיט אחד, בלי remote."""
    if not (out / ".git").exists():
        return
    count = subprocess.run(["git", "rev-list", "--count", "HEAD"], cwd=out, capture_output=True, text=True)
    commits = int(count.stdout.strip()) if count.returncode == 0 and count.stdout.strip().isdigit() else 0
    remotes = subprocess.run(["git", "remote"], cwd=out, capture_output=True, text=True).stdout.strip()
    if commits > 1 or remotes:
        raise SystemExit("❌ ב-" + str(out) + " יש ריפו עם היסטוריה (" + str(commits) + " קומיטים"
                         + (", remote" if remotes else "") + "). לא מוחקים אותו. בונים לתיקייה נפרדת: --out ~/ai-erp-public-next")


def build(out: Path, force: bool) -> list[str]:
    out = out.resolve()
    if out == ROOT or ROOT in out.parents:
        raise SystemExit("❌ תיקיית היעד חייבת להיות מחוץ לריפו: " + str(out))
    if out.exists() and any(out.iterdir()):
        if not force:
            raise SystemExit("❌ התיקייה " + str(out) + " לא ריקה. מוסיפים --force כדי לבנות אותה מחדש")
        guard_existing_repo(out)
        shutil.rmtree(out, onexc=_force_remove)
    out.mkdir(parents=True, exist_ok=True)
    raw = subprocess.run(["git", "archive", "--format=tar", "HEAD"], cwd=ROOT, capture_output=True, check=True).stdout
    files: dict[str, bytes] = {}
    overlay: dict[str, bytes] = {}
    skipped = []
    prefix = OVERLAY_DIR + "/"
    with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
        for member in tar.getmembers():
            if not member.isfile():
                continue
            data = tar.extractfile(member).read()
            if member.name.startswith(prefix):
                overlay[member.name[len(prefix):]] = data
                continue
            if excluded(member.name):
                skipped.append(member.name)
                continue
            files[member.name] = data
    replaced = sorted(p for p in overlay if p in files)
    files.update(overlay)
    for path in TRIM:
        if path not in files:
            raise SystemExit("❌ כלל TRIM לקובץ שלא נמצא בעותק: " + path)
        if path in overlay:
            raise SystemExit("❌ הקובץ גם ב-publish/ וגם ב-TRIM. בוחרים אחד: " + path)
        try:
            files[path] = apply_trim(path, files[path].decode("utf-8")).encode("utf-8")
        except ValueError as e:
            raise SystemExit("❌ " + str(e)) from None
    missing = [p for p in REQUIRED if p not in files]
    if missing:
        raise SystemExit("❌ חסרים בעותק קבצים שה-README מפנה אליהם: " + ", ".join(missing))
    for name, data in files.items():
        target = out / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    written = sorted(files)
    print(f"📦 נכתבו {len(written)} קבצים ל-{out}")
    print(f"🔁 הוחלפו מ-{OVERLAY_DIR}/: {len(replaced)} ({', '.join(replaced)}). נוספו: {len(overlay) - len(replaced)}")
    print(f"✂️  נוקו לפי TRIM: {', '.join(TRIM)}")
    print(f"🚫 לא נכנסו {len(skipped)} קבצים פנימיים: " + ", ".join(sorted(skipped)))
    return written


def git_init(out: Path) -> None:
    """ריפו ריק בעותק, כדי שסריקת הסודות תדע אילו קבצים git היה מעלה. בלי קומיט."""
    if not (out / ".git").exists():
        subprocess.run(["git", "init", "-q", "-b", "main"], cwd=out, check=True)


def commit_once(out: Path) -> None:
    has_head = subprocess.run(["git", "rev-parse", "--verify", "-q", "HEAD"], cwd=out, capture_output=True).returncode == 0
    if has_head:
        raise SystemExit("❌ כבר יש קומיט בעותק. בונים מחדש עם --force --init")
    subprocess.run(["git", "add", "-A"], cwd=out, check=True)
    subprocess.run(
        ["git", "commit", "-q", "-m", "AI-ERP · פרויקט גמר: Shon Electronics\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"],
        cwd=out,
        check=True,
    )
    print("✅ נוצר ריפו חדש עם קומיט אחד. אין remote. הדחיפה ל-GitHub רק באישור של שון")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--force", action="store_true", help="לבנות מחדש תיקייה קיימת")
    ap.add_argument("--init", action="store_true", help="ליצור בעותק ריפו git חדש עם קומיט אחד")
    args = ap.parse_args(argv)

    build(args.out, args.force)
    out = args.out.resolve()

    leaks = scan_dir(out)
    git_init(out)
    secrets_rc = subprocess.run([sys.executable, str(ROOT / "scripts" / "check_secrets.py"), str(out)], cwd=out).returncode

    if leaks:
        print(f"❌ נמצאו {len(leaks)} דליפות בעותק:")
        for rel, no, name, hit in leaks[:50]:
            print(f"   {rel}:{no} · {name} · {hit}")
        return 1
    if secrets_rc:
        print("❌ סריקת הסודות נכשלה על העותק")
        return 1
    print("✅ העותק נקי: אין נתיבים אישיים, מיילים, כתובות חשבון, מזהים אמיתיים, מפתחות או סימונים של מידע חסר")
    if args.init:
        commit_once(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
