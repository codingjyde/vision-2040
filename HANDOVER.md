# Handover: mine the ChatGPT export

This session has one job: mine the ChatGPT export at
`C:\Users\jide\Downloads\JydeGPT` (project: Rhema Nigeria Vision 2040)
and put the essence of it into this repository. Nothing else. Other
work continues in a separate session; do not take on Ask Erwin spec,
mockup, or architecture work from this session.

Paste the prompt below into a new session in
`\\wsl.localhost\Ubuntu\home\jide\code\vision_2040`.

---

## Prompt

You are mining a ChatGPT export into the Rhema Nigeria Vision 2040
repository. Read `AGENTS.md` first and obey its writing style and
versioning rules. Do not attach PDFs to the chat model: this provider
rejects `file` parts. Put PDFs in the workspace and read them with the
PDF viewer / Read tool instead. Git on this WSL-mounted path needs
`git -c safe.directory='*'` (and `core.longpaths=true` for deep paths).
Graphify is mandatory: run `graphify query "<term>"` from the repo root
in WSL before broad searches, and refresh the graph after substantial
changes.

### Your only task

Mine `C:\Users\jide\Downloads\JydeGPT`, essence only. Vision 2040 files
were developed in conversations with ChatGPT under the project name
"Rhema Nigeria Vision 2040". Extract the essence — thoughts, ideas,
files, decisions, open questions — and put it into this repository in
the right place, following the repository's structure (content lives
under `corpus/`; the MkDocs site is `docs/`).

Rules for the mining:

- Essence only. Do not copy raw chat dumps, project metadata, or
  private conversation scaffolding into the repo. Summarise decisions,
  ideas, and documents; cite the conversation as provenance where it
  helps.
- Do not invent organisational facts. If the export and the repo
  disagree, record the disagreement (see conflict register below)
  rather than picking a winner.
- Respect the single source of truth. `corpus/sources/vision-2040-goals.md`
  (v1.0.0, Approved) is authoritative for the 15 goals and their
  numbering; other documents reference it, not redefine it. Do not
  create a second goals list.
- Where a mined item duplicates existing repo content, do not add a
  duplicate: note it in the change log and move on.
- Use British English. New documents start at version 1.0.0, status
  Draft unless the user approves otherwise. Do not release documents
  automatically.

### First actions

1. Confirm you have read this file and `AGENTS.md`, and state the
   current git status.
2. Inspect the export: file types, sizes, conversation counts, and
   which conversations belong to the Rhema Nigeria Vision 2040
   project. Report what you find before mining anything.
3. Create the conflict register at `docs/conflict-register.md` and the
   change log at `docs/change-log.md` (see below).
4. Ask the user to confirm the mining approach before extracting.

### Conflict register

Create `docs/conflict-register.md` on your first pass. Conflicts are
captured, not resolved: keep mining, record the conflict, and the user
will review the register after the import is finished.

- Scan as you go for pairs of documents whose guidance conflicts:
  different definitions of the same term, contradictory governance or
  decision rights, competing frameworks, superseded material still
  presented as current, or a mined item that contradicts an existing
  document.
- For each conflict, record: an ID (`CONFLICT-001`, ...), the file
  paths of every document involved, a one-paragraph description of the
  conflict, which document currently wins and why (if known), and a
  status of `Open` or `Resolved`.
- Do not stop mining to resolve a conflict, and do not edit either
  document to resolve it during the import. Capture it and continue.
  Resolutions happen after the import, in a separate working session
  on the register.
- When a conflict is later resolved, update its status in the register
  in the same change that fixes the documents, and log the resolution
  in the change log.

### Change log

Create `docs/change-log.md` and maintain it for the life of the
session. Append one entry per change, newest first: date, files
changed, what changed, and why (decision, request, or fix). This log
is a working record for the user, not a substitute for git history.

### Working rules

- You decide if and when to commit. Prefer committing coherent,
  reviewable chunks (one conversation family or one document family
  per commit) and report each commit you make. Do not push unless
  the user asks.
- Do not take on work outside the mining task. If you find something
  that belongs to another workstream, note it in the change log and
  leave it.

---

## Notes for the human

- This file is scoped to the mining session only. Other work continues
  in the current session; keep the two apart.
- The mining session should report its conflict register to you after
  the import, so conflicts can be reviewed then — not during.
- Keep this file current only if the mining task itself changes.
