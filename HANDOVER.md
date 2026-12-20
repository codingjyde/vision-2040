# Handover: start a fresh session on this repository

Paste the prompt below into a new session in `\\wsl.localhost\Ubuntu\home\jide\code\vision_2040`
(or point it at this file). It is self-contained: it states what is done,
what is decided, and what is still open, so the new session does not have
to re-derive them.

---

## Prompt

You are continuing work on the Rhema Nigeria Vision 2040 repository.
Read `AGENTS.md` first and obey it: British English, single source of
truth, no invented organisational facts, stop and ask before breaking
changes, and lead with problems before positives when the user shares a
plan. Graphify is mandatory: run `graphify query "<term>"` from the repo
root in WSL before broad searches, and refresh the graph after
substantial changes. Git on this WSL-mounted path needs
`git -c safe.directory='*'`.

### Where things stand (2026-12-20)

- The repository was restructured: the former top-level folders now live
  under `corpus/`. The MkDocs site is `docs/` (mockups and platform
  design material), not `corpus/docs/`.
- Ask Erwin (organisational intelligence platform) is in spec stage:
  `specs/001-system-architecture/spec.md` (Draft), constitution
  `.specify/memory/constitution.md` v1.1.0, glossary `docs/glossary.md`.
  Mockups: `docs/dashboard.html`, `docs/login.html`, `docs/mockup.html`.
  Serve them with `python3 -I -m http.server 8080` from `docs/` in WSL
  and open `http://127.0.0.1:8080/dashboard.html`. Do NOT attach PDFs to
  the chat model: this provider rejects `file` parts. Put PDFs in the
  workspace and read them with the PDF viewer / Read tool instead.

### Decisions already made (do not re-open without user direction)

1. Conversations last indefinitely; no automatic expiry (FR-020).
2. Terms: Request, Response, Conversation, Conversation Group, Task,
   Project, Prompt. A Conversation belongs to at most one Project and
   at most one Conversation Group (FR-032, FR-033). Groups are filing
   only; Projects change answering context (pinned documents, default
   persona, custom instructions), still Access-Class filtered.
3. Conversation sharing: private to creator by default; creator grants
   read-only or read-write (add Requests only) to any Ask Erwin user;
   sharing never changes document access (FR-030). Approvers of a Task
   arising from a conversation may view it, but their opinions go on
   the Task / approval record only, never in the conversation (FR-031).
4. Models (ARCH-016 amended 2026-12-20): NVIDIA NIM via build.nvidia.com
   is the server default; GPT 6 Luna via OpenRouter is fallback and
   permanent back-up, switchable without a code change; every Response
   identifies its model. BYOM only through the repository-service
   gateway, vaulted keys, versioned whitelist (Trusted / Unverified /
   Blocked), admin approval task for non-whitelisted models, 40 RPM
   server-side queue instead of 429s (FR-017, FR-028; see
   `docs/arch-016-amendment-byom.md`). Local inference prohibited.
5. `corpus/sources/vision-2040-goals.md` is v1.0.0, Approved, single
   source of truth for the 15 goals. The dashboard goal tracker shows
   "No baseline" everywhere: no current values exist in the repo, and
   goals 6, 11, 13, 14 are qualitative as written (FR-027).
6. Interface: three top-level tabs — Dashboard, Conversations, Tasks;
   selecting a tab switches the whole page. Header shows only the
   wordmark and the signed-in user, right-aligned (FR-021, FR-029).

### Open items

- ARCH-022 (search and retrieval), ARCH-025 (deployment and hosting),
  ARCH-021 (UX detail) are undecided and block building the ChatUI.
  Flag dependencies; do not invent the decisions.
- Stage 3: mine the ChatGPT export at `C:\Users\jide\Downloads\JydeGPT`
  (Rhema Nigeria Vision 2040 project) essence-only into the repo.
  Tracked in `PLAN.md`; not started.
- Baselines for the 15 goals do not exist; measurable definitions for
  goals 6, 11, 13, 14 are needed before progress can be tracked.
- ARCH-017 to ARCH-030 generally remain pending except ARCH-016 above.

### Working rules for this session

- Prompt the user at points where a commit seems in order; do not
  commit silently, and do not push unless asked.
- Before modifying a document, check for conflicts with other documents
  and with the single source of truth. If there is a conflict, stop,
  explain, and wait.
- Verify graph findings against the source files before acting on them.
- When finished, run the AGENTS.md final review: does this strengthen
  the repository, is it consistent, have I introduced duplication, does
  another document also need updating?

First action: confirm you have read this file and `AGENTS.md`, state the
current git status, and ask what to work on next.

---

## Notes for the human

- Keep this file current at each handover; it is a snapshot, not a log.
- It lives at the repo root and is committed, so a fresh session in a
  clean checkout can find it immediately.
- The prompt deliberately does not restate `AGENTS.md`; it points at it.
  If `AGENTS.md` changes, update only the pointer, not the copy.
