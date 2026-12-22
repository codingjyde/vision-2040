#!/usr/bin/env python3
"""Validate the versioned metadata that the repository service will index."""

from __future__ import annotations

from collections import Counter
from datetime import date
from hashlib import sha256
from pathlib import Path
import re
import sys

import yaml

from check_markdown_links import ROOT, repository_files
from check_repository_access import POLICY_PATH, read_json


CATALOGUE = "corpus/retrieval-files.yml"
BINARY_FORMATS = {".pdf", ".docx", ".pptx", ".xlsx"}
STATUSES = ("Proposed", "Draft", "Review", "Approved", "Released", "Superseded", "Archived")
KINDS = ("document", "scaffold", "navigation", "template", "historical", "duplicate")
APPROVALS = ("approved", "draft_approved", "unapproved")
RETRIEVAL_MODES = ("default", "reference", "excluded")
REQUIRED = {
    "id", "title", "purpose", "kind", "owner", "status", "version",
    "classification", "workstream", "related_documents", "approval_status",
    "review_cycle", "provenance", "last_updated", "retrieval",
}
OPTIONAL = {"canonical", "superseded_by", "period", "official_workstream_name"}


class UniqueKeyLoader(yaml.SafeLoader):
    """Reject ambiguous records before metadata is used for filtering."""

    def construct_mapping(self, node, deep=False):
        result = {}
        for key_node, value_node in node.value:
            key = self.construct_object(key_node, deep=deep)
            if not isinstance(key, str) or key in result:
                raise yaml.constructor.ConstructorError(
                    None, None, f"expected a unique string key, got {key!r}", key_node.start_mark
                )
            result[key] = self.construct_object(value_node, deep=deep)
        return result


def read_frontmatter(path: Path) -> tuple[object, str]:
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    if not lines or lines[0] != "---":
        raise ValueError("expected a YAML frontmatter block at the start of the file")
    try:
        end = lines.index("---", 1)
    except ValueError:
        raise ValueError("missing closing frontmatter delimiter") from None
    return yaml.load("\n".join(lines[1:end]), Loader=UniqueKeyLoader), "\n".join(lines[end + 1:])


def nonempty(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def validate_record(record: dict, files: set[str]) -> list[str]:
    keys = set(record)
    errors = [f"missing field {key}" for key in sorted(REQUIRED - keys)]
    errors.extend(f"unknown field {key}" for key in sorted(keys - REQUIRED - OPTIONAL))

    for field in ("id", "title", "purpose", "provenance"):
        if not nonempty(record.get(field)):
            errors.append(f"{field} must be a non-empty string")
    identifier = record.get("id")
    if isinstance(identifier, str) and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", identifier):
        errors.append("id must contain letters, numbers, dots, underscores or hyphens")
    for field in ("owner", "version", "classification", "review_cycle"):
        value = record.get(field)
        if value is not None and not nonempty(value):
            errors.append(f"{field} must be a non-empty string or null")
    for field in ("period", "official_workstream_name"):
        if field in record and not nonempty(record[field]):
            errors.append(f"{field} must be a non-empty string")

    choices = {
        "kind": KINDS,
        "status": (*STATUSES, None),
        "approval_status": (*APPROVALS, None),
        "retrieval": RETRIEVAL_MODES,
    }
    for field, allowed in choices.items():
        if record.get(field) not in allowed:
            errors.append(f"{field} must be one of {', '.join('null' if v is None else v for v in allowed)}")
    workstream = record.get("workstream")
    if workstream is not None and (not isinstance(workstream, str) or not re.fullmatch(r"WS0[1-9]", workstream)):
        errors.append("workstream must be WS01 through WS09 or null")
    updated = record.get("last_updated")
    if updated is not None:
        try:
            if not isinstance(updated, str) or date.fromisoformat(updated).isoformat() != updated:
                raise ValueError
        except ValueError:
            errors.append("last_updated must be a quoted YYYY-MM-DD date or null")

    related = record.get("related_documents")
    if not isinstance(related, list) or any(not isinstance(path, str) for path in related):
        errors.append("related_documents must be a list of repository-relative file paths")
    else:
        if len(set(related)) != len(related):
            errors.append("related_documents contains duplicate paths")
        errors.extend(f"related document does not exist in the repository: {path}" for path in related if path not in files)

    kind, status, approval, mode = (record.get(field) for field in ("kind", "status", "approval_status", "retrieval"))
    if kind in KINDS[1:] or status in ("Superseded", "Archived"):
        if mode != "excluded":
            errors.append("scaffolds, navigation, templates, historical material and copies must be excluded")
    if status in ("Approved", "Released") and approval != "approved":
        errors.append("Approved and Released documents require approved approval_status")
    if approval == "approved" and status not in ("Approved", "Released", "Superseded", "Archived"):
        errors.append("approved approval_status requires a recorded approval or historical status")
    if approval == "draft_approved" and status not in ("Draft", "Review", "Superseded", "Archived"):
        errors.append("draft_approved requires a draft, review or historical status")
    if mode == "default" and (status not in ("Approved", "Released") or not nonempty(record.get("version"))):
        errors.append("default guidance requires Approved or Released status and a known version")
    if mode == "reference" and status not in STATUSES[:5]:
        errors.append("reference retrieval requires a known, current document status")

    if kind == "duplicate" and "canonical" not in record:
        errors.append("duplicates must name their canonical record")
    if "canonical" in record and kind != "duplicate":
        errors.append("canonical is reserved for duplicate records")
    if "superseded_by" in record and status != "Superseded":
        errors.append("superseded_by requires Superseded status")
    return errors


def validate() -> tuple[dict[str, dict], list[str]]:
    try:
        access_classes = set(read_json(POLICY_PATH)["access_classes"])
    except (OSError, KeyError, TypeError, ValueError) as exc:
        return {}, [f"Erwin Access Classes: {exc}"]
    files = {path.relative_to(ROOT).as_posix() for path in repository_files("*") if path.is_file()}
    records: dict[str, dict] = {}
    errors: list[str] = []
    for name in sorted(files):
        if not name.startswith("corpus/") or name.startswith(("corpus/docs/", "corpus/_deckbuild/")):
            continue
        if Path(name).suffix.lower() != ".md":
            continue
        try:
            record, body = read_frontmatter(ROOT / name)
        except (OSError, UnicodeError, ValueError, yaml.YAMLError) as exc:
            errors.append(f"{name}: {exc}")
            continue
        if not isinstance(record, dict):
            errors.append(f"{name}: frontmatter must be a mapping")
            continue
        if re.search(r"^Status: Initial scaffold\s*$", body, re.MULTILINE) and record.get("kind") != "scaffold":
            errors.append(f"{name}: the document marks itself as a scaffold")
        records[name] = record

    try:
        catalogue = yaml.load((ROOT / CATALOGUE).read_text(encoding="utf-8"), Loader=UniqueKeyLoader)
    except (OSError, UnicodeError, yaml.YAMLError) as exc:
        errors.append(f"{CATALOGUE}: {exc}")
        catalogue = None
    if not isinstance(catalogue, dict) or set(catalogue) != {"files"} or not isinstance(catalogue["files"], dict):
        errors.append(f"{CATALOGUE}: expected a files mapping")
    else:
        for name, record in catalogue["files"].items():
            if not name.startswith("corpus/") or Path(name).suffix.lower() not in BINARY_FORMATS or name not in files:
                errors.append(f"{CATALOGUE}: expected an existing corpus PDF, DOCX, PPTX or XLSX: {name}")
            elif not isinstance(record, dict):
                errors.append(f"{name}: metadata must be a mapping")
            else:
                records[name] = record

    identifiers: dict[str, str] = {}
    digests: dict[str, str] = {}
    for name, record in records.items():
        errors.extend(f"{name}: {error}" for error in validate_record(record, files))
        access_class = record.get("classification")
        if isinstance(access_class, str) and access_class not in access_classes:
            errors.append(f"{name}: unknown Access Class {access_class!r}")
        identifier = record.get("id")
        if nonempty(identifier):
            key = identifier.casefold()
            previous = identifiers.setdefault(key, name)
            if previous != name:
                errors.append(f"{name}: duplicate id {identifier} also used by {previous}")
        for field in ("canonical", "superseded_by"):
            if field not in record:
                continue
            target = record[field]
            if not isinstance(target, str) or target == name or target not in records:
                errors.append(f"{name}: {field} must name another managed corpus record")
            elif records[target].get("kind") == "duplicate":
                errors.append(f"{name}: {field} must point directly to the canonical record")
        if Path(name).suffix.lower() in BINARY_FORMATS and record.get("retrieval") in ("default", "reference"):
            digest = sha256((ROOT / name).read_bytes()).hexdigest()
            previous = digests.setdefault(digest, name)
            if previous != name:
                errors.append(f"{name}: identical retrievable copy of {previous}; select one canonical record")
    return records, errors


def main() -> int:
    records, errors = validate()
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1

    modes = Counter(record["retrieval"] for record in records.values())
    awaiting_class = sum(
        record["classification"] is None for record in records.values() if record["retrieval"] != "excluded"
    )
    print(f"Validated {len(records)} corpus records: {modes['default']} default, "
          f"{modes['reference']} reference, {modes['excluded']} excluded.")
    print(f"{awaiting_class} candidate records await Access Class assignment.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
