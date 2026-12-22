---
id: decisions-0004-erwin-first-release-approval-authority
title: 'Decision 0004: Erwin first-release approval authority'
purpose: Record the final approval authority for Erwin's first-release workstream decision records.
kind: document
owner: Rhema Nigeria
status: Approved
version: 1.0.0
classification: null
workstream: null
related_documents:
- PLAN.md
- docs/repository-access.md
- corpus/governance/erwin-access-policy.json
approval_status: approved
review_cycle: null
provenance: Explicit confirmation from the user directing Erwin's first release on 2026-12-22.
last_updated: '2026-12-22'
retrieval: excluded
---

# Decision 0004: Erwin first-release approval authority

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release approval authority |
| Version | 1.0.0 |
| Status | Approved |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

## Decision

The user directing Erwin's first team release confirmed that they hold final approval authority for workstream decision records submitted through Erwin. This covers the nine Vision 2040 workstreams in the [first team release](../../PLAN.md#approved-first-team-release-scope).

## Implementation

The [access policy](../governance/erwin-access-policy.json) represents this appointment as one active Google account binding, with a separate role grant for each workstream. The PostgreSQL binding remains unassigned until the approved account and verified Google subject are available. Hold approval Tasks pending while no eligible approver is bound.

This appointment applies to Erwin's first-release workstream decision records. The [access and approval rules](../../docs/repository-access.md) describe the proposed technical controls and the workstream review step.

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded the confirmed final approval authority for Erwin's first release. |
