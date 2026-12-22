#!/usr/bin/env python3
"""Fail when a Markdown file links to a missing local target."""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parent.parent
INLINE_LINK = re.compile(r"!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))")
REFERENCE_LINK = re.compile(r"^\s*\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))")


def repository_files(pathspec: str) -> list[Path]:
    """List tracked and non-ignored new files, excluding local build dependencies."""
    listing = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", pathspec],
        cwd=ROOT,
    )
    return sorted({ROOT / os.fsdecode(name) for name in listing.split(b"\0") if name})


def markdown_files() -> list[Path]:
    return [path for path in repository_files("*.md") if path.is_file()]


def local_target(source: Path, raw_target: str) -> Path | None:
    target = unquote(raw_target.strip())
    if not target or target.startswith("#"):
        return None

    parsed = urlsplit(target)
    if parsed.scheme or parsed.netloc:
        return None

    target_path = Path(parsed.path)
    if target_path.is_absolute():
        return ROOT / target_path.relative_to(target_path.anchor)
    return source.parent / target_path


def check_links() -> tuple[int, list[str]]:
    files = markdown_files()
    failures: list[str] = []

    for source in files:
        relative_source = source.relative_to(ROOT)
        content = source.read_text(encoding="utf-8", errors="replace")
        in_fence = False
        fence_char = ""

        for line_number, line in enumerate(content.splitlines(), start=1):
            stripped = line.lstrip()
            if stripped.startswith(("```", "~~~")):
                marker = stripped[0]
                if not in_fence:
                    in_fence = True
                    fence_char = marker
                elif marker == fence_char:
                    in_fence = False
                continue
            if in_fence:
                continue

            matches = [*INLINE_LINK.finditer(line), *REFERENCE_LINK.finditer(line)]
            for match in matches:
                raw_target = match.group(1) or match.group(2)
                resolved = local_target(source, raw_target)
                if resolved is not None and not resolved.exists():
                    failures.append(
                        f"{relative_source}:{line_number}: missing local link target: {raw_target}"
                    )

    return len(files), failures


def main() -> int:
    file_count, failures = check_links()
    if failures:
        print("Markdown link check failed:", file=sys.stderr)
        print("\n".join(failures), file=sys.stderr)
        print(f"\n{len(failures)} missing target(s) in {file_count} Markdown file(s).", file=sys.stderr)
        return 1

    print(f"Checked local links in {file_count} Markdown file(s); no missing targets found.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
