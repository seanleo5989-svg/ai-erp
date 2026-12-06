#!/usr/bin/env python3
"""Check whether the repository contains the required submission artifacts."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime
import fnmatch
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any, Iterable


SCRIPT_DIR = Path(__file__).resolve().parent
if os.fspath(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, os.fspath(SCRIPT_DIR))

import check_secrets  # noqa: E402


@dataclass(frozen=True)
class CheckResult:
    requirement_id: str
    requirement: str
    status: str
    message: str
    action: str


REQUIREMENTS = {
    "R03": "README עם צילומי מסך של ה-workflows",
    "R03b": "README מזכיר כל workflow",
    "R04": "ה-workflows כקובצי JSON",
    "R04b": "JSON בלי נתונים מוצמדים",
    "R05": "תבניות חשבוניות",
    "R06": "מסמכי ה-RAG",
    "R07": "קישור לאפליקציה",
    "R08": "אין סודות",
    "R08b": "אין מזהים של החשבון",
    "R08c": "קבצים פרטיים לא בגיט",
}

IMAGE_RE = re.compile(
    r"!\[[^\]]*\]\(\s*(?:<(?P<angle>[^>]+)>|(?P<plain>[^)\s]+))"
)
URL_RE = re.compile(r"https://\S+")


def result(
    requirement_id: str, status: str, message: str, action: str
) -> CheckResult:
    return CheckResult(
        requirement_id,
        REQUIREMENTS[requirement_id],
        status,
        message,
        action,
    )


def load_config(root: Path) -> dict[str, Any]:
    path = root / "config" / "submission.json"
    with path.open("r", encoding="utf-8") as source:
        config = json.load(source)
    if not isinstance(config.get("workflows"), list):
        raise ValueError("workflows must be a list")
    identifiers = config.get("account_identifiers")
    if not isinstance(identifiers, dict):
        raise ValueError("account_identifiers must be an object")
    if not isinstance(identifiers.get("patterns"), list):
        raise ValueError("account identifier patterns must be a list")
    if not isinstance(identifiers.get("excluded_files"), list):
        raise ValueError("account identifier exclusions must be a list")
    return config


def read_readme(root: Path) -> tuple[str | None, str | None]:
    path = root / "README.md"
    try:
        return path.read_text(encoding="utf-8"), None
    except FileNotFoundError:
        return None, "README.md is missing"
    except OSError:
        return None, "README.md could not be read"


def image_targets(markdown: str) -> list[str]:
    return [
        match.group("angle") or match.group("plain")
        for match in IMAGE_RE.finditer(markdown)
    ]


def is_local_image(target: str) -> bool:
    lowered = target.lower()
    return not (
        lowered.startswith(("http://", "https://", "data:", "//", "#"))
    )


def normalized_target(target: str) -> str:
    return target.split("#", 1)[0].split("?", 1)[0].replace("\\", "/").lstrip("./")


def check_r03(root: Path, readme: str | None, readme_error: str | None) -> CheckResult:
    if readme is None:
        return result("R03", "FAIL", readme_error or "README.md is missing", "להוסיף README.md עם צילומי מסך מקומיים.")

    local_targets = [target for target in image_targets(readme) if is_local_image(target)]
    screenshots = [
        target
        for target in local_targets
        if normalized_target(target).startswith("docs/screenshots/")
    ]
    missing = [
        normalized_target(target)
        for target in local_targets
        if not (root / normalized_target(target)).is_file()
    ]
    problems = []
    if not screenshots:
        problems.append("no local docs/screenshots image")
    if missing:
        problems.append("missing image files: " + ", ".join(sorted(missing)))
    if problems:
        return result("R03", "FAIL", "; ".join(problems), "להוסיף צילום מסך מקומי ולוודא שכל התמונות המוזכרות קיימות.")
    return result("R03", "PASS", f"{len(local_targets)} local image(s) found", "לא נדרשת פעולה.")


def workflow_specs(config: dict[str, Any]) -> list[tuple[str, str]]:
    specs = []
    for item in config.get("workflows", []):
        if not isinstance(item, dict):
            raise ValueError("workflow entries must be objects")
        workflow_id = item.get("id")
        pattern = item.get("pattern")
        if not isinstance(workflow_id, str) or not isinstance(pattern, str):
            raise ValueError("workflow id and pattern must be strings")
        specs.append((workflow_id, pattern))
    return specs


def check_r03b(readme: str | None, specs: list[tuple[str, str]] | None) -> CheckResult:
    if readme is None:
        return result("R03b", "WARN", "README.md is unavailable", "להוסיף ל-README אזכור לכל workflow.")
    if specs is None:
        return result("R03b", "WARN", "submission configuration is unavailable", "לתקן את config/submission.json.")

    missing = []
    for workflow_id, _pattern in specs:
        identifier = re.compile(
            rf"(?<![A-Za-z0-9_-]){re.escape(workflow_id)}(?![A-Za-z0-9_-])"
        )
        if not identifier.search(readme):
            missing.append(workflow_id)
    if missing:
        return result("R03b", "WARN", "README missing: " + ", ".join(missing), "להזכיר ב-README את כל ה-workflows החסרים.")
    return result("R03b", "PASS", f"README mentions all {len(specs)} workflow(s)", "לא נדרשת פעולה.")


def workflow_matches(root: Path, workflow_id: str, pattern: str) -> list[Path]:
    boundary = re.compile(rf"^{re.escape(workflow_id)}(?:$|[^A-Za-z0-9])")
    return sorted(
        path
        for path in root.glob(pattern)
        if path.is_file() and boundary.match(path.stem)
    )


def inspect_workflows(
    root: Path, specs: list[tuple[str, str]] | None
) -> tuple[list[str], list[tuple[Path, dict[str, Any]]], list[str]]:
    if specs is None:
        return ["submission configuration is unavailable"], [], []

    problems: list[str] = []
    documents: list[tuple[Path, dict[str, Any]]] = []
    files: list[str] = []
    for workflow_id, pattern in specs:
        matches = workflow_matches(root, workflow_id, pattern)
        if not matches:
            problems.append(f"{pattern} missing")
            continue
        for path in matches:
            display_path = path.relative_to(root).as_posix()
            files.append(display_path)
            try:
                document = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                problems.append(f"{display_path} is not valid JSON")
                continue
            if not isinstance(document, dict):
                problems.append(f"{display_path} must contain a JSON object")
                continue
            if not isinstance(document.get("nodes"), list):
                problems.append(f"{display_path} nodes is not an array")
            if "connections" not in document:
                problems.append(f"{display_path} connections is missing")
            documents.append((path, document))
    return problems, documents, files


def check_r04(problems: list[str], files: list[str]) -> CheckResult:
    if problems:
        return result("R04", "FAIL", "; ".join(problems), "לייצא את קובצי ה-workflow החסרים ולתקן את מבנה ה-JSON.")
    return result("R04", "PASS", f"{len(files)} valid workflow JSON file(s)", "לא נדרשת פעולה.")


def check_r04b(
    documents: list[tuple[Path, dict[str, Any]]], config_available: bool, root: Path
) -> CheckResult:
    if not config_available:
        return result("R04b", "WARN", "submission configuration is unavailable", "לתקן את config/submission.json.")
    pinned = [
        path.relative_to(root).as_posix()
        for path, document in documents
        if document.get("pinData")
    ]
    if pinned:
        return result("R04b", "WARN", "non-empty pinData: " + ", ".join(pinned), "להסיר נתונים מוצמדים מקובצי ה-workflow.")
    return result("R04b", "PASS", "no non-empty pinData found", "לא נדרשת פעולה.")


def check_r05(root: Path) -> CheckResult:
    files = sorted((root / "templates").glob("*.html"))
    if not any(path.is_file() for path in files):
        return result("R05", "FAIL", "templates/*.html missing", "להוסיף לפחות תבנית HTML אחת ב-templates/.")
    return result("R05", "PASS", "invoice HTML template found", "לא נדרשת פעולה.")


def check_r06(root: Path) -> CheckResult:
    files = sorted((root / "docs" / "rag").glob("*.md"))
    if not any(path.is_file() and path.name.lower() != "readme.md" for path in files):
        return result("R06", "FAIL", "docs/rag/*.md missing", "להוסיף לפחות מסמך Markdown אחד ב-docs/rag/ (מלבד README).")
    return result("R06", "PASS", "RAG Markdown document found", "לא נדרשת פעולה.")


def check_r07(readme: str | None) -> CheckResult:
    if readme is not None and any(
        "אפליקציה" in line and URL_RE.search(line) for line in readme.splitlines()
    ):
        return result("R07", "PASS", "application HTTPS link found", "לא נדרשת פעולה.")
    return result("R07", "WARN", "README application HTTPS link missing", "להוסיף ל-README שורה עם המילה אפליקציה וקישור https://.")


def check_r08(root: Path) -> CheckResult:
    try:
        findings, errors = check_secrets.scan_repository(root)
    except RuntimeError:
        return result("R08", "FAIL", "secret scanner could not list Git candidates", "לתקן את מאגר Git ולהריץ שוב את סורק הסודות.")
    if findings or errors:
        details = []
        if findings:
            details.append(f"{len(findings)} secret finding(s)")
        if errors:
            details.append(f"{len(errors)} unreadable file(s)")
        return result("R08", "FAIL", "; ".join(details), "להריץ scripts/check_secrets.py ולהסיר את הממצאים לפני הגשה.")
    return result("R08", "PASS", "secret scan clean", "לא נדרשת פעולה.")


def path_is_excluded(display_path: str, patterns: Iterable[str]) -> bool:
    normalized = display_path.replace("\\", "/")
    return any(fnmatch.fnmatchcase(normalized, pattern) for pattern in patterns)


def scan_account_identifiers(
    root: Path, identifier_config: dict[str, Any]
) -> tuple[int, set[str], list[str]]:
    patterns = []
    for item in identifier_config.get("patterns", []):
        if not isinstance(item, dict) or not isinstance(item.get("regex"), str):
            raise ValueError("account identifier patterns must contain regex strings")
        patterns.append(re.compile(item["regex"]))
    exclusions = identifier_config.get("excluded_files", [])
    if not all(isinstance(item, str) for item in exclusions):
        raise ValueError("account identifier exclusions must be strings")
    ignore_placeholders = identifier_config.get(
        "ignore_repeated_char_placeholders", False
    )
    if not isinstance(ignore_placeholders, bool):
        raise ValueError("ignore_repeated_char_placeholders must be a boolean")

    count = 0
    affected_files: set[str] = set()
    errors: list[str] = []
    for path, display_path in check_secrets.git_upload_candidates(root):
        normalized = display_path.replace("\\", "/")
        if path_is_excluded(normalized, exclusions):
            continue
        if not path.exists() and not path.is_symlink():
            continue
        try:
            if path.is_symlink():
                text = os.readlink(path)
            else:
                if not path.is_file():
                    continue
                with path.open("rb") as source:
                    if b"\0" in source.read(8192):
                        continue
                text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            errors.append(normalized)
            continue
        matches = sum(
            1
            for pattern in patterns
            for match in pattern.finditer(text)
            if not (
                ignore_placeholders
                and re.fullmatch(r"(?:app|tbl)([A-Za-z0-9])\1{13}", match.group(0))
            )
        )
        if matches:
            count += matches
            affected_files.add(normalized)
    return count, affected_files, errors


def check_r08b(root: Path, config: dict[str, Any] | None) -> CheckResult:
    if config is None:
        return result("R08b", "WARN", "submission configuration is unavailable", "לתקן את config/submission.json.")
    try:
        count, files, errors = scan_account_identifiers(
            root, config["account_identifiers"]
        )
    except (KeyError, RuntimeError, ValueError, re.error):
        return result("R08b", "WARN", "account identifier scan could not run", "לתקן את הגדרות R08b ולהריץ שוב.")
    if count or errors:
        details = []
        if count:
            details.append(
                f"{count} account identifier(s) in: {', '.join(sorted(files))}"
            )
        if errors:
            details.append(f"{len(errors)} unreadable file(s)")
        return result("R08b", "WARN", "; ".join(details), "להסיר מזהי Airtable אמיתיים מהקבצים שגיט יעלה.")
    return result("R08b", "PASS", "no account identifiers found", "לא נדרשת פעולה.")


def git_tracked_files(root: Path) -> list[str]:
    completed = subprocess.run(
        ["git", "-C", os.fspath(root), "ls-files", "-z"],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    if completed.returncode != 0:
        raise RuntimeError("Git could not list tracked files")
    return [
        raw.decode("utf-8", errors="replace").replace("\\", "/")
        for raw in completed.stdout.split(b"\0")
        if raw
    ]


def is_private_path(display_path: str) -> bool:
    lowered = display_path.lower()
    name = lowered.rsplit("/", 1)[-1]
    private_env = name == ".env" or (
        name.startswith(".env.") and name != ".env.example"
    )
    return (
        private_env
        or lowered == "docs/lecture-notes.md"
        or lowered.startswith("data/private/")
        or fnmatch.fnmatchcase(lowered, "config/*.local.json")
    )


def check_r08c(root: Path) -> CheckResult:
    try:
        private_files = [path for path in git_tracked_files(root) if is_private_path(path)]
    except RuntimeError:
        return result("R08c", "FAIL", "git ls-files failed", "לתקן את מאגר Git ולהריץ שוב.")
    if private_files:
        return result("R08c", "FAIL", "tracked private files: " + ", ".join(private_files), "להסיר את הקבצים הפרטיים מאינדקס Git ולהשאירם מוחרגים.")
    return result("R08c", "PASS", "no private files are tracked", "לא נדרשת פעולה.")


def run_checks(root: Path) -> list[CheckResult]:
    root = root.resolve()
    try:
        config = load_config(root)
        specs = workflow_specs(config)
    except (OSError, json.JSONDecodeError, ValueError):
        config = None
        specs = None

    readme, readme_error = read_readme(root)
    workflow_problems, workflow_documents, workflow_files = inspect_workflows(
        root, specs
    )
    return [
        check_r03(root, readme, readme_error),
        check_r03b(readme, specs),
        check_r04(workflow_problems, workflow_files),
        check_r04b(workflow_documents, config is not None, root),
        check_r05(root),
        check_r06(root),
        check_r07(readme),
        check_r08(root),
        check_r08b(root, config),
        check_r08c(root),
    ]


def print_terminal(results: list[CheckResult]) -> None:
    for item in results:
        print(f"{item.status:<4}  {item.requirement_id:<4}  {item.message}")
    counts = {
        status: sum(item.status == status for item in results)
        for status in ("PASS", "WARN", "FAIL")
    }
    print(
        "Summary: "
        f"{counts['PASS']} PASS, {counts['WARN']} WARN, {counts['FAIL']} FAIL"
    )


def markdown_cell(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", " ")


def write_markdown(path: Path, results: list[CheckResult]) -> None:
    labels = {"PASS": "עבר", "WARN": "אזהרה", "FAIL": "נכשל"}
    counts = {
        status: sum(item.status == status for item in results)
        for status in ("PASS", "WARN", "FAIL")
    }
    generated_at = datetime.now().astimezone().strftime("%d.%m.%Y %H:%M")
    lines = [
        "# דוח מוכנות להגשה",
        "",
        f"נוצר: {generated_at} · סיכום: {counts['PASS']} עבר, "
        f"{counts['WARN']} אזהרה, {counts['FAIL']} נכשל",
        "",
        "| מזהה | דרישה | תוצאה | ממצא | מה לעשות |",
        "|---|---|---|---|---|",
    ]
    for item in results:
        lines.append(
            f"| {item.requirement_id} | {markdown_cell(item.requirement)} | "
            f"{labels[item.status]} | {markdown_cell(item.message)} | "
            f"{markdown_cell(item.action)} |"
        )
    lines.append("")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines), encoding="utf-8")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Check AI-ERP submission readiness.")
    parser.add_argument(
        "--root",
        type=Path,
        default=Path(__file__).resolve().parents[1],
        help="repository root (defaults to this script's repository)",
    )
    parser.add_argument("--md", type=Path, help="write a Hebrew Markdown report")
    parser.add_argument(
        "--strict", action="store_true", help="return 1 for warnings as well as failures"
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    results = run_checks(args.root)
    print_terminal(results)
    if args.md:
        write_markdown(args.md, results)
    has_failure = any(item.status == "FAIL" for item in results)
    has_warning = any(item.status == "WARN" for item in results)
    return 1 if has_failure or (args.strict and has_warning) else 0


if __name__ == "__main__":
    raise SystemExit(main())
