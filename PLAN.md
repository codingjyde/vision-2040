# Plan: Restructure the repo, mine the ChatGPT export, then build Ask Erwin

Status: Draft. The repository restructure is reflected in the current layout. The [mining log](docs/change-log.md#entries) records the completed pass and its scope.

## Context

The repo is a mostly scaffold organisational knowledge base (Leadership Handbook is the only substantial content; ~50 stub indexes; only 9 of 142 Markdown files have machine-readable frontmatter). The ChatGPT export at `C:\Users\jide\Downloads\JydeGPT` holds the drafting history behind much of it, but has no project membership metadata, so identification must be by ranked title/content search.

Ask Erwin is a team-facing conversational interface for finding and citing organisational knowledge, recommending action and submitting new information for review. The [architecture decision register](corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md) records ARCH-001 through ARCH-030.

The [approved model arrangement](docs/arch-016-amendment-byom.md#default-model-and-fallback) uses a whitelisted NVIDIA NIM model as the hosted default and GPT 6 Luna via OpenRouter as fallback and permanent back-up. Bring-your-own-model access goes through the repository service gateway and its approved whitelist. Chat submissions enter the existing repository service approval workflow.

## Phase 0 — Restructure into three root folders

Root will contain only three non-dot folders: **`docs/`, `code/`, `corpus/`** (plus dot-folders such as `.git/`, `.github/` and root infrastructure files: `AGENTS.md`, `ORG.md`, `README.md`, `mkdocs.yml`, `requirements.txt`, `scripts/`).

- `docs/` holds Ask Erwin specifications and mockups. MkDocs publishes the curated pages from `corpus/docs/`.
- `code/` — Ask Erwin source code (Node.js + Mastra backend, repository service, ChatUI), added when implementation starts. No code exists yet.
- `corpus/` — **every** other existing non-dot folder moves here via `git mv` (preserves history): `programme/`, `capabilities/`, `guides/`, `governance/`, `policies/`, `playbooks/`, `procedures/`, `principles/`, `decisions/`, `registers/`, `templates/`, `glossary/`, `knowledge/`, `references/`, `archive/`, `sources/`, `decks/`, `living-word-missions-audio/`, `organisational-intelligence-platform-architecture/`, `_deckbuild/`. All internal relative Markdown links, `mkdocs.yml` nav, `scripts/check_markdown_links.py` coverage and Graphify are updated in the same change, and the link check plus `mkdocs build --strict` must pass before this phase is considered done.
- Record working-tree state first (`git -c safe.directory="*" status`); several areas are untracked. Verify the repo is private (ARCH-010) and decide whether the architecture package is committed or kept as a local handover.

## Phase 1 — Metadata normalisation (precondition for Ask Erwin)

Use the [corpus metadata contract](docs/corpus-metadata.md) and the [CI validation workflow](.github/workflows/link-integrity.yml). The initial backfill records document status, version and retrieval mode. Confirm the Access Class assignments for the pilot sources before team retrieval.

## Phase 2 — Mine the ChatGPT export (one workstream at a time)

1. Build a stdlib-only indexer (`scripts/chatgpt_mine.py`, run with `-I` from outside the export directory): parse all 55 shards with real JSON parsing, linearise via `current_node` → `parent`, exclude `reasoning_recap`/`thoughts`, dedupe branches, rank by title match, "Vision 2040" body density, Vision-2040-named attachments, message count and date; resolve attachments via `attachments[].mime_type`/`name`.
2. **Gate:** present the ranked pilot list (recommended pilot: Governance & Leadership) for approval before extracting.
3. Classify essence into: decisions/rationale → `corpus/decisions/`; stable models → `corpus/capabilities/<workstream>/`; execution material → `corpus/programme/vision-2040/`; source summaries/synthesis → `corpus/sources/chatgpt-export/` (following the `sources/residency-curriculum/` precedent, citing `conversation_id` and date); open questions → source notes only. Every new document gets full frontmatter, Document Control and Revision History, starts at 1.0.0 as `Draft`/`Proposed`, British English, relative links. No raw transcripts enter the repo.
4. **Conflicts (non-blocking, as decided):** keep the existing authoritative document unchanged, write the chat-derived version separately as `Proposed`, log it in a conflicts register under `corpus/sources/chatgpt-export/`, and present a consolidated conflicts list at the end of the pilot.
5. Verify: link check, frontmatter check, `mkdocs build --strict` if a `docs/*.md` stub is touched, `graphify update .` in WSL. Repeat for the remaining eight workstreams, ending with the consolidated conflicts and decisions-required list and a separate, explicitly approved cleanup of versioning/metadata inconsistencies.

## Phase 3 — Retrieval foundation (ARCH-022)

Use the [first-release retrieval design](specs/001-system-architecture/retrieval-design.md) for Markdown and binary extraction, chunking, embeddings, access-filtered ranking and the rebuildable Git-to-PostgreSQL index. Verify it with the [20-question acceptance set](specs/001-system-architecture/retrieval-acceptance.md) before enabling governed writes.

Implement the recorded ARCH-017 programme schema and ARCH-018 reporting read model for the Dashboard.

## Phase 4 — Ask Erwin: read first, then governed write

- **Read path:** single conversational interface with the five ARCH-011 personas (Knowledge, Programme, Strategy, Governance, Executive Assistant), citation-first answers (document, status, version), status-aware behaviour (drafts flagged, superseded material warned against, scaffolds never answer as fact). "Recommend future action" is grounded only in approved playbooks, plans and procedures — until those exist, Ask Erwin says so.
- **Write path (full read-write, governed):** chat intake creates a draft Markdown document on a branch via the repository service, validated by CI, committing only after the ARCH-009 approval chain for that document's access class completes, with a full audit trail. Ideas to evaluate: "capture a decision", "log a risk / meeting outcome", "draft a document from chat", "what changed since…?", "who owns / who approves this?", "verify this claim", and workstream status briefings for the PMO.

### Build sequence

Use the [Spec Kit implementation plan](specs/001-system-architecture/plan.md) and [task list](specs/001-system-architecture/tasks.md) for the approved first release.

1. **First milestone: verify cited answers internally.** Build Google sign-in and the approved role and Access Class rules, the repository service, commit-driven indexing, and private conversations. Test with a curated Vision 2040 corpus that includes approved, draft, superseded and restricted sources. Pass the [citation and access criteria](specs/001-system-architecture/spec.md#success-criteria) on the 20-question set. Also verify that a question with no accessible guidance gets a clear explanation and that an updated document is cited at its current version.
2. **Add governed drafting and the Tasks approval queue.** Start with a decision record. A permitted user requests a draft in chat, a named approver reviews its originating conversation and records a decision on the Task, and the approved version becomes authoritative through the repository service. Verify that a rejected or pending draft stays outside approved guidance, and that the audit trail identifies the requester and approver. [Governed write acceptance scenarios](specs/001-system-architecture/spec.md#user-story-2---submit-a-change-through-approval-priority-p1)
3. **Add the launch Dashboard and Task notifications.** Put pending decisions and recorded blockers first, followed by the approved goal targets and model status. Use [recorded programme state](specs/001-system-architecture/spec.md#fr-038) for figures and show missing KPI values as unmeasured. Once the queue is reliable, add one urgent email per qualifying Task and a daily digest of outstanding Tasks. Emails link back to the Task. [Task notification requirements](specs/001-system-architecture/spec.md#fr-041)
4. **After the first team release, add Projects, then general conversation sharing.** Projects add pinned sources, instructions and a default persona with existing document access rules. Before enabling sharing, settle and test what a viewer can see in earlier responses when their document access differs from the creator's. [Project and conversation requirements](specs/001-system-architecture/spec.md#functional-requirements)

### Approved first team release scope

Milestones 1–3 are approved for the first team release. Team members can sign in, ask cited questions in private conversations, request a draft decision record, and track it in Tasks. Authorised approvers can review the originating conversation, decide on the Task, and publish the approved record through the workflow. The Dashboard shows what needs attention and the approved Vision 2040 targets. Urgent Task emails and the daily digest bring users back to the queue.

Projects, general conversation sharing, full programme reporting, and the broader Tasks workflows for follow-ups, reviews and assignments follow the first release. Approver access to the originating conversation ships with the approval workflow. The [feature specification](specs/001-system-architecture/spec.md) remains the reference for the full product scope.

## Verification

Restructure passes link check, `mkdocs build --strict` and Graphify refresh with no broken references; indexer output is spot-checked against hand-read conversations; every mined document traces to a `conversation_id`; no existing authoritative document is modified during mining; Ask Erwin answers are citation-checked and status-filtered before any write path is enabled.
