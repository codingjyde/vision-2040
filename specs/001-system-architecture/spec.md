# Feature Specification: System Architecture and Repository Service

**Feature Branch**: `001-system-architecture`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "System architecture and repository service for Ask Erwin: single Node.js monorepo with logical modules (web, repository-service, retrieval, agents, worker, common) selected by MODE, Git as authoritative document store, PostgreSQL operational state, controlled repository service enforcing per-document access, frontmatter parsing on commit, approval workflows, and audit trail. Implements ARCH-001 to ARCH-009 and ARCH-012. Do not decide ARCH-017 to ARCH-030; flag dependencies instead."

The original brief above is retained as the starting scope. This draft also specifies behaviour for the subsequent decisions recorded in the [architecture decision register](../../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md).

## User Scenarios & Testing

### User Story 1 - Ask a question and get a cited answer (Priority: P1)

A team member asks Ask Erwin a question about Vision 2040. Erwin answers from documents the user is permitted to see, states whether each source is approved, draft, or superseded, and cites the exact document, status, and version.

**Why this priority**: This is the core value of the platform. Without it, no other feature matters.

**Independent Test**: With a small set of approved and draft documents, a user asks three questions; every answer cites only documents in their access class and labels drafts as drafts.

**Acceptance Scenarios**:

1. **Given** a user signed in with a workstream role, **When** they ask a question covered by an approved document, **Then** the answer cites that document with its status and version.
2. **Given** the only matching document is a draft, **When** the user asks, **Then** the answer labels it as a draft and does not present it as approved guidance.
3. **Given** a matching document exists outside the user's access class, **When** the user asks, **Then** it is not used and the answer does not reveal its existence beyond an access note.

---

### User Story 2 - Submit a change through approval (Priority: P1)

A team member asks Erwin to create or change a document. Erwin prepares a draft, the change is reviewed by the required approver, and only then does it become authoritative. Every step is recorded.

**Why this priority**: The platform must accept new data without corrupting the single source of truth. This is the write path.

**Independent Test**: Submit a new decision record; verify it is not authoritative until approval, and that the audit trail shows author, approver, and timestamps.

**Acceptance Scenarios**:

1. **Given** a user without write permission for a document type, **When** they request a change, **Then** the request is refused with the reason and no draft is created.
2. **Given** a permitted user submits a draft, **When** the required approver has not yet approved, **Then** the document is not visible as authoritative.
3. **Given** all required approvals are recorded, **When** the workflow completes, **Then** the document becomes authoritative and the full history is auditable.

---

### User Story 3 - Metadata stays trustworthy (Priority: P2)

Every document carries machine-readable metadata that the platform can filter and display. When a document is committed, its metadata is validated and indexed, so answers can distinguish approved guidance from drafts and scaffolds.

**Why this priority**: Without trustworthy metadata, citation and access filtering fail silently.

**Independent Test**: Commit a document with missing or invalid metadata; verify it is rejected or flagged, and that a valid document is immediately filterable by status and workstream.

**Acceptance Scenarios**:

1. **Given** a document missing required metadata, **When** it is submitted, **Then** validation fails with the specific missing fields.
2. **Given** a valid document, **When** it is committed, **Then** it is searchable and filterable by status, workstream, and owner.

---

### User Story 4 - Operate locally with one command (Priority: P3)

A developer runs the whole platform locally with a single start command, and can run individual parts separately when a part needs isolation or independent scaling.

**Why this priority**: Developer productivity, but not required for the first user-visible value.

**Independent Test**: Start the platform locally with one command and ask a question; then start only the chat-facing part and confirm it responds without the background worker.

**Acceptance Scenarios**:

1. **Given** a fresh checkout, **When** the developer runs the documented start command, **Then** the platform serves questions without additional manual steps.
2. **Given** a developer selects a single-part mode, **When** they start it, **Then** only that part runs.

---

### User Story 5 - Organise conversations into groups (Priority: P2)

A user groups conversations by topic in a Conversation Group, and opens any
conversation from the Conversations tab. Groups are organisational only;
they carry no scope or access rules.

**Why this priority**: Without grouping, a long-lived conversation history
becomes unusable. Projects (scoped knowledge bases) are a separate feature.

**Independent Test**: Create a Conversation Group, move two conversations
into it, and confirm both open correctly and that grouping does not change
which documents Erwin may use.

**Acceptance Scenarios**:

1. **Given** a Conversation Group exists, **When** the user opens the
   Conversations tab, **Then** the group's conversations are listed under
   the group, collapsible, with the active conversation highlighted.
2. **Given** a conversation is placed in a group, **When** the user asks a
   request in it, **Then** the answer uses the same access filtering as an
   ungrouped conversation.
3. **Given** no conversations have been started yet, **When** the user opens
   the Conversations tab, **Then** the empty workspace displays the `120px`
   Erwin avatar, `Conversation Groups` and `Ungrouped Conversations` sections
   without starter cards or a duplicate `+ New Conversation` button.
4. **Given** an active conversation, **When** the user reads and sends
   messages, **Then** the header and composer remain pinned with a vertical
   scroller on the Requests/Responses pane, completed requests remain visible
   in the timeline immediately without requiring a reload, Erwin responses
   render as Markdown, the composer displays the active model as a read-only
   indicator (preferring the latest non-`none` serving model, otherwise
   `chatModel` from `GET /api/me`), each request and response provides a
   compact copy-to-clipboard button, each user request displays the speaker's avatar and display name (matching Erwin's byline and `32px` avatar; sourced from `GET /api/me` for the current single-owner phase so the layout is ready for per-request author attribution in future multi-user conversations), the pane auto-scrolls to the bottom
   when a request is sent, incoming responses stream token-by-token into the
   active Erwin reply bubble as Markdown with a subtle typing cursor
   (respecting `prefers-reduced-motion`, clearing partial text if cancelled or
   failed, and never fighting manual upward scrolling during streaming), and
   when a live response completes it scrolls so the whole response is visible
   (or aligns the beginning of the response at the top of the pane if it is
   taller than the visible area).
6. **Given** an active or completed conversation, **When** the user interacts
   with chat controls, **Then** they can stop an active generation via a Stop
   button (`POST /api/operations/:id/cancel`), retry a failed request or
   regenerate a completed response, edit and resend a previous prompt or copy
   it to the composer (creating a fresh request without rewriting audit
   history), rename the conversation inline (with best-effort concise
   auto-titling after the first reply), and copy fenced code blocks via a
   header bar showing the optional language label.
7. **Given** a long or power-user conversation session, **When** the user uses
   Wave 2 controls, **Then** they can run `/compact` to create a compaction
   checkpoint (shown as a timeline divider while keeping full history intact)
   and see a live context-usage indicator; open a keyboard-navigable
   slash-command menu (`/compact`, `/web`, `/new`, `/export`, `/help`) by
   typing `/` in the composer; toggle opt-in web search when the `web_search`
   feature flag is enabled; attach UTF-8 text files or pasted snippets via
   drag-and-drop or paste with an explicit `team` or `workstream`
   classification (and remove them before or after sending); view timestamps on
   both requests and responses; see a model switcher when permitted by
   policy/BYOM (staying read-only otherwise); and use keyboard shortcuts
   (`Ctrl/Cmd+K` to focus search, `Ctrl/Cmd+Shift+O` for a new conversation,
   and `Esc` to stop an active generation).
8. **Given** a grounded or completed Erwin reply, **When** the user uses Wave
   3 controls, **Then** inline numeric citation markers (`[1]`, `[2]`) and
   citation chips open an access-checked source preview side panel backed by
   `GET /api/sources/:documentId` (showing an unavailable message if access is
   missing or revoked), and non-withheld replies offer a **Create Decision
   Draft** action (gated by the `decision_drafts` feature flag) that opens a
   form pre-filled with the reply text, requires an explicit workstream and
   document type, calls `POST /api/conversations/:id/decision-drafts`, and
   links to the resulting Task in the Tasks queue.
5. **Given** a multi-turn conversation, **When** the user sends a follow-up
   request, **Then** the worker sends a stable, append-only prompt prefix
   (static system instruction, followed by permission-checked prior turns
   oldest to newest, followed by the current user message and any retrieved
   passages) so providers can cache the prefix without leaking revoked sources.
6. **Given** the `web_search` feature flag is enabled and a search provider is
   configured, **When** the user explicitly opts in to web search for a request,
   **Then** Erwin may invoke `web_search` and `fetch_url` within the per-turn
   cap and returns visited/cited pages separately under `webSources`, labelled
   in the UI as **External web sources** (distinct from approved Vision 2040
   repository `Sources:`).
7. **Given** the `web_search` feature flag is disabled, missing, or the search
   provider is unconfigured, **When** a request is submitted (even with
   `webSearch: true`), **Then** Erwin fails closed by attaching no external web
   tools and making no external search or fetch calls.
8. **Given** `fetch_url` is asked to retrieve a loopback, RFC 1918, link-local,
   cloud metadata, or private IPv6 target (or a URL that redirects to one),
   **When** the tool validates the destination and each redirect hop, **Then**
   the request is blocked before connecting and recorded in the audit log.
9. **Given** a request whose content class is `restricted` or otherwise not
   egress-eligible, **When** `web_search` is invoked, **Then** egress is denied
   before any external query leaves the server.

---

### User Story 6 - Work through a Tasks queue (Priority: P2)

A user opens the Tasks tab to see all pending work waiting on them:
approvals, follow-ups, reviews, and assignments. Selecting a task shows
its detail on the right, including the conversation that created it when
there is one, with a collapse control for that conversation.

**Why this priority**: Drafts awaiting approval and other follow-ups are
lost if they only appear inside a conversation. One queue makes pending
work visible.

**Independent Test**: Create a draft decision; confirm it appears in Tasks
with its originating conversation, status, approver, and document, and
that approving it records the approval in the audit trail.

**Acceptance Scenarios**:

1. **Given** a draft awaiting the user's approval, **When** the user opens
   the Tasks tab, **Then** the draft appears in the left panel and its
   detail appears on the right.
2. **Given** a task created from a conversation, **When** the user opens
   the task, **Then** the originating conversation is shown above the task
   detail, in the same chat format as the Conversations page, and can be
   collapsed with a small button in the top-right corner.
3. **Given** a task with no originating conversation, **When** the user
   opens it, **Then** the conversation section is omitted, not shown empty.

---

### Edge Cases

- A document's metadata changes status from Draft to Approved: answers must reflect the new status without stale caching.
- A user asks about a topic with no documents: Erwin must say so rather than inventing guidance.
- An approver is unavailable: the draft remains pending, visible as such, and does not expire silently.
- The hosted model is unavailable: users see an honest unavailable message; no local fallback is attempted.
- The NVIDIA default exceeds 40 requests/minute or returns a 429, timeout, or throttling response: the gateway queues the request with a wait message or falls back to GPT 6 Luna via OpenRouter, and records which model answered.
- A user requests a BYOM model that is not on the whitelist: an admin approval task is created and the request is not served by that model.
- Two users submit conflicting changes to the same document: the second submission must be flagged for review, not silently overwritten.
- A document is deleted or superseded: prior answers referencing it must be traceable to the superseded version.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST treat Git as the authoritative store for durable document content and a database as the store for metadata, operational state, identity, conversation history, and audit records.
- **FR-002**: Synchronisation MUST flow from Git to the database. The database MUST NOT hold document content that can diverge from Git.
- **FR-003**: Durable outputs generated from operational state (reports, handovers, lessons learned) MUST be committed back to Git as documents.
- **FR-004**: All access to the repository by users and agents MUST pass through a controlled repository service. Direct repository access by agents is prohibited.
- **FR-005**: The repository service MUST check permissions before any repository operation, including reads.
- **FR-006**: Access control MUST be per-document, with distinct read, write, and approve permissions. Access rules MUST be stored in machine-readable configuration.
- **FR-007**: Identity MUST be established by Google sign-in, with a separate mapping from email to organisational roles and workstream memberships.
- **FR-008**: Agents MUST inherit exactly the permissions of the user who invoked them. No privilege reduction or escalation is permitted.
- **FR-009**: Every repository operation MUST produce an audit record showing actor, action, authority, and whether it was user- or agent-initiated.
- **FR-010**: Every significant document MUST carry metadata in the document itself: owner, purpose, status, version, classification, workstream, related documents, approval status, review cycle, and provenance.
- **FR-011**: On commit, the repository service MUST parse and validate document metadata and update the searchable index.
- **FR-012**: Answers MUST cite the document, its status, and its version for every factual claim.
- **FR-013**: Answers MUST label drafts and superseded material as such and MUST NOT present scaffolds as facts.
- **FR-014**: Changes MUST pass through configurable approval chains stored in Git. A change MUST be committed as authoritative only after all required approvals are recorded.
- **FR-015**: Approval state MUST be persisted independently of any agent-framework lease or session.
- **FR-016**: The platform MUST expose a single conversational interface with five personas (Knowledge, Programme, Strategy, Governance, Executive Assistant), automatic intent detection, and mid-conversation switching.
- <a id="fr-017"></a>**FR-017**: All agent tasks MUST use hosted models only. Local inference is prohibited. The server default is a whitelisted NVIDIA NIM model via build.nvidia.com; GPT 6 Luna via OpenRouter is the fallback and permanent back-up. The gateway MUST be able to switch the default to the fallback without a code change, and every Response MUST identify which model answered.
- **FR-018**: The system MUST run as a single codebase with logical modules that can be started together or individually. Physical splitting into separate services requires a documented scaling or fault-isolation need.
- **FR-019**: The repository MUST remain private.
- **FR-020**: Conversation memory MUST be scoped per user. Conversations MUST last indefinitely with no automatic expiry. User preferences are retained indefinitely and workstream context until the workstream ends. Users MUST be able to view, export, and delete their own memory.
- <a id="fr-021"></a>**FR-021**: The interface MUST have three top-level tabs: Dashboard, Conversations, and Tasks. Selecting a tab MUST switch the whole page, not only a panel. Dashboard is a tab item, not a separate landing page.
- **FR-022**: Conversations MUST be groupable into Conversation Groups for organisation only. Groups MUST carry no scope, pinned documents, instructions, or access rules.
- **FR-023**: The Tasks page MUST show a task list on the left and the selected task's detail on the right. Tasks MUST include approvals, follow-ups, reviews, and assignments.
- **FR-024**: When a task was created from a conversation, the task detail MUST show that conversation, formatted as on the Conversations page, above the task detail, with a collapse control in the top-right corner of the conversation card.
- **FR-025**: The user-facing terms MUST be Request (user input), Response (Erwin reply), Conversation (collection of Requests and Responses on one page), and Task (pending work waiting on a person). Personas MUST NOT be presented as user-selectable modes; a persona name MAY appear as a label on a Response.
- **FR-026**: The Web UI MUST follow the [approved Erwin brand book](../../docs/brand/erwin-brand-book.pdf) and its [UI implementation reference](../../docs/brand.md). Use Erwin as the product name and wordmark, with Ask Erwin available as an action label. On introduction, show the approved descriptor. Use the approved palette, Adobe Garamond Pro Regular for the wordmark, and Manrope for headings, chat and interface text. Use the full avatar illustration on introduction and a close circular crop at 32 px or larger beside Responses. Show source and status together in plain British English.
- **FR-027**: The dashboard MUST show a 15 Year Goals tracker with all 15 goals, using the wording and numbering in the [approved Vision 2040 Goals](../../corpus/sources/vision-2040-goals.md) (current version at this revision: v1.1.0). The tracker MUST display targets only; no baselines exist yet, and no progress value or estimated progress MUST be shown until a recorded baseline exists. Goals that are qualitative as written (6, 11, 13, 14) MUST be flagged as needing a measurable definition before progress is tracked.
- <a id="fr-028"></a>**FR-028**: Users MAY bring their own model (BYOM) through the repository service gateway, which assembles the prompt, applies access filtering, runs post-hoc checks, and records the model used in the audit trail. BYOM keys MUST be stored server-side in a vault, encrypted at rest, never returned to the client and never logged. A BYOM model is usable only if it is on the authoritative model whitelist stored in PostgreSQL (`byom_model_whitelist`, amended 2026-12-25) with revision numbers, explicit per-destination approved content classes, and immutable transactional audit history; a non-whitelisted model MUST create an approval task for an admin, and a benchmark alone MUST NOT add a model. Whitelist tiers: **Trusted** (answer, draft, create tasks), **Unverified** (answer only, with a visible model badge), **Blocked** (refused; user offered the default model). The gateway MUST enforce a server-side 40 requests/minute limit for the NVIDIA account: requests that would exceed it MUST be queued with a wait message, not sent to receive an HTTP 429. On a 429, timeout, or throttling response, the gateway MUST fall back to GPT 6 Luna via OpenRouter and record which model answered. NVIDIA free-tier use is acceptable only while use remains non-commercial and within the cap; if volume grows or use becomes commercial, NVIDIA models MUST move to a paid or self-hosted endpoint.
- **FR-029**: The application header MUST show the Erwin wordmark and the signed-in user, right-aligned. Show model details in the Model status card.
- **FR-030**: A Conversation MUST be visible by default only to its creator. The creator MAY grant read-only or read-write access to any Ask Erwin user, and MAY revoke access. Read-write means only the ability to add Requests (and receive Responses) to the conversation; it MUST NOT allow renaming, moving, deleting the conversation, or changing access grants. Sharing a conversation MUST NOT change per-document access: documents remain filtered by Access Class, and agents acting on a shared Request inherit the invoker's permissions (FR-006, FR-008).
- **FR-031**: When a Request or Response in a Conversation triggers a request for approval, the person approving the resulting Task MUST be able to view the originating conversation. The approver's opinion MUST be recorded on the Task detail / approval record only; approvers MUST NOT post opinions into the conversation itself. The conversation remains the user's record, and the approval decision stays auditable (FR-009, FR-014, FR-024).
- **FR-032**: A Project is a scoped knowledge base for answering, not for filing: it carries pinned documents, a default persona, and custom instructions. A Conversation inside a Project MUST use the Project's pinned documents, default persona, and instructions when constructing the Prompt. Pinned documents MUST still be filtered by the asker's Access Class (FR-006); a pinned document the asker cannot see MUST NOT be used or revealed. If a pinned document is superseded, Answers MUST reflect the superseding version (FR-013).
- **FR-033**: A Conversation MUST belong to at most one Project and at most one Conversation Group. Project membership determines answering context; Conversation Group membership is organisation only and MUST NOT change retrieval, access, persona, or instructions (FR-022). Moving a conversation between Projects MUST change its answering context from that point; moving it between Groups MUST change nothing but filing.
- <a id="fr-034"></a>**FR-034**: Retrieval MUST be hybrid: full-text search plus vector embeddings over document chunks. Access Class filtering MUST be applied before ranking, so documents the asker cannot see never enter the candidate set. Answers MUST cite the document and version, not the chunk (FR-012). The [first-release retrieval design](retrieval-design.md) records extraction, chunking, embedding and index update choices. The [acceptance set](retrieval-acceptance.md) specifies the twenty authorised questions and the denied-access replays.
- <a id="fr-035"></a>**FR-035**: The platform MUST be deployable as a single VPS running the monorepo in Docker, with one PostgreSQL instance and the Git document store accessed over SSH. PostgreSQL backups and the Git remote MUST be part of the deployment, not afterthoughts. A named person MUST own patching and uptime; if no one can own it, the deployment decision is to be revisited before going live. Physical splitting into separate services remains deferred (FR-018).
- <a id="fr-036"></a>**FR-036**: Conversations MUST be viewable in two ways: as the full Conversations page (FR-021), and, on all other pages (Dashboard, Tasks), as a dismissible overlay (popup) showing the same conversation and the same state, without leaving the current page or duplicating the conversation. The overlay MUST be available on desktop only. On smaller screens, the same action MUST open the full Conversations page instead of an overlay.
- <a id="fr-037"></a>**FR-037**: Programme state MUST use the schema in ARCH-017 (decided 2026-12-20). Definitions live in Git (workstream charters, capability definitions, KPI definitions: measure, target, frequency, weight); current state lives in PostgreSQL (values, statuses, owners, dates). PostgreSQL MUST NOT hold document content. Entities: Workstream (01-09, temporary programme structure, not a department), Capability (enduring, survives the workstream), Deliverable (owner, due date, status, linked Git document, validation state), Milestone (phase gate), Dependency (blocks / enables), Risk, KPI (definition from Git, current value from PostgreSQL; a KPI with no recorded value shows as not measured, never zero), and Task (FR-023). KPI category weights are fixed: Execution & Milestones 30%, Quality & Validation 25%, Governance & Compliance 20%, Collaboration 15%, Continuous Improvement 10%. The Dashboard MUST read this state. Derived, materialised aggregates for the Dashboard MAY be stored in PostgreSQL, but they MUST be rebuildable from the source entities, MUST NOT be edited directly, and MUST NOT be treated as authoritative; source state wins on any disagreement.
- <a id="fr-038"></a>**FR-038**: Reporting and the Dashboard MUST read the ARCH-017 schema (FR-037). The Dashboard shows, in priority order: decisions and blockers (tasks waiting on the user, overdue deliverables, risks above threshold), workstream health (owner, deliverable completion, KPI values against targets, readiness), the 15 Year Goals targets only (FR-027), and model status. Periodic reports (monthly workstream reports, phase-gate reviews) MUST be generated from the read model and committed to Git as documents through the approval workflow (FR-003, FR-014); a report that exists only as a screen view is not a record. A KPI with no recorded value shows as not measured, never zero; draft-sourced figures are labelled Draft; a workstream with no owner shows To be assigned as a blocker. Every figure links to its source document or KPI definition with status and version. KPI values update at their stated frequency and show last updated.
- <a id="fr-039"></a>**FR-039**: KPI tracking and measurement MUST follow ARCH-019 (decided 2026-12-21). Every KPI gets a status, not a contribution to a mean: On target, At risk (below target, or a date-based KPI incomplete within one reporting period of its date), or Not measured (never zero, never counted in a percentage). The fixed category weights (FR-037) apply within a workstream only; a workstream score is the weighted share of its KPIs on target, shown with a coverage note, and flagged when built on few measured KPIs. The programme view reports counts (workstreams and KPIs by status), not a single overall score; any programme percentage shown MUST be accompanied by the coverage figure. KPI values are entered by the workstream owner at the KPI frequency and validated before counting toward a score. 2028 readiness scores are gate assessments reported at phase gates, not monthly KPIs.
- <a id="fr-040"></a>**FR-040**: Capability validation MUST follow ARCH-020 (decided 2026-12-21). A Capability progresses through maturity levels: Designed (documented operating model, approved as draft), Piloted (run in a real setting with documented results), Validated (a named validator outside the owning workstream confirms the evidence meets the checklist), and Embedded (operating routinely with adherence tracked). Validation requires evidence attached to the Capability record: the checklist, pilot results, and adherence data. The owning workstream produces evidence; validation sign-off comes from PMO or a named approver in the approval chain (FR-014) and is recorded in the audit trail (FR-009). A capability MUST NOT be marked Validated on self-assessment by its own workstream owner. 2028 readiness is assessed only over capabilities at Validated or Embedded; expansion from 2028 uses Validated capabilities only.
- <a id="fr-041"></a>**FR-041**: Notification and task management MUST follow ARCH-023 (decided 2026-12-21). A Task is the only notification unit: a Task is created whenever a draft awaits approval (FR-014), a follow-up is requested, a review is due, or an assignment is made. The Tasks tab (FR-023) is the system of record. Exactly one email MUST be sent per urgent Task (approval requests and overdue items), via Zeptomail, addressed to the signed-in user Google account (FR-007); email is a pointer to the Task, not a decision surface, and decisions MUST be recorded on the Task for audit (FR-009). One daily digest MUST list all outstanding Tasks, not only new ones; the digest is a view over the Tasks queue, not a reminder loop. A Task un-actioned after its due date escalates once to the workstream owner (or PMO if unset), shown on the Dashboard (FR-038). Notifications for conversation-sourced Tasks link to the Task, not directly to the conversation (FR-024).
- <a id="fr-042"></a>**FR-042**: Mobile accessibility MUST follow ARCH-024 (decided 2026-12-21). The interface is responsive web only; no separate native mobile app. On mobile, users MUST be able to read conversations (full page, FR-036), read the Dashboard, view Tasks, send Requests, and approve or reject a Task with a comment recorded on the Task (FR-031). Creating Projects, pinning documents, and changing sharing grants (FR-030) are desktop-only. The interface MUST meet WCAG 2.2 AA: contrast, focus order, touch targets at least 44px, and no information by colour alone. Pages MUST be usable on slow connections: server-rendered first, with Dashboard aggregates (FR-038) not rendered client-side heavily.
- <a id="fr-043"></a>**FR-043**: Knowledge capture from conversations MUST follow ARCH-030 (decided 2026-12-21). Capture is proposed, never automatic: Erwin may offer a draft-for-approval card (FR-025) when a conversation produces something durable, and the user accepts or dismisses it. An accepted capture becomes a draft document in Git through the repository service, with full metadata (FR-010), validated on commit (FR-011), and subject to the approval chain (FR-014), recording the conversation and Request/Response references as provenance. A captured draft inherits the strictest access class of the documents it cites and the author permissions (FR-008); if a conversation mixed access classes, the capture is flagged for the approver. Raw chat transcripts, model reasoning, and BYOM prompts MUST never be captured automatically. Proactivity is a per-user preference, defaulting to reactive (suggestion card only when asked, e.g. save this), changeable in Settings; users who choose proactive receive unprompted suggestion cards. The preference is a user preference retained indefinitely (FR-020).
- <a id="fr-044"></a>**FR-044**: BYOM MUST be general (ARCH-027, decided 2026-12-21). Any external model endpoint a user supplies, including a model hosted on the user's own machine and reachable over the network, MAY be used as a BYOM model. Running a model on the Erwin server itself (server-local inference) remains prohibited. Every BYOM endpoint, whatever its host, MUST go through the same gateway, vault, whitelist, access-filtering, and audit rules as any other BYOM model (FR-028). An endpoint reachable only from the user's own network MUST be authenticated and MUST NOT be assumed reachable from the server; reachability failures fall back to the default model and are recorded.
- <a id="fr-045"></a>**FR-045**: Observability and monitoring MUST follow ARCH-026 (decided 2026-12-21). Operational events MUST be logged with a correlation ID tying a Request to its Prompt, retrieval, and Response: gateway requests and responses (model used, fallback taken, 429 and queue events), retrieval latency, repository service errors, and approval workflow transitions. Health MUST cover web and PostgreSQL reachability, Git remote reachability, and NVIDIA queue depth (FR-028). BYOM keys, prompts as-is, and raw conversation content MUST NOT appear in operational logs; logs record that a Request happened, its model and latency, not what was asked. Three alerts only: service down, repeated fallback to GPT 6 Luna, and queue growing; alerts go to the named owner (FR-035) by email. Operational logs are retained 90 days, then rotated; audit records are retained indefinitely (FR-020).
- <a id="fr-046"></a>**FR-046**: Error handling and recovery MUST follow ARCH-028 (decided 2026-12-21). Failures MUST be reported honestly by category: model unavailable (nothing sent or saved), NVIDIA throttling (queued with a wait message, FR-028), access-denied documents (an access note without revealing existence, FR-005), no matching guidance (say so, never invent), draft or superseded material (labelled, FR-013), and repository service errors (the change was not saved; the Request is preserved). Nothing MUST be half-done: invalid drafts are rejected with the specific missing fields (FR-011), unapproved changes stay pending and never expire silently (FR-015), and a failed email delivery leaves the Task outstanding (FR-041). Retries MUST be idempotent, keyed by the correlation ID (FR-045), and recovery actions MUST be audited (FR-009). Degraded answers (pinned documents only, or last indexed state) are permitted only when labelled as degraded.
- <a id="fr-047"></a>**FR-047**: Extensibility MUST follow ARCH-029 (decided 2026-12-21). Any future module, persona, report type, feature, or integration MUST go through the repository service for all repository access (FR-004, FR-005) and MUST inherit exactly the invoking user permissions (FR-008). A capability touching access, models, retention, or the schema requires a new architecture decision recorded in the decision register and this spec, not a configuration change or silent addition. Every module MUST keep the invariants: citations with document, status, and version (FR-012); drafts labelled (FR-013); honest failure, nothing half-done, idempotent retries (FR-046); correlation IDs and operational logging without keys, prompts, or conversation content (FR-045); model identification on every Response (FR-017); BYOM through the gateway only (FR-028, FR-044); approval workflow (FR-014); audit (FR-009). Extensibility does NOT mean a plugin marketplace, public API, or multi-tenancy, and does NOT justify physical splitting of the monorepo (FR-018).
- **FR-048**: Document subscriptions MUST follow the rules in this requirement. A user with read access to a document MAY subscribe to it from the document view only; subscribing MUST NOT be possible from a directory or search of documents the user cannot read, so subscription does not reveal the catalogue. Notified events are: an approved version is published, and a document is superseded. Draft edits MUST NEVER be mailed. Deletion MUST be notified only to subscribers who still have access to the successor document or to the deletion record; deletion of a document whose access has been revoked MUST NOT be mailed, so the notification does not reveal that the document existed (FR-005). Subscription notices MUST be batched into the daily digest (FR-041), via Zeptomail, except where the subscriber is an approver on the change, in which case the urgent email already covers it. Subscribing and unsubscribing MUST be audited (FR-009), and a subscription ends automatically when access is revoked.

### Key Entities

- **Document**: A versioned piece of organisational knowledge in Git, with metadata, status, owner, and access classification.
- **User**: A person identified by Google sign-in, mapped to roles and workstream memberships.
- **Approval Chain**: A configurable, versioned sequence of approvers for a document type or change category.
- **Audit Record**: An immutable log entry for a repository operation, including actor, authority, and initiation type.
- **Conversation**: A collection of Requests and Responses on one page, in order, belonging to one user and optionally one project. Conversations last indefinitely. Visible by default only to the creator; the creator may grant read-only or read-write (add Requests only) access to other Ask Erwin users (FR-030).
- **Request**: A message typed by a user into Ask Erwin; may be a question, a command, a statement, or a draft request.
- **Response**: A reply from Ask Erwin to a request; may be an answer, clarification, refusal, or draft-for-approval card.
- **Prompt**: The full input constructed from a Request (retrieved, access-filtered context, project instructions, persona), sent to the model. Never shown to the user as-is.
- **Conversation Group**: An organisational collection of Conversations. Carries no scope, pinned documents, instructions, or access rules.
- **Task**: Pending work waiting on a named person, shown in the Tasks queue.
- **Project**: A scoped knowledge base with pinned documents, a default persona, and custom instructions. Conversations inside a Project follow the same sharing model as other conversations (FR-030); approvers of Tasks arising from them follow FR-031.
- **Operational Record**: Programme state (deliverables, milestones, tasks, dependencies, risks, KPIs, approvals) held in the database.

## Success Criteria

- **SC-001**: In a test set of 20 questions, 100% of answers cite at least one document with status and version, and 0% cite documents outside the asker's access class.
- **SC-002**: In the same test set, 100% of draft-only answers are labelled as drafts.
- **SC-003**: A submitted change never becomes authoritative before all required approvals; 100% of approval decisions are present in the audit trail.
- **SC-004**: A document with missing required metadata is rejected on submission in 100% of test cases.
- **SC-005**: A new developer can start the full platform locally with one documented command and ask a question within 15 minutes of checkout.
- **SC-006**: The platform serves at least 20 concurrent team users without answers failing due to resource limits.
- **SC-007**: Switching between the Conversations and Tasks tabs changes the whole page, and every task created from a conversation shows its originating conversation above the task detail.
- **SC-008**: No user-facing control allows selecting a persona; persona names appear only as labels on Responses.
- **SC-009**: The dashboard 15 Year Goals tracker lists all 15 approved goals by number, shows targets only, and shows no progress value until a recorded baseline exists.
- **SC-010**: Every Response identifies the model that answered; switching the default to the GPT 6 Luna fallback requires no code change, and a non-whitelisted BYOM request creates an admin approval task instead of being served.
- **SC-011**: A conversation not granted to a user is not visible to them, and a shared read-write user can add Requests but cannot delete the conversation or change access grants; an approver sees the originating conversation but their comments appear only on the Task.
- **SC-013**: On a desktop, opening a conversation from Dashboard or Tasks shows it as an overlay without leaving the page, and the same conversation shows the same state in the overlay and on the Conversations page; on a small screen, the action opens the full Conversations page.
- **SC-012**: The Dashboard, Conversations, and Tasks tabs each switch the whole page; a conversation in a Project answers from that Project's pinned documents and instructions, and moving it to a different Conversation Group changes neither its answers nor its access.

## Assumptions

- The [Ask Erwin Constitution](../../.specify/memory/constitution.md) and the approved architecture decisions govern this specification.
- The [architecture decision register](../../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md#approved-decisions) records ARCH-017–030, including decision dates and links to the corresponding requirements.
- The five personas from ARCH-011 are fixed for this feature.
- [ARCH-016 as amended](../../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md#arch-016-model-selection-and-routing) governs model routing and gateway access. Constitution Principle VI records the same arrangement.
- The [versioned Erwin access policy](../../corpus/governance/erwin-access-policy.json) defines Access Classes, permission rules and the first-release approval chain. The [repository access reference](../../docs/repository-access.md) describes account provisioning and the conditions for activating the proposed policy.
- Projects are scoped knowledge bases (pinned documents, default persona, custom instructions). Chat visibility is decided: conversations are private to the creator by default, with creator-granted read-only or read-write (add Requests only) access to any Ask Erwin user, and approver visibility for approval Tasks (FR-030, FR-031). Workstream membership does not by itself grant access to a project's chats.
- The [first-team-release previews](../../docs/mockup.html) apply the approved Erwin brand to the pages in scope. The [approved release scope](../../PLAN.md#approved-first-team-release-scope) covers private conversations, governed decision drafting, approvals in Tasks, the launch Dashboard and Task notifications. Projects and general conversation sharing follow the first team release.

## Out of Scope

- Export formats for reports (PDF, print).
- Specific VPS provider, instance size, and backup schedule (ARCH-025 decided as single VPS; FR-035).
- ChatUI screen design detail (ARCH-021), beyond the behaviour required in FR-012, FR-013, and FR-016.
- ChatGPT export mining (separate workstream, tracked in `PLAN.md`).
