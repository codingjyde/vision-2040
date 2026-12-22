#!/usr/bin/env python3
"""Check Erwin's policy and optionally validate an identity import before provisioning."""

from __future__ import annotations

import argparse
import json
from pathlib import Path, PurePosixPath
import re
import sys

from check_markdown_links import ROOT


POLICY_PATH = ROOT / "corpus/governance/erwin-access-policy.json"
ACTIONS = ("read", "write", "approve")
ROLE_SCOPES = {"team", "workstream", "workstream_and_document_type"}
ACCOUNT_FIELDS = {"issuer", "subject", "google_email", "active", "approval_record", "workstreams", "role_grants"}


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key {key}")
        result[key] = value
    return result


def read_json(path: Path) -> dict:
    with path.open(encoding="utf-8") as stream:
        data = json.load(stream, object_pairs_hook=unique_keys)
    if not isinstance(data, dict):
        raise ValueError("expected a JSON object")
    return data


def text(value) -> bool:
    return isinstance(value, str) and bool(value) and value.strip() == value


def repository_path(value) -> bool:
    if not text(value) or "\\" in value:
        return False
    path = PurePosixPath(value)
    return (
        path.as_posix() == value
        and not path.is_absolute()
        and not any(part in (".", "..") for part in path.parts)
        and (ROOT / value).resolve().is_relative_to(ROOT)
    )


def validate_policy(policy: dict) -> None:
    if not re.fullmatch(r"\d+\.\d+\.\d+", policy["version"]):
        raise ValueError("policy version must have major, minor and patch numbers")
    status = policy["status"]
    reference = policy["approval_record"]
    if status not in ("Proposed", "Approved"):
        raise ValueError("policy status must be Proposed or Approved")
    if status == "Approved":
        if not repository_path(reference) or not (ROOT / reference).is_file():
            raise ValueError("an Approved policy requires an existing approval record")
    elif reference is not None:
        raise ValueError("a Proposed policy must leave its approval record unset")
    if policy["default_effect"] != "deny":
        raise ValueError("unmatched requests must be denied")

    identity = policy["identity"]
    if (
        identity["provider"] != "google_oidc"
        or identity["canonical_issuer"] != "https://accounts.google.com"
        or identity["account_key"] != ["issuer", "subject"]
        or set(identity["required_account_fields"]) != ACCOUNT_FIELDS
        or identity["email_field"] != "google_email"
        or identity["account_store"] != "postgresql"
        or identity["admission"] != "approved_active_binding"
        or identity["automatic_enrolment"] is not False
        or identity["verified_email_required"] is not True
    ):
        raise ValueError("identity policy must require an approved, verified Google subject binding in PostgreSQL")

    workstreams = policy["workstreams"]
    if len(workstreams) != 9 or set(workstreams) != {f"WS{i:02d}" for i in range(1, 10)}:
        raise ValueError("expected the nine Vision 2040 workstream codes")

    roles = policy["roles"]
    if roles["team_member"]["scope"] != "team":
        raise ValueError("team_member must be team-scoped")
    for name, role in roles.items():
        if role["scope"] not in ROLE_SCOPES or role["authority_record_required"] is not True:
            raise ValueError(f"{name}: a known scope and authority evidence are required")

    authorities = policy["decision_authorities"]
    if set(authorities) != {"first_release_decision_authority"}:
        raise ValueError("the first release has one confirmed decision authority")
    authority = authorities["first_release_decision_authority"]
    record = authority["authority_record"]
    if (
        not repository_path(record)
        or not (ROOT / record).is_file()
        or set(authority["workstreams"]) != set(workstreams)
        or authority["document_type"] != "decision_record"
        or authority["account_binding_store"] != "postgresql"
        or type(authority["max_active_accounts"]) is not int
        or authority["max_active_accounts"] != 1
    ):
        raise ValueError("the confirmed decision authority requires one named binding and an authority record")
    for name, role in roles.items():
        if role["scope"] == "workstream_and_document_type" and role.get("authority") not in authorities:
            raise ValueError(f"{name}: decision approval requires a configured authority")

    classes = policy["access_classes"]
    if set(classes) != {"team", "workstream", "restricted"}:
        raise ValueError("expected team, workstream and restricted Access Classes")
    read_scopes = {
        "team": {"team"},
        "workstream": {"workstream_membership", "assigned_approval_task"},
        "restricted": {"named_document_grant"},
    }
    for name, rules in classes.items():
        if set(rules) != set(ACTIONS):
            raise ValueError(f"{name}: expected separate read, write and approve rules")
        for action in ACTIONS:
            scopes = (
                read_scopes[name] if action == "read"
                else {"workstream_membership"} if action == "write"
                else {"assigned_approval_task"}
            )
            for rule in rules[action]:
                if set(rule) != {"role", "scope"} or rule["role"] not in roles or rule["scope"] not in scopes:
                    raise ValueError(f"{name}/{action}: unknown role or inappropriate access scope")
                role_scope = roles[rule["role"]]["scope"]
                if action == "write" and role_scope != "workstream":
                    raise ValueError(f"{name}/{action}: a write requires a workstream-scoped role")
                if action == "approve" and role_scope == "team":
                    raise ValueError(f"{name}/{action}: a team role cannot approve a decision")
        if name != "workstream" and (rules["write"] or rules["approve"]):
            raise ValueError(f"{name}: the first release only writes workstream decision drafts")

    chains = policy["approval_chains"]
    if len(policy["write_rules"]) != 1:
        raise ValueError("the first release requires one write rule for workstream decision records")
    rule, = policy["write_rules"]
    path = rule["directory"]
    if (
        rule["document_type"] != "decision_record"
        or rule["classification"] != "workstream"
        or not repository_path(path)
        or path != "corpus/programme/vision-2040/decisions"
        or not (ROOT / path).is_dir()
        or rule["extension"] != ".md"
        or set(rule["operations"]) != {"create_draft", "revise_own_draft"}
        or rule["draft_branch_required"] is not True
        or rule["draft_status"] != "Draft"
        or rule["draft_retrieval"] != "excluded"
    ):
        raise ValueError("invalid or overly broad first-release write rule")
    if (
        set(rule["allowed_source_classes"]) != {"team", "workstream"}
        or rule["require_same_workstream_for_workstream_sources"] is not True
        or rule["flag_mixed_source_classes_for_reviewer"] is not True
        or rule["on_unassigned_or_disallowed_source"] != "hold_for_review"
    ):
        raise ValueError("incompatible or unclassified source material must be held")
    chain_name = rule["approval_chain"]
    if set(chains) != {chain_name}:
        raise ValueError("expected one chain matching the first-release write rule")
    steps = chains[chain_name]
    if [step["decision"] for step in steps] != ["recommend", "approve"]:
        raise ValueError(f"{chain_name}: expected a review followed by one final approval")
    approvers = {entry["role"] for entry in classes["workstream"]["approve"]}
    if len({step["step"] for step in steps}) != 2 or any(step["role"] not in approvers for step in steps):
        raise ValueError(f"{chain_name}: approval steps must be distinct and allowed by the Access Class")
    if roles[steps[0]["role"]]["scope"] != "workstream" or roles[steps[1]["role"]]["scope"] != "workstream_and_document_type":
        raise ValueError(f"{chain_name}: final approval requires authority for that workstream and document type")

    workflow = policy["workflow"]
    required = (
        "reject_self_approval", "require_distinct_reviewers", "require_human_task_action",
        "bind_approval_to_exact_revision", "invalidate_approvals_on_revision_change",
        "recheck_access_and_authority_before_commit",
    )
    if (
        any(workflow[key] is not True for key in required)
        or workflow["unmatched_chain"] != "deny"
        or workflow["missing_eligible_approver"] != "hold_pending"
        or workflow["on_rejection"] != "close_without_commit"
        or workflow["allow_direct_main_write"] is not False
    ):
        raise ValueError("unsafe draft approval or commit controls")
    conversations = policy["conversation_access"]
    if (
        conversations["default"] != "creator_only"
        or conversations["general_sharing_enabled"] is not False
        or conversations["approval_task_context"] != "assigned_task_authorised_projection"
        or conversations["recheck_source_access_on_view"] is not True
    ):
        raise ValueError("first-release conversations are private with limited approval Task access")


def validate_accounts(policy: dict, roster: dict) -> int:
    """Check a private PostgreSQL import without writing accounts or exposing emails."""
    roles = policy["roles"]
    workstreams = set(policy["workstreams"])
    document_types = {rule["document_type"] for rule in policy["write_rules"]}
    accounts = roster["accounts"]
    if not isinstance(accounts, list):
        raise ValueError("accounts must be a list")
    subjects = set()
    emails = set()
    active_authorities = {name: set() for name in policy["decision_authorities"]}
    for number, account in enumerate(accounts, 1):
        if not isinstance(account, dict) or set(account) != ACCOUNT_FIELDS:
            raise ValueError(f"account {number}: fields do not match the account record contract")
        if not isinstance(account["workstreams"], list) or not isinstance(account["role_grants"], list):
            raise ValueError(f"account {number}: workstreams and role_grants must be lists")
        subject = account["subject"]
        email = account[policy["identity"]["email_field"]]
        if (
            account["issuer"] != policy["identity"]["canonical_issuer"]
            or not isinstance(account["active"], bool)
            or not text(email) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email)
            or (subject is not None and (not text(subject) or len(subject) > 255))
            or (account["active"] and (not text(subject) or not text(account["approval_record"])))
        ):
            raise ValueError(f"account {number}: invalid Google binding or missing approval evidence")
        if email.casefold() in emails or (subject is not None and subject in subjects):
            raise ValueError(f"account {number}: duplicate email or subject binding")
        emails.add(email.casefold())
        if subject is not None:
            subjects.add(subject)
        memberships = set(account["workstreams"])
        if not memberships <= workstreams or len(memberships) != len(account["workstreams"]):
            raise ValueError(f"account {number}: invalid workstream memberships")
        grants = set()
        for grant in account["role_grants"]:
            role = grant["role"]
            stream = grant.get("workstream")
            document_type = grant.get("document_type")
            if role not in roles or not text(grant["authority_record"]):
                raise ValueError(f"account {number}: unknown role or missing authority record")
            scope = roles[role]["scope"]
            if (
                (scope == "team" and (stream is not None or document_type is not None))
                or (scope == "workstream" and (stream not in memberships or document_type is not None))
                or (scope == "workstream_and_document_type" and (stream not in workstreams or document_type not in document_types))
            ):
                raise ValueError(f"account {number}: role grant is missing the required scope or membership")
            key = (role, stream, document_type)
            if scope == "workstream_and_document_type":
                authority_id = roles[role]["authority"]
                authority = policy["decision_authorities"][authority_id]
                if (
                    stream not in authority["workstreams"]
                    or document_type != authority["document_type"]
                    or grant["authority_record"] != authority["authority_record"]
                ):
                    raise ValueError(f"account {number}: grant falls outside the recorded decision authority")
                if account["active"]:
                    holders = active_authorities[authority_id]
                    holders.add(subject)
                    if len(holders) > authority["max_active_accounts"]:
                        raise ValueError(f"account {number}: first-release authority already has an active binding")
            if key in grants:
                raise ValueError(f"account {number}: duplicate role grant")
            grants.add(key)
        if account["active"] and ("team_member", None, None) not in grants:
            raise ValueError(f"account {number}: an active account needs a team membership grant")
    return len(accounts)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--accounts", type=Path, help="private JSON account import to validate")
    args = parser.parse_args()
    try:
        policy = read_json(POLICY_PATH)
        validate_policy(policy)
        print(f"Erwin access policy {policy['version']} ({policy['status']}) passes validation.")
        if args.accounts is not None:
            count = validate_accounts(policy, read_json(args.accounts))
            print(f"Validated {count} account bindings. No accounts were provisioned.")
    except (OSError, KeyError, TypeError, ValueError) as exc:
        print(f"Erwin access configuration: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
