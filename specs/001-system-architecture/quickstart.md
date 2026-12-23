# Erwin first-release validation quickstart

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release validation quickstart |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

## Start the fixture environment

With Docker and Compose available, run the planned command from the repository root after the setup tasks are implemented.

~~~sh
docker compose -f code/server.erwin.rhemanigeria.com/compose.yml up --build
~~~

Compose brings up a disposable PostgreSQL database with pgvector, runs migrations and starts the web and worker modules. Open the local preview at http://127.0.0.1:3000. The loopback-only fixture profile provides synthetic accounts, a local Git fixture and deterministic model and email adapters. Production startup rejects the fixture profile. Confirm that a developer can start and ask the first cited question within the SC-005 budget.

## Validate the milestones

| Milestone | Walkthrough and expected result |
|---|---|
| 1. Retrieval | Sign in as the synthetic Team reader and ask Q01. Inspect the document, status, version and source link. Run the [20-question acceptance set](retrieval-acceptance.md), including revoked access, draft-only evidence, duplicate exclusion and edits or deletion. Test an already indexed question in MODE=web with the worker stopped. Verify the index worker catches up after restart. |
| 2. Draft and approval | As a contributor, confirm a sample decision draft. Verify creation on a branch and appearance in the lead's Tasks. Sign in as the lead, then as the distinct final approver. Review the authorised conversation projection and record each decision. Confirm publication through CI on the approved revision and reindexing after merge. Repeat with rejection, self-approval, a revoked grant and an edit after review. The record remains outside approved results. |
| 3. Dashboard and email | Open Dashboard and Tasks. Verify blockers and approval Tasks point to the same source records. The goals card lists fifteen targets without estimated progress. Inspect the fixture mailbox for one urgent notification, one daily digest of all outstanding Tasks and a single overdue escalation. Open links under the correct and an unrelated account. Test tab navigation, mobile review and desktop conversation overlay. |

The automation tasks expose these commands in the local image.

~~~sh
docker compose -f code/server.erwin.rhemanigeria.com/compose.yml exec erwin npm run test:acceptance
docker compose -f code/server.erwin.rhemanigeria.com/compose.yml exec erwin npm run test:release
~~~

Use the approved pilot provider route and corpus classifications to complete real-source acceptance and the 20-concurrent-user check. Verify runtime health, backup and restore, Task mail receipts and protected Git branch behaviour before approving the first team rollout. See [release prerequisites](plan.md#release-prerequisites).

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Documented the planned local fixture startup and validation of all three increments. |
