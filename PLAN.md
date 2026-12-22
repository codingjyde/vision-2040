# Plan: Restructure the repo, mine the ChatGPT export, then build Ask Erwin

Status: Draft — approved for writing to the repository on 2026-12-20. No work has started beyond this file.

## Context

The repo is a mostly scaffold organisational knowledge base (Leadership Handbook is the only substantial content; ~50 stub indexes; only 9 of 142 Markdown files have machine-readable frontmatter). The ChatGPT export at `C:\Users\jide\Downloads\JydeGPT` holds the drafting history behind much of it, but has no project membership metadata, so identification must be by ranked title/content search.

The repo's bigger purpose: it is the backend for **Ask Erwin**, a team-facing ChatUI powered by GPT 6 Luna (hosted-only) that answers historical questions, recommends future action, and takes in new data. An architecture package already exists (`organisational-intelligence-platform-architecture/`, ARCH-001–016 approved, ARCH-017–030 pending: Git as document source of truth, PostgreSQL operational layer, controlled repository service, YAML frontmatter indexed on commit, per-document access control, Google Auth + role mapping + CASL, approval chains, five personas, Mastra). Decisions taken: build on that package, don't redo it; team only, per-document access; full read-write from day one — read as chat submissions going through the repository service with approval chains, never direct writes to `main`.

## Phase 0 — Restructure into three root folders

Root will contain only three non-dot folders: **`docs/`, `code/`, `corpus/`** (plus dot-folders such as `.git/`, `.github/` and root infrastructure files: `AGENTS.md`, `ORG.md`, `README.md`, `mkdocs.yml`, `requirements.txt`, `scripts/`).

- `docs/` — Ask Erwin specifications. Note: `docs/` currently is the MkDocs site source (`docs/index.md` etc., built by `mkdocs.yml`). Specs go in `docs/ask-erwin/` (and other subfolders as needed) so they are not picked up as published site pages; the MkDocs nav stays curated. This preserves the "docs = specs" intent without breaking the existing site build.
- `code/` — Ask Erwin source code (Node.js + Mastra backend, repository service, ChatUI), added when implementation starts. No code exists yet.
- `corpus/` — **every** other existing non-dot folder moves here via `git mv` (preserves history): `programme/`, `capabilities/`, `guides/`, `governance/`, `policies/`, `playbooks/`, `procedures/`, `principles/`, `decisions/`, `registers/`, `templates/`, `glossary/`, `knowledge/`, `references/`, `archive/`, `sources/`, `decks/`, `living-word-missions-audio/`, `organisational-intelligence-platform-architecture/`, `_deckbuild/`. All internal relative Markdown links, `mkdocs.yml` nav, `scripts/check_markdown_links.py` coverage and Graphify are updated in the same change, and the link check plus `mkdocs build --strict` must pass before this phase is considered done.
- Record working-tree state first (`git -c safe.directory="*" status`); several areas are untracked. Verify the repo is private (ARCH-010) and decide whether the architecture package is committed or kept as a local handover.

## Phase 1 — Metadata normalisation (precondition for Ask Erwin)

Adopt the Leadership Guide frontmatter schema repo-wide (id, title, workstream, version, status from the `AGENTS.md` lifecycle, owner, dates, classification/visibility, related documents, provenance), add a frontmatter validation script alongside `scripts/check_markdown_links.py`, and wire both into CI. Without this, retrieval cannot reliably filter approved guidance from drafts and scaffolds.

## Phase 2 — Mine the ChatGPT export (one workstream at a time)

1. Build a stdlib-only indexer (`scripts/chatgpt_mine.py`, run with `-I` from outside the export directory): parse all 55 shards with real JSON parsing, linearise via `current_node` → `parent`, exclude `reasoning_recap`/`thoughts`, dedupe branches, rank by title match, "Vision 2040" body density, Vision-2040-named attachments, message count and date; resolve attachments via `attachments[].mime_type`/`name`.
2. **Gate:** present the ranked pilot list (recommended pilot: Governance & Leadership) for approval before extracting.
3. Classify essence into: decisions/rationale → `corpus/decisions/`; stable models → `corpus/capabilities/<workstream>/`; execution material → `corpus/programme/vision-2040/`; source summaries/synthesis → `corpus/sources/chatgpt-export/` (following the `sources/residency-curriculum/` precedent, citing `conversation_id` and date); open questions → source notes only. Every new document gets full frontmatter, Document Control and Revision History, starts at 1.0.0 as `Draft`/`Proposed`, British English, relative links. No raw transcripts enter the repo.
4. **Conflicts (non-blocking, as decided):** keep the existing authoritative document unchanged, write the chat-derived version separately as `Proposed`, log it in a conflicts register under `corpus/sources/chatgpt-export/`, and present a consolidated conflicts list at the end of the pilot.
5. Verify: link check, frontmatter check, `mkdocs build --strict` if a `docs/*.md` stub is touched, `graphify update .` in WSL. Repeat for the remaining eight workstreams, ending with the consolidated conflicts and decisions-required list and a separate, explicitly approved cleanup of versioning/metadata inconsistencies.

## Phase 3 — Retrieval foundation (ARCH-022)

Decide ARCH-022 (search/retrieval) and ARCH-017/018 before ChatUI code: extraction for PDF/DOCX/PPTX/XLSX, chunking, embeddings, and a regenerable index fed by frontmatter (Git → repository service → PostgreSQL, ARCH-001/005). Retire or explicitly exclude scaffold stubs from default retrieval; dedupe `corpus/guides/leadership-handbook-msword/` against the Markdown guides.

## Phase 4 — Ask Erwin: read first, then governed write

- **Read path:** single conversational interface with the five ARCH-011 personas (Knowledge, Programme, Strategy, Governance, Executive Assistant), citation-first answers (document, status, version), status-aware behaviour (drafts flagged, superseded material warned against, scaffolds never answer as fact). "Recommend future action" is grounded only in approved playbooks, plans and procedures — until those exist, Ask Erwin says so.
- **Write path (full read-write, governed):** chat intake creates a draft Markdown document on a branch via the repository service, validated by CI, committing only after the ARCH-009 approval chain for that document's access class completes, with a full audit trail. Ideas to evaluate: "capture a decision", "log a risk / meeting outcome", "draft a document from chat", "what changed since…?", "who owns / who approves this?", "verify this claim", and workstream status briefings for the PMO.

## Verification

Restructure passes link check, `mkdocs build --strict` and Graphify refresh with no broken references; indexer output is spot-checked against hand-read conversations; every mined document traces to a `conversation_id`; no existing authoritative document is modified during mining; Ask Erwin answers are citation-checked and status-filtered before any write path is enabled.
