# Tasks: Erwin first team release

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first team release implementation tasks |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

**Input**: [implementation plan](plan.md), [feature spec](spec.md), [research](research.md), [data model](data-model.md), [contracts](contracts/interfaces.md), [retrieval design](retrieval-design.md), [acceptance set](retrieval-acceptance.md) and [quickstart](quickstart.md).

Each task names its target files. A [P] marker permits work alongside the other named independent tasks once the shared prerequisites are ready. US1 through US6 refer to the story numbers in the feature spec.

## Phase 1: Setup

- [ ] T001 Set up code/server.erwin.rhemanigeria.com/package.json, code/server.erwin.rhemanigeria.com/package-lock.json, code/server.erwin.rhemanigeria.com/tsconfig.json and code/server.erwin.rhemanigeria.com/.gitignore with the versions in the plan, the Node 24 runtime, test scripts and local secret/build exclusions.
- [ ] T002 Create code/server.erwin.rhemanigeria.com/main.ts and code/server.erwin.rhemanigeria.com/common/mode.ts with MODE=all, MODE=web and MODE=worker and the six logical module boundaries.
- [ ] T003 [P] Define the image, PostgreSQL and pgvector startup, migration readiness and safe local defaults in code/server.erwin.rhemanigeria.com/Dockerfile, code/server.erwin.rhemanigeria.com/compose.yml and code/server.erwin.rhemanigeria.com/.env.example.
- [ ] T004 [P] Add Node type, contract and integration checks in .github/workflows/erwin-ci.yml and run the repository's existing policy, metadata and link validators without changing the Pages workflow.

## Phase 2: Foundation

- [ ] T005 Add the migration infrastructure and Account, Session, membership, role and read-grant records in code/server.erwin.rhemanigeria.com/common/database.ts and code/server.erwin.rhemanigeria.com/migrations/001-identity.ts.
- [ ] T006 [P] Write identity, permission, path and revocation test cases in code/server.erwin.rhemanigeria.com/tests/contract/auth-access.test.ts using the proposed policy, synthetic bindings and Decision 0004.
- [ ] T007 [P] Define configuration, server-only secrets, fixture rejection and error categories in code/server.erwin.rhemanigeria.com/common/config.ts and code/server.erwin.rhemanigeria.com/common/errors.ts. Track pilot roster, source classifications and hosted-provider approvals needed for T031 in code/server.erwin.rhemanigeria.com/ops/pilot-inputs.md.
- [ ] T008 Implement Google OIDC, explicit account provisioning and secure sessions in code/server.erwin.rhemanigeria.com/repository-service/identity.ts, code/server.erwin.rhemanigeria.com/repository-service/provision-account.ts and code/server.erwin.rhemanigeria.com/web/auth.ts under ARCH-007.
- [ ] T009 Compile server-derived CASL rules and fail closed on invalid or unapproved live policy, stale roles and missing classes in code/server.erwin.rhemanigeria.com/repository-service/authorisation.ts. Enforce role, class, workstream, exact Task scope and permitted write paths.
- [ ] T010 [P] Implement the private Git read boundary and verified authoritative ref resolver in code/server.erwin.rhemanigeria.com/repository-service/git-read.ts. Use a read-only role for the index worker, keep Git access inside the service and audit source loads.
- [ ] T011 [P] Add durable jobs, transactional outbox operations, short claims, lease recovery and correlation-key idempotency in code/server.erwin.rhemanigeria.com/migrations/002-jobs.ts and code/server.erwin.rhemanigeria.com/worker/jobs.ts.
- [ ] T012 Add the audited actor context, append-only audit records, log redaction and health endpoints in code/server.erwin.rhemanigeria.com/migrations/003-audit.ts, code/server.erwin.rhemanigeria.com/common/audit.ts and code/server.erwin.rhemanigeria.com/web/health.ts under ARCH-008, ARCH-026 and ARCH-028.

## Phase 3: US4 — Operate locally with one command

**Independent check**: The local Compose command starts the application, database and fixture services. The web and worker modes start independently. Finish the first-question time check after US1.

- [ ] T013 [US4] Create loopback-only test accounts, a disposable Git source and deterministic gateway and email adapters in code/server.erwin.rhemanigeria.com/tests/fixtures/local.ts.
- [ ] T014 [US4] Wire migrations, fixture startup and mode smoke checks into code/server.erwin.rhemanigeria.com/compose.yml and code/server.erwin.rhemanigeria.com/tests/integration/local-start.test.ts. Document the acceptance commands in quickstart.md as they become runnable.

## Phase 4: US3 — Trustworthy metadata and commit-driven indexing

**Independent check**: Ingest a fixture commit, reject invalid or unclassified material, and observe valid metadata and current version. Superseded, duplicate and excluded records stay outside default retrieval.

- [ ] T015 [P] [US3] Write tests for invalid frontmatter, source exclusions, copy mappings, moves, deletion and reordered commit events in code/server.erwin.rhemanigeria.com/tests/integration/index-reconcile.test.ts.
- [ ] T016 [US3] Implement frontmatter and binary catalogue parsing, Access Class validation and index eligibility in code/server.erwin.rhemanigeria.com/repository-service/document-metadata.ts. Preserve parity with scripts/check_corpus_metadata.py under ARCH-005.
- [ ] T017 [P] [US3] Implement Markdown and text PDF extraction with stable source locators and partial-parse states in code/server.erwin.rhemanigeria.com/retrieval/extract-markdown.ts and code/server.erwin.rhemanigeria.com/retrieval/extract-pdf.ts.
- [ ] T018 [P] [US3] Implement bounded OOXML extraction for DOCX, PPTX and XLSX, with visible-content and cached-value rules, in code/server.erwin.rhemanigeria.com/retrieval/extract-office.ts.
- [ ] T019 [US3] Implement deterministic chunking and stable locators with the profile and limits in retrieval-design.md in code/server.erwin.rhemanigeria.com/retrieval/chunk.ts.
- [ ] T020 [US3] Add Document, Chunk, profile and generation storage for metadata and derived values in code/server.erwin.rhemanigeria.com/migrations/004-index.ts and code/server.erwin.rhemanigeria.com/retrieval/generations.ts.
- [ ] T021 [US3] Reconcile trusted Git heads and publish only verified current generations, with partial and unavailable states, in code/server.erwin.rhemanigeria.com/worker/reconcile-index.ts. Verify ARCH-022 source updates and SC-004 metadata failures.

## Phase 5: US1 — Private conversations with cited answers (milestone 1)

**Independent check**: An authorised fixture user can sign in and ask a private question with verified citations. Run the twenty authorised cases and access and index replays. The same protected routes deny inactive and out-of-scope users.

- [ ] T022 [P] [US1] Create the acceptance harness in code/server.erwin.rhemanigeria.com/tests/acceptance/retrieval.test.ts and the DOCX, PPTX and XLSX recipes in code/server.erwin.rhemanigeria.com/tests/fixtures/retrieval.ts, keyed to Q01–Q20 in retrieval-acceptance.md.
- [ ] T023 [P] [US1] Write conversation, protected citation and provider boundary tests in code/server.erwin.rhemanigeria.com/tests/contract/conversations.test.ts, covering denied reads, provider-ineligible inputs, replay and permission revocation.
- [ ] T024 [US1] Build the hosted chat and embedding gateway in code/server.erwin.rhemanigeria.com/agents/gateway.ts and code/server.erwin.rhemanigeria.com/agents/embedding-profile.ts. Validate provider egress, share the NVIDIA account rate gate, record the serving model, and handle queue, timeout and approved fallback conditions under ARCH-016.
- [ ] T025 [US1] Implement access-filtered lexical and exact vector ranking, fusion and bounded reference fallback in code/server.erwin.rhemanigeria.com/retrieval/search.ts. Verify access before ranking, before rehydrating passages and before publishing citations under ARCH-022.
- [x] T026 [US1] Configure the five automatic personas and governed PostgreSQL-backed memory interface (Mastra deferred per research.md) in code/server.erwin.rhemanigeria.com/agents/agent.ts and code/server.erwin.rhemanigeria.com/agents/memory.ts. Filter earlier Responses against current permissions and route every model call through the gateway.
- [ ] T027 [US1] Implement private conversation ownership, Request IDs, Responses and owner view, export and deletion in code/server.erwin.rhemanigeria.com/migrations/005-conversations.ts, code/server.erwin.rhemanigeria.com/repository-service/conversations.ts and code/server.erwin.rhemanigeria.com/web/conversations.ts.
- [ ] T028 [US1] Add the protected citation route and retrieval error states in code/server.erwin.rhemanigeria.com/web/source.ts and code/server.erwin.rhemanigeria.com/web/operations.ts. Keep inaccessible and missing sources indistinguishable.
- [ ] T029 [P] [US1] Apply the approved Erwin sign-in and conversation design in code/server.erwin.rhemanigeria.com/web/views/login.ts, code/server.erwin.rhemanigeria.com/web/views/conversations.ts and code/server.erwin.rhemanigeria.com/web/assets/erwin.css. Use the permitted brand assets and show source status, version and model in Responses.
- [ ] T030 [US1] Run the fixture-first Q01–Q20 acceptance and negative replays in code/server.erwin.rhemanigeria.com/tests/acceptance/retrieval.test.ts. Preserve evidence of access filtering before either ranking stream and the no-source cases.
- [ ] T031 [US1] Run the approved real-source retrieval gate and one-command first-question check in code/server.erwin.rhemanigeria.com/ops/retrieval-gate.md. Record the head, policy, embedding profile, provider route and results. Enable the decision workflow only after passing.

## Phase 6: US2 — Governed decision drafts and approvals (milestone 2)

**Independent check**: A contributor can request a decision draft using eligible source material, a distinct lead recommends the current revision, and the confirmed authority approves it. Rejected, unauthorised, stale and conflicting changes stay outside authoritative retrieval.

- [ ] T032 [P] [US2] Write approval workflow tests in code/server.erwin.rhemanigeria.com/tests/integration/approval-workflow.test.ts for wrong assignees, self-approval, a revised draft, revocation and single publication after retry.
- [ ] T033 [US2] Create draft, approval and Task persistence in code/server.erwin.rhemanigeria.com/migrations/006-approvals.ts. Bind every approval to a draft revision, actor, authority record and policy version.
- [ ] T034 [US2] Implement server-confirmed decision capture, branch creation and metadata validation in code/server.erwin.rhemanigeria.com/repository-service/decision-draft.ts and code/server.erwin.rhemanigeria.com/web/decision-drafts.ts. Hold disallowed source classes and keep proposals out of default retrieval.
- [ ] T035 [US2] Implement the ordered lead recommendation and final approval state transitions in code/server.erwin.rhemanigeria.com/repository-service/approval.ts. Enforce Decision 0004, distinct actors, resolution/rejection and revision invalidation under ARCH-009.
- [ ] T036 [US2] Queue authorised publication and reconcile the SHA-bound pull request through required GitHub checks in code/server.erwin.rhemanigeria.com/repository-service/git-publish.ts and code/server.erwin.rhemanigeria.com/worker/publish.ts. Retain protection on main and verify the actual merge before treating a record as authoritative.
- [ ] T037 [US2] Add assigned Task decisions, effective-actor checks and the originating-conversation projection in code/server.erwin.rhemanigeria.com/web/tasks.ts and code/server.erwin.rhemanigeria.com/repository-service/task-context.ts. Keep comments on the Task and recheck cited-source access on viewing.
- [ ] T038 [US2] Build the separate Tasks page and collapsible originating conversation in code/server.erwin.rhemanigeria.com/web/views/tasks.ts. Support review comments and mobile approval/rejection under the brand reference.
- [ ] T039 [US2] Verify the entire successful and denied flow against isolated Git and a stub GitHub boundary in code/server.erwin.rhemanigeria.com/tests/integration/decision-publication.test.ts, including reindexing the authorised merge and preserving the SC-003 audit history.

## Phase 7: US6 — Launch Dashboard and Task notifications (milestone 3)

**Independent check**: An authorised account can navigate the approved tabs, find pending work and view the fifteen target-only goals. The fixture sender produces the expected urgent email, full daily digest and one escalation. Each pointer rechecks access on open.

- [ ] T040 [P] [US6] Write Dashboard and notification contract cases in code/server.erwin.rhemanigeria.com/tests/contract/dashboard-notifications.test.ts covering data access, target-only goals, once-only urgent sends, all outstanding digest items and ambiguous provider delivery.
- [ ] T041 [US6] Add the launch programme read model and Task event data in code/server.erwin.rhemanigeria.com/migrations/007-launch-dashboard.ts and code/server.erwin.rhemanigeria.com/repository-service/dashboard.ts under ARCH-017–019. Link figures to their sources and display missing values as unmeasured.
- [ ] T042 [US6] Build the Dashboard and full-page tab navigation in code/server.erwin.rhemanigeria.com/web/dashboard.ts and code/server.erwin.rhemanigeria.com/web/views/dashboard.ts. Load the authoritative goals, show pending decisions and blockers first, and derive the Model status card from gateway state.
- [ ] T043 [P] [US6] Implement urgent, digest and single overdue escalation jobs with unique keys in code/server.erwin.rhemanigeria.com/worker/task-notifications.ts and code/server.erwin.rhemanigeria.com/migrations/008-notifications.ts under ARCH-023.
- [ ] T044 [US6] Add the configured ZeptoMail HTTP adapter and receipt or ambiguous-send reconciliation in code/server.erwin.rhemanigeria.com/worker/zeptomail.ts. Recheck the recipient before sending and keep emails as pointers to Tasks.
- [ ] T045 [US6] Connect the desktop conversation overlay and mobile full-page path in code/server.erwin.rhemanigeria.com/web/views/conversation-overlay.ts and code/server.erwin.rhemanigeria.com/web/assets/conversation-overlay.js using the same access-checked views.
- [ ] T046 [US6] Verify the launch approval queue, Dashboard, mail, desktop navigation and mobile review in code/server.erwin.rhemanigeria.com/tests/browser/release.test.ts and code/server.erwin.rhemanigeria.com/tests/integration/notifications.test.ts against SC-007, SC-009, SC-013 and FR-041–042.

## Phase 8: Rollout checks

- [ ] T047 Add production Compose, TLS entry configuration, private Git connectivity, backup/restore commands and operational health checks in code/server.erwin.rhemanigeria.com/compose.production.yml and code/server.erwin.rhemanigeria.com/ops/runbook.md under ARCH-025–026.
- [ ] T048 [P] Implement the three operational alert conditions, redacted logging and 90-day operational log rotation in code/server.erwin.rhemanigeria.com/worker/health-alerts.ts and code/server.erwin.rhemanigeria.com/ops/log-retention.md. Retain audit events independently.
- [ ] T049 [P] Record the approved access policy, pilot roster readiness, verified approver binding, workstream leads and assigned source classes in code/server.erwin.rhemanigeria.com/ops/release-checklist.md. Keep actual accounts and credentials in the approved private provisioning path.
- [ ] T050 Record verified provider endpoint IDs, content handling approvals, ZeptoMail sender, brand publication follow-ups and named uptime and backup owner in code/server.erwin.rhemanigeria.com/ops/release-checklist.md.
- [ ] T051 Run the full local quickstart, acceptance set and release regression suite through code/server.erwin.rhemanigeria.com/package.json. Record the 20-concurrent-user result and the one-command start time in code/server.erwin.rhemanigeria.com/ops/release-evidence.md.
- [ ] T052 Verify production branch protection, rollback, PostgreSQL backup/restore and operational alerts and document the evidence in code/server.erwin.rhemanigeria.com/ops/release-evidence.md. Record release readiness for user review.

## Dependencies and execution order

- T001–T004 set up the runtime and CI. Finish T005–T012 before protected application features. T003 and T004 can proceed after the package shape is established. T006, T007, T010 and T011 can proceed on separate files once their setup and database inputs are available.
- US4 provides the fixture start path. US3 provides validated metadata, extraction and a verified index. Its Markdown/PDF and OOXML tasks can proceed in parallel after the extraction contract is fixed.
- US1 uses the fixture setup and the US3 index. Work on the two acceptance/contract test files in parallel. The internal cited-answers checkpoint is T031. Hold decision workflow activation until it passes.
- US2 provides the approval Tasks used by the Dashboard and notification jobs. Open the milestone 3 checkpoint only after the revision-bound approval and publication test passes.
- T047–T052 establish first-team-release readiness. T031 uses the pilot inputs tracked in T007. T049 and T050 verify the production approvals and identities for rollout. No first team rollout occurs until the three milestones, production checks and user review are complete.

## Implementation scope

The initial demonstration is US1 with US3 and US4 foundations. The approved first team release is milestones 1–3, including the governed write path and Task notifications. US5 conversation grouping, Projects, general sharing, full programme reporting, additional Task types, document subscriptions and user-configured provider endpoints are outside this task list. The rollout check exercises the parts of SC-010 through SC-012 included in the release, including model identification, fallback configuration, private conversation ownership, Task review access and whole-page navigation.

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Ordered the approved Erwin release into implementation tasks and validation gates. |
