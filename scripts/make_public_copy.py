#!/usr/bin/env python3
"""AI-ERP · עותק נקי לריפו הציבורי של ההגשה.

הרצה מתוך תיקיית ai-erp:
    python scripts/make_public_copy.py                 בונה עותק ובודק אותו (ברירת מחדל: ~/ai-erp-public, מחוץ ל-OneDrive)
    python scripts/make_public_copy.py --out DIR       תיקיית יעד אחרת (חייבת להיות מחוץ לריפו)
    python scripts/make_public_copy.py --init          וגם יוצר בעותק ריפו git חדש עם קומיט אחד. בלי remote ובלי push

למה עותק ולא הריפו הקיים:
    - בהיסטוריה הישנה של git יש מזהי Airtable אמיתיים. עותק חדש = קומיט אחד, בלי היסטוריה.
    - העותק נבנה מהקומיט האחרון (git archive HEAD), לא מהקבצים בתיקייה. מה שלא נשמר בקומיט לא עולה.
    - קבצים פנימיים של עבודת הצוות עם Codex (יומני משימות עם נתיבים במחשב של שון) לא נכנסים.

הבדיקה עוצרת (קוד 1) אם בעותק נמצא: נתיב אישי, כתובת מייל אמיתית, כתובת ה-instance של n8n,
כתובת אשכול Qdrant, מזהה Airtable אמיתי, token של בוט טלגרם או מפתח API. סריקת הסודות של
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
DEFAULT_OUT = Path.home() / "ai-erp-public"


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
    "docs/lecture-notes.md",  # ציטוטי מרצה. כבר ב-.gitignore, כאן ליתר ביטחון
    "config/*.local.json",
    "backups/*",
    "data/private/*",
    ".env",
    ".env.*",
]
KEEP = [".env.example"]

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
]
# הבדיקות של הסורק עצמו מכילות דוגמאות בדויות של דליפות, בכוונה
SCAN_SKIP = {"tests/test_make_public_copy.py"}
# ממלאי מקום שמותר שיופיעו (החלק הראשון של הכתובת)
# כתובות בדויות שמופיעות בבדיקות (tests/api-client.test.js, tests/test_system_check.py). לא instance אמיתי
PLACEHOLDER_HOSTS = {"your-n8n-instance", "xxx", "xxxx", "your-cluster", "example-cluster", "example", "example-shop", "demo", "demo-shop"}
TEXT_SUFFIXES = {".md", ".js", ".json", ".py", ".html", ".css", ".txt", ".cmd", ".sh", ".svg", ".yml", ".yaml", ".example", ""}


def excluded(path: str) -> bool:
    if path in KEEP:
        return False
    return any(fnmatch.fnmatch(path, pat) for pat in EXCLUDE)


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
                found.append((rel, no, name, hit))
    return found


def build(out: Path, force: bool) -> list[str]:
    out = out.resolve()
    if out == ROOT or ROOT in out.parents:
        raise SystemExit("❌ תיקיית היעד חייבת להיות מחוץ לריפו: " + str(out))
    if out.exists() and any(out.iterdir()):
        if not force:
            raise SystemExit("❌ התיקייה " + str(out) + " לא ריקה. מוסיפים --force כדי לבנות אותה מחדש")
        shutil.rmtree(out, onexc=_force_remove)
    out.mkdir(parents=True, exist_ok=True)
    raw = subprocess.run(["git", "archive", "--format=tar", "HEAD"], cwd=ROOT, capture_output=True, check=True).stdout
    written, skipped = [], []
    with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
        for member in tar.getmembers():
            if not member.isfile():
                continue
            if excluded(member.name):
                skipped.append(member.name)
                continue
            target = out / member.name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(tar.extractfile(member).read())
            written.append(member.name)
    print(f"📦 נכתבו {len(written)} קבצים ל-{out}")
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
    print("✅ העותק נקי: אין נתיבים אישיים, מיילים, כתובות חשבון, מזהים אמיתיים או מפתחות")
    if args.init:
        commit_once(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
