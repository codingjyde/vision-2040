# Implementation Plan: Erwin first team release

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first team release implementation plan |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

**Spec Kit feature**: 001-system-architecture. **Input**: [feature specification](spec.md) and [approved first team release](../../PLAN.md#approved-first-team-release-scope).

## Summary

Deliver three increments in order. First, verify private, cited question answering. Second, add decision drafts, revision-bound review and final approval in Tasks. Third, deliver the Dashboard and Task notifications. The first team release ships all three increments together. [Retrieval design](retrieval-design.md) · [Acceptance set](retrieval-acceptance.md)

## Technical Context

| Area | First-release decision |
|---|---|
| Runtime | Node.js 24 LTS, TypeScript 6.0.3 and npm. One Node package under code/server.erwin.rhemanigeria.com/ with a committed lockfile. |
| Web and identity | Fastify 5.12.10, server-rendered pages and shared browser CSS using the [Erwin brand reference](../../docs/brand.md). Google OIDC via openid-client 6.9.1. Server-side authorisation with @casl/ability 7.1.4. |
| Model and memory | Apache-2.0 Mastra core 1.91.0, @mastra/memory 1.45.0 and @mastra/pg 1.41.1. Start agents in process through the repository service's model gateway. PostgreSQL-backed memory with policy-filtered history. |
| Storage and deployment | Private Git through SSH for source documents, PostgreSQL 17 with pgvector 1.0.0 for operational data and derived retrieval. pg 8.23.1 and node-pg-migrate 9.0.1 for application SQL and migrations. Docker on one VPS as specified by ARCH-025. |
| Retrieval | Markdown, text PDF, DOCX, PPTX and XLSX. Use the recorded design for extraction, chunking, NVIDIA E5 embeddings, full-text and exact vector ranking, and commit reconciliation. |
| Verification | Node test runner, Fastify injection, isolated Git and PostgreSQL integration fixtures, and browser checks for the approved screens. Run the twenty authorised questions and access and index replays before enabling decision intake. |
| Capacity | Exercise the SC-006 target of 20 concurrent team users against the intended deployment. Exercise SC-005 from a fresh checkout with one local start command and a first question within 15 minutes. |

See [research and dependency sources](research.md) for implementation choices and their constraints.

## Constitution Check

| Principle | Design evidence |
|---|---|
| I. Git authority | Private Git holds document text and authoritative versions. Drafts live on branches. PostgreSQL holds operational records, conversation memory, audit records and disposable retrieval data. |
| II. Repository service enforcement | The server builds CASL abilities from verified records and checks document, path, Task and publication permissions. Citation links use a protected source route. The authority record and approval chain are versioned in Git. |
| III. Metadata | Parse and validate frontmatter and the reviewed binary catalogue at ingestion. Apply classification, status, canonical record and current revision checks before ranking. |
| IV. Agent permissions | Google authenticates the person. An active provisioned account supplies roles and workstreams. An agent runs with that person's permissions and carries its audited actor context through the service. |
| V. Deterministic workflows | PostgreSQL persists workflow and Task state independently of Mastra execution. A revision change invalidates decisions. The programme workflow requires a lead recommendation and the confirmed final authority. |
| VI. Hosted models | The gateway applies provider policy to chat and embedding inputs. The configured NVIDIA NIM and OpenRouter routes follow ARCH-016 as amended. Every Response carries the serving model. Fixture adapters are deterministic test doubles. |

The post-design review found no required exception to the [constitution](../../.specify/memory/constitution.md). The [data model](data-model.md) and [contracts](contracts/interfaces.md) describe these controls. The [architecture decision register](../../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md) remains the decision source.

## Project Structure

The planning artefacts are [research](research.md), [data model](data-model.md), [interfaces](contracts/interfaces.md), [quickstart](quickstart.md) and [tasks](tasks.md).

~~~text
code/server.erwin.rhemanigeria.com/
├── package.json, package-lock.json, tsconfig.json
├── Dockerfile, compose.yml, compose.production.yml, .env.example
├── migrations/
├── web/                 HTTP routes, pages and browser interaction
├── repository-service/  identity, CASL, Git, document and approval enforcement
├── retrieval/           extraction, indexing and ranking over permitted sources
├── agents/              Mastra agents, memory and hosted model gateway
├── worker/              reconciliation, publication and notification jobs
├── common/              configuration, database, contracts and operational events
└── tests/               fixture, contract, integration, browser and acceptance runs
~~~

Use one image and an application entry point at code/server.erwin.rhemanigeria.com/main.ts. MODE=all runs web and worker together. MODE=web serves the interface and can read an existing index while the background worker is stopped. MODE=worker runs the background jobs. The repository service, retrieval and agents operate as modules within the same codebase.

## Milestones and release checks

| Milestone | Deliverable | Gate |
|---|---|---|
| 1. Cited answers | Google sign-in, private conversations, agent routing, authorised retrieval and commit-driven metadata indexing. | The twenty questions and denied replays pass. Changes, exclusions and revocations take effect before use. Decision drafting stays disabled until this gate passes. |
| 2. Governed decision records | Draft capture, a Task with the authorised originating conversation, workstream lead recommendation, final approval and publication through a protected pull request. | A different eligible actor completes each step on the exact draft revision. Pending and rejected records stay outside approved retrieval. Validate denied, stale, retried and conflicting submissions. |
| 3. Dashboard and notifications | Decisions and blockers, the fifteen goal targets, model status, urgent Task emails, daily digest and once-only overdue escalation. | The authorised Dashboard and Tasks agree. Verify mobile review and response source labels, mail deduplication, and the end-to-end [quickstart](quickstart.md). |

The first release covers US1–US4 and the approval queue in US6. US3 is a dependency of cited answers and US4 lands with setup. US5 conversation grouping, Projects, general sharing, full reporting, other Task types, document subscriptions and user-configured model endpoints remain in the wider product specification. The first release uses the three main tabs and private conversations.

## Release prerequisites

Prototype and automated acceptance use isolated fixtures. Before a team rollout, approve the access policy and pilot classifications, provision the pilot roster and the single verified final-approver binding from [Decision 0004](../../corpus/decisions/0004-erwin-first-release-approval-authority.md), and confirm the workstream leads. Obtain the configured Google client and actual hosted model endpoint IDs with approved content handling. Confirm the transactional email sender, GitHub protection settings and VPS backup owner. Verify the brand book's font licence and avatar publication follow-ups before distributing those assets. The task list records these checks as release work.

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Planned the three approved release increments, architecture checks and release prerequisites. |
