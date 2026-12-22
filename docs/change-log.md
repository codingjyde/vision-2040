# Change Log: ChatGPT Export Mining

## Document Control

| Field | Detail |
|-------|--------|
| Document | Change Log: ChatGPT Export Mining |
| Version | 1.0.1 |
| Status | Draft |
| Owner | Repository steward |
| Last Updated | 2026-12-22 |
| Supersedes | None |

## Purpose

Working record of the mining session that imports the essence of the
ChatGPT export at `C:\Users\jide\Downloads\JydeGPT` into this
repository. One entry per change, newest first: date, files changed,
what changed, and why (decision, request, or fix). This log is a
working record for the user, not a substitute for git history.

## Entries

### 2026-12-22

- Files changed: `corpus/sources/vision-2040/` (created:
  `Vision-2040-The-Execution-Plan-v0.5_updated.pdf`); `docs/conflict-register.md`;
  `docs/change-log.md`.
- What changed: Approved Execution Plan v0.5 with corrections. Created a
  corrected copy with a controlling-reference note on page 11 stating that
  approved Vision 2040 Goals v1.1.0 are authoritative and the table is a
  summary only. The original v0.5 PDF is preserved. Updated CONFLICT-003
  to Resolved and recorded the approval.
- Why: User decision. Approve with corrections.

### 2026-12-21

- Files changed: `corpus/sources/ignite-life/` (created:
  `index.md`, `Ignite-Life-2025-Big-Book.pdf`); updated
  `corpus/sources/vision-2040/index.md`; `docs/change-log.md`.
- What changed: Imported the Ignite Life 2025 Big Book from
  `D:\backup\Downloads\IgniteLife2025BigBookDigitalVersion.pdf`
  (4,878,010 bytes, matching the export attachment reference).
  The binary was absent from the ChatGPT export. Removed it
  from the unavailable list in the Vision 2040 sources index.
- Why: Request. Supplied file.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `Management-Financial-Health-Review-v0.1.pdf`, updated
  `index.md`); `docs/change-log.md`.
- What changed: Imported `Management Financial Health Review
  v0.1.pdf` from the ChatGPT export.
- Why: Request.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `IRBTC-Expansion-Guidelines-for-International-RBTCs-202606.pdf`,
  `Cleaning-Up-How-We-Collect-Fees-v0.1.pdf`,
  `Accounting-Best-Practices-v0.1.pdf`, updated `index.md`);
  `docs/change-log.md`.
- What changed: Imported three further Vision 2040 source PDFs
  requested by the user. Three other requested files (Ignite
  Life 2025 Big Book, Ministry Systems Residency vision
  document 0.1, Expansion Programme Leadership Training and
  Mentorship v0.3) are referenced in conversation attachments
  but their binaries were not included in the ChatGPT export;
  recorded as unavailable in the sources index. The adjacent
  `Management Financial Health Review v0.1.pdf` is present in
  the export but was not requested and was not imported.
- Why: Request. Attachment import pass.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/study-guides/`
  (created: `index.md`,
  `Reverse-Engineering-Vision-2040-Study-Guide-v0.2.md`,
  `Training-the-Leaders-Who-Will-Execute-Vision-2040-v0.1.md`,
  `Vision-2040-The-Execution-Plan-v0.4.md`); updated
  `corpus/sources/vision-2040/index.md`; `docs/change-log.md`.
- What changed: Imported the full study guide texts. The
  Reverse-Engineering v0.2 and Training the Leaders v0.1 texts
  were copied from export attachments found in the
  `Create Branded Documents` conversation. The Execution Plan
  v0.4 text was extracted from the assistant turn of
  2026-12-16 08:42 in the `Vision 2040: The Execution Plan`
  conversation; it is one version ahead of the preserved PDF.
  Swept all 5,446 conversations again using user-message
  signals and attachment names (75 candidates). The only
  substantive new find was the study guide texts above; the
  remaining candidates were already mined, StewardCentre
  product work, or false positives. The `Case Study
  Guidance`, `Prepare Alumni Presentation Content` and
  `Review Retreat Materials` conversations were reviewed and
  left unmined as presentation and case-study work.
- Why: Request. Study guide texts first, then the
  below-threshold sweep. Attachments were previously imported
  conservatively: only Vision 2040 programme PDFs, deduplicated
  by hash, latest version per document. Product decks, books,
  images, media and files already in the repository were
  excluded; working decks were noted as unmined.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `head-of-department-expansion.md`,
  `rhema-leadership-pipeline-collaboration.md`,
  `campus-conference-records.md`, updated `index.md`);
  `docs/change-log.md`.
- What changed: Deferred candidates pass, per user instruction.
  Added a source summary of the January 2026 Head of Department,
  Expansion job description (marked superseded by Decision
  0001). Added a record of the RHEMA Leadership Pipeline
  correspondence with Amelia and the Worldwide Task Force:
  outgoing request (9 January 2026), reply substance from the
  assistant's summary of the email thread, and the April 2026
  proposal submission. Added reference data preserving the
  59-row campus table with conference Friday dates and their
  verification status.
- Why: Request. The original `.eml` files were not preserved in
  the ChatGPT export, so the correspondence is recorded from
  the assistant's summary and the drafts, not the raw emails.
  Contact details from the outgoing draft were omitted. The
  campus table counts were reconciled by hand (59 rows).

### 2026-12-20

- Files changed: `docs/change-log.md` only (plus a Graphify
  refresh of `graphify-out/`, which is gitignored).
- What changed: Final mining pass closed. Ran `graphify update .`
  after the five chunks; the graph grew from 1,295 to 1,708 nodes
  and the new `corpus/sources/vision-2040/` documents are indexed.
  The conflict register stands at eight open conflicts
  (CONFLICT-001 to CONFLICT-008) for the user's review. Mining is
  complete for the 206-conversation content scan; deferred
  candidates are listed in the 2026-12-20 entry above.
- Why: Request. Graphify refresh after substantial changes, per
  `AGENTS.md`.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `financial-transformation-evidence.md`, updated `index.md`);
  `docs/change-log.md`.
- What changed: Fifth mining family. Wrote a source summary of
  the December 2026 financial transformation evidence gathered
  for the Board Finance sub-committee, and the Northern Nigeria
  strategy draft (Goal 5 and Goal 9).
- Why: Request. Fifth mining chunk. Reviewed and deferred the
  remaining low-signal candidates: Volunteer Directorate
  Proposal, Church Growth Systems, Reducing Wage Bill Functions,
  Increase Fees Sustainably, Vision 2040 Job Description,
  RHEMA Nigeria Leadership Pipeline, EOS Framework for Rhema,
  Leadership Pipeline Course Pilot, Campus data summary,
  Scriptures for Vision 2040, 2026 Department Goals, Item 4
  review and Profit Centre Accounting Deck. These are
  operational explorations, role drafts or event-date lookups
  rather than Vision 2040 programme documents; the underlying
  conversations remain in the export for a future pass if the
  user wants them. The 206-hit content scan was the scope
  boundary; conversations with fewer than three Vision 2040
  mentions and no Vision 2040 title were not mined.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `Vision-2040-Church-Planting-and-Missions-Residency-Full-Proposal-v0.2.pdf`,
  `grant-packages-and-financial-policy.md`, updated `index.md`);
  `docs/change-log.md`.
- What changed: Fourth mining family. Wrote a source summary of
  the Church Planting Growth Fund grant package (24-month
  Residency, urban and rural tracks; pitch declined 8 September
  2026), the January 2026 financial health analysis and monthly
  performance review policy, the December 2025 goal reviews
  (proposed Rhema Family definition), and the Strategy Lead
  justification.
- Why: Request. Fourth mining chunk. The Knowledge Migration
  conversation was reviewed and left unmined: it concerns the
  repository's own P02/P03 knowledge extraction work, not Vision
  2040 programme essence. The Leadership Commitment Concerns
  conversation was recorded only at the level of a governance
  fact (CTP/Expansion Team responsibility without authority over
  other department heads); the message draft itself was not
  copied into the repository.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `restructuring-and-regional-structure.md`, updated `index.md`);
  `docs/change-log.md`.
- What changed: Third mining family. Wrote a source summary of
  the April 2026 restructuring decks (pioneer model, real estate
  proposal, West Africa scope, PMO, checklists not SOPs), the
  November 2026 Regional Operating Structure decision (Option A,
  twelve direct reports, instructor development split), and the
  December 2026 departmental reports (Rhema App v1, Gwa and Warji
  missions fields, Bayelsa operational, PFN Lagos not).
- Why: Request. Third mining chunk. No new conflicts recorded;
  the pioneer model and West Africa scope are open questions,
  recorded in the source summary rather than as conflicts, since
  no repository document contradicts them yet.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (added
  `Building-the-Operating-System-for-Vision-2040-v0.2.pdf`,
  `first-100-days-and-financial-baseline.md`, updated `index.md`);
  `docs/conflict-register.md`; `docs/change-log.md`.
- What changed: Second mining family. Wrote a source summary of
  the First 100 Days action plan, the financial baseline, the
  leadership development assignments and the intentional culture
  frame. Added the Operating System management reference guide
  (v0.2) PDF. Recorded CONFLICT-007 (nine versus eight
  workstreams, a breaking change decided in chat on 2026-12-17
  but not applied to repository documents) and CONFLICT-008
  (study guide labelled both v0.2 and v1.1; identical file).
  Verified the Regional Operating Structure memo directly from
  the preserved PDF.
- Why: Request. Second mining chunk after approach confirmation.
  Duplicate handling: the 2023–2025 financial statements and the
  2026 workbooks already exist in `corpus/sources/finance/`, so
  only the analysis was recorded, not the files. The seven
  Vision 2040 deck files uploaded in the Financial Analysis
  conversation (PMO working deck, restructuring phase deck,
  v0.1, v0.2, vNext) were noted and left unmined; they are
  working decks, not approved sources.

### 2026-12-20

- Files changed: `corpus/sources/vision-2040/` (created: `index.md`,
  `management-retreat-2026-study-guides.md`, seven source PDFs);
  `corpus/sources/index.md`; `docs/conflict-register.md`;
  `docs/change-log.md`.
- What changed: First mining family. Copied seven deduplicated
  Vision 2040 source PDFs into `corpus/sources/vision-2040/`,
  verified by SHA-256 against the export originals. Wrote a source
  summary of the three Management Retreat 2026 study guides. Recorded
  six conflicts (CONFLICT-001 to CONFLICT-006). Reviewed the
  `Vision 2040 Review Assistance` conversation as a duplicate: its
  Leadership Guides already exist in
  `corpus/guides/leadership-handbook/`. Reviewed the two retreat
  theme conversations as programme logistics with no further
  repository essence.
- Why: Request. First mining chunk after approach confirmation.
  Duplicate handling: the IRBTC September 2026 figures were already
  in the monthly register, so only the PDF was added. The
  `rhema-people-overview.pdf` and `rhema-aftergrad-overview.pdf`
  attachments were left out: product overviews, not Vision 2040
  programme documents. The StewardCentre sales material was left
  out for the same reason.

### 2026-12-20

- Files changed: `docs/conflict-register.md`, `docs/change-log.md`
  (created).
- What changed: Created the conflict register and this change log
  before any extraction, as specified in `HANDOVER.md`.
- Why: Request. HANDOVER first actions, steps 3 and 4.

### 2026-12-20

- Files changed: None (inspection only).
- What changed: Inspected the export. 55 shards, 5,446 conversations,
  53,636 messages, 897 `.dat` attachments (578 mapped to filenames,
  including 93 PDFs). The export schema has no project field, and the
  only `project_enabled` conversations (20) concern a different
  project (app and database work, April to July 2025). Vision 2040
  conversations therefore have to be identified by content: 206
  conversations mention "Vision 2040" at least three times or "Rhema"
  at least five times.
- Why: Request. HANDOVER first actions, step 2. Report made before
  mining anything.

## Revision History

| Version | Summary |
|---------|---------|
| 1.0.0 | Initial draft. Created at the start of the ChatGPT export mining session. |
| 1.0.1 | Recorded Execution Plan v0.5 approval with corrections. |
