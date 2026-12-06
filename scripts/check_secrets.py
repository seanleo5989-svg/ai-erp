#!/usr/bin/env python3
"""Scan Git upload candidates for common secrets without exposing them."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
import os
import re
import subprocess
import sys
from typing import Iterable


@dataclass(frozen=True)
class SecretPattern:
    name: str
    regex: re.Pattern[str]
    secret_group: int = 0


PATTERNS = (
    SecretPattern(
        "Airtable token",
        re.compile(r"\bpat[A-Za-z0-9]{14}\.[A-Fa-f0-9]{64}\b"),
    ),
    SecretPattern(
        "OpenAI key",
        re.compile(r"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}\b"),
    ),
    SecretPattern(
        "Telegram bot token",
        re.compile(r"\b\d{8,12}:[A-Za-z0-9_-]{30,}\b"),
    ),
    SecretPattern(
        "Authorization bearer token",
        re.compile(
            r"\bAuthorization[ \t]*:[ \t]*Bearer[ \t]+"
            r"([A-Za-z0-9._~+/=-]{8,})",
            re.IGNORECASE,
        ),
        secret_group=1,
    ),
    SecretPattern(
        "Private key",
        re.compile(
            r"-----BEGIN[ \t]+(?:RSA[ \t]+|EC[ \t]+|DSA[ \t]+|"
            r"OPENSSH[ \t]+|ENCRYPTED[ \t]+)?PRIVATE[ \t]+KEY-----"
        ),
    ),
    SecretPattern(
        "JWT",
        re.compile(
            r"\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\."
            r"[A-Za-z0-9_-]+\b"
        ),
    ),
    SecretPattern(
        "Google API key",
        re.compile(r"\bAIza[A-Za-z0-9_-]{35}\b"),
    ),
)


@dataclass(frozen=True)
class Finding:
    path: str
    line_number: int
    kind: str
    prefix: str


def git_upload_candidates(repo_root: Path) -> list[tuple[Path, str]]:
    """Return files selected by Git, including untracked non-ignored files."""
    result = subprocess.run(
        [
            "git",
            "-C",
            os.fspath(repo_root),
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    if result.returncode != 0:
        raise RuntimeError("Git could not list candidate files")

    candidates = []
    for raw_path in result.stdout.split(b"\0"):
        if not raw_path:
            continue
        filesystem_path = Path(os.fsdecode(raw_path))
        display_path = raw_path.decode("utf-8", errors="replace")
        candidates.append((repo_root / filesystem_path, display_path))
    return candidates


def findings_in_lines(lines: Iterable[str], display_path: str) -> list[Finding]:
    findings = []
    for line_number, line in enumerate(lines, start=1):
        for pattern in PATTERNS:
            for match in pattern.regex.finditer(line):
                secret = match.group(pattern.secret_group)
                findings.append(
                    Finding(
                        path=display_path,
                        line_number=line_number,
                        kind=pattern.name,
                        prefix=secret[:4],
                    )
                )
    return findings


def scan_file(path: Path, display_path: str) -> list[Finding]:
    if path.is_symlink():
        return findings_in_lines([os.readlink(path)], display_path)
    with path.open("rb") as source:
        if b"\0" in source.read(8192):
            return []
    with path.open("r", encoding="utf-8", errors="replace") as source:
        return findings_in_lines(source, display_path)


def scan_repository(repo_root: Path) -> tuple[list[Finding], list[str]]:
    findings = []
    errors = []
    for path, display_path in git_upload_candidates(repo_root):
        if not path.exists() and not path.is_symlink():
            continue
        if not path.is_file() and not path.is_symlink():
            continue
        try:
            findings.extend(scan_file(path, display_path))
        except OSError:
            errors.append(display_path)
    return findings, errors


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    default_root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(
        description="Scan files Git would upload and redact detected secrets."
    )
    parser.add_argument(
        "root",
        nargs="?",
        type=Path,
        default=default_root,
        help="repository root (defaults to this script's repository)",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    repo_root = args.root.resolve()
    try:
        findings, errors = scan_repository(repo_root)
    except RuntimeError:
        print("Could not list Git candidate files.", file=sys.stderr)
        return 2

    for finding in findings:
        print(
            f"{finding.path}:{finding.line_number}: "
            f"{finding.kind}: {finding.prefix}..."
        )
    for display_path in errors:
        print(f"{display_path}: could not scan file", file=sys.stderr)

    if errors:
        return 2
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
