# Erwin first-release interface contracts

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release interface contracts |
| Version | 1.0.26 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-28 |
| Supersedes | None |

These are the same-origin application and worker contracts for the [implementation plan](../plan.md). All protected routes resolve the current session, acting account and permission scope on the server. Apply request validation, anti-forgery checks for authenticated mutations, and no-store caching for private content. The API returns a correlation ID and an error category. Use an indistinguishable unavailable result for inaccessible and missing resources.

## HTTP routes

| Method and path | Input and successful result | Boundary |
|---|---|---|
| GET /auth/google and GET /auth/google/callback | Authorisation redirect and callback. Establish the server session after the verified and active account binding, then redirect to the Dashboard. | One-use state and nonce, PKCE and verified Google token claims. |
| POST /auth/logout | Revoke the session and return 204. | Current session and anti-forgery check. |
| GET /api/me | Return the current signed-in user's minimal profile (`id`, `email`, `displayName`, `avatarUrl`, `roles`, `workstreams`, `active`, `chatModel`) for the app shell header, read-only composer model badge and UI gating. Returns `401` when unauthenticated or suspended. | Authenticated session only. Never return session tokens, OAuth issuer subjects, secrets, or other users' data. Set `Cache-Control: no-store`. |
| GET /dashboard, GET /conversations, GET /tasks | Server-rendered views with shared tabs. The Dashboard reads authorised decisions and blockers, the fifteen approved goal targets and model status. | Each page limits records to the current account and action. |
| GET /conversations/:id and GET /tasks/:id | Render an owned conversation or an assigned Task with a collapsible authorised conversation projection. `GET /api/conversations/:id` returns `{ conversation, requests, responses, compaction, contextUsage, attachments }` so the full request/response timeline, compaction divider, context-window meter and scoped attachments render on reload. Each conversation also tracks the user's last viewing position locally in `localStorage` (`erwin:readState:<conversationId>`) using an `atBottom` flag or message anchor (`request`/`response` ID and pixel offset), restoring once on open with branch handoff taking precedence and falling back to the bottom if the anchor no longer exists. Desktop can open the same conversation in an overlay. Mobile opens the page. | Scope is checked again for each conversation, Task and source. Compaction checkpoints are withheld/omitted if the owner lacks access to any document in `source_document_ids`. |
| POST /api/conversations/:id/compact | Summarise readable completed turns up to the latest completed request into a new `conversation_compactions` checkpoint (keeping raw history intact). Return `{ compaction, contextUsage }`. | Owner-only, CSRF-protected, blocked during maintenance. Uses the same `filterResponsesForAccount` check and egress rules as normal turns. Records all cited document IDs in `source_document_ids` for future revocation checks. |
| POST /api/conversations/:id/attachments | Attach a conversation-scoped UTF-8 text file or pasted snippet with `{ filename, mimeType?, content, classification }`. Reject unsupported types, missing/invalid classification (allowed: `team`, `workstream`), >256 KiB content, or >10 attachments per conversation. Return `201` with attachment metadata (never raw secrets). | Owner-only, CSRF-protected, blocked during maintenance. Included only in the owner's conversation prompts after egress checks. |
| DELETE /api/conversations/:id/attachments/:attachmentId | Remove an attachment from the conversation and return `204`. | Owner-only, CSRF-protected, blocked during maintenance. |
| POST /api/conversations | Create a private conversation, return 201 with its ID. | Server assigns the owner. |
| POST /api/conversations/:id/branch | Fork a new private conversation from an existing owned conversation. Accept `{ fromRequestId, mode?: 'inclusive' | 'before', title? }`. In `inclusive` mode (default), copy turns up to and including `fromRequestId`; in `before` mode (used by Edit), copy turns strictly prior to `fromRequestId`. Copy readable responses, citations, `webSources`, `content_classes`, attachments, and any compaction checkpoint whose `through_request_id` falls inside the copied prefix (remapped to the new request ID). Set `parentConversationId` and `branchedFromRequestId`. Return `201` with `{ conversation }`. In the chat UI, each request displays its timestamp and compact action icons (**Copy**, plus the **Branch** icon on earlier requests opening the branch with that request pre-filled in the composer and scrolled to the bottom, or the **Edit** icon on the last request only) in a row **under** the request bubble, hidden until the user hovers or focuses the request (always accessible on touch devices with `@media (hover: none)`). | Owner-only, CSRF-protected, blocked during maintenance. Uses `filterResponsesForAccount` so withheld responses are never copied as readable text. Parent conversation remains untouched. |
| POST /api/conversations/:id/requests | Accept text, an idempotency key and optional `webSearch?: boolean` opt-in. Return Request and Response with authorised citations, optional `webSources` and serving model, or 202 with an operation ID while queued. | Owner-only. Persist no generated answer on provider failure. Include a clear category and preserve any existing draft or Task state. External web tools remain off unless opted in, feature-flagged on and configured. |
| POST /api/conversations/:id/requests/:requestId/regenerate | Replace the response for the latest request in place by deleting its existing response, resetting its operation to `queued`, and enqueuing a fresh `answer-request` job. Return `202` with `{ status: 'queued', operationId, requestId }`. In the chat UI, show **Regenerate** as a compact refresh icon **only on the last response**. | Owner-only, CSRF-protected, blocked during maintenance. Reject with `409` if `requestId` is not the latest request in the conversation or if a Decision Draft references it. |
| PATCH /api/conversations/:id | Update conversation metadata (`title`, `groupId`, and/or `archived`). Title is trimmed and bounded to 120 characters. Setting `archived: true` sets `archived_at = now()` (making the conversation read-only for new requests, regeneration, compaction and attachment mutations while keeping it viewable, exportable and deletable); `archived: false` clears `archived_at`. Return the updated conversation. | Owner-only, CSRF-protected, blocked during maintenance. |
| GET /api/operations/:id | Return status, wait information or the result of a previously accepted Request. | Only the owning account can resolve the operation. Filter citations and fragments under current permission using the same response filter as `GET /api/conversations/:id`. |
| POST /api/operations/:id/cancel | Cancel an active (`queued` or `running`) operation. Return `200` with `{ id, status: 'failed', errorCategory: 'cancelled' }`, or `409` if already terminal (`completed` or `failed`). | Owner-only, CSRF-protected. Sets a durable cancelled state so the worker aborts its active provider call and cannot overwrite a cancelled operation with a completed response. Emits `response.failed` with `data: { errorCategory: 'cancelled' }`. |
| GET /api/conversations/:id/export and DELETE /api/conversations/:id | Export owned Messages and visible sources (rendered in the chat header as a compact download icon button labelled `Export as JSON`), or delete an **archived** conversation that has no linked Decision Drafts or child branches and return `204`. Reject with `409` if the conversation is not archived, if any `decision_drafts` row references it, or if any child conversation branches from it. In the chat UI, **Delete conversation** is shown only while a conversation is archived, using a compact trash icon button (with inline **Confirm delete** / **Cancel** text confirmation). The header **Archive** and **Unarchive** controls also render as compact icon buttons with descriptive labels. | Owner-only. Preserve document provenance references and required audit data under the data model. |
| GET /api/sources/:documentId | Accept version and locator. Resolve approved current source or explicitly entitled historical source. Used by the in-app source preview side panel when clicking inline citation markers (`[1]`, `[2]`) or citation chips. | Access-checked source gateway. A URL alone grants no access. |
| POST /api/conversations/:id/decision-drafts | Accept originating Request ID, confirmed draft content or proposal ID, and idempotency key. Return a draft and current approval status or Task ID. | Enabled after the retrieval gate. Server derives workstream, classification, allowed path and chain with the scoped policy. |
| POST /api/tasks/:id/decisions | Accept expected draft revision, the step's permitted decision, a review comment and idempotency key. Return the resulting Task state. | Human action by the eligible assignee on the current revision. Stale revisions conflict. The requester or editor cannot approve. |
| GET /health/live and GET /health/ready | Return minimal process and dependency health. | Keep dependency details and correlation logs on the operator surface. |

A citation carries document ID, title, status, version and a supported locator. Its link resolves through the service. A Response carries text, authorised citations, serving model and any degraded status or source limitation. In the chat UI, inline `[1]`/`[2]` markers remain clickable inside the prose, while the serving model and the full list of deduplicated repository citations (`documentId` + `version`) and external web sources are collapsed behind a compact **info/sources icon button** (`Sources and model details`) in the response footer that opens an accessible popup (closing on `Escape` or outside click) and links into the source preview drawer. The footer no longer renders inline `Serving model:` or `Degraded response` text. Footer actions (along with the response timestamp) remain always visible on the latest response (and while the `Sources and model details` popup is open or on touch devices), and are hidden on earlier responses until hover or focus. When a response is withheld or contains no text, the UI displays explicit status copy (`No authorised source evidence was found for this question.` when `servingModel === 'none'`, otherwise `This response is withheld because you no longer have access to its cited sources.`). Pending and rejected changes stay outside approved retrieval. Error categories and retries follow FR-046.

> **Non-production development flag (`ALLOW_UNGROUNDED_CHAT`)**: When `NODE_ENV !== 'production'` and `ALLOW_UNGROUNDED_CHAT=true`, the worker may call the configured chat gateway with zero retrieved passages, and both `GET /api/conversations/:id` and `GET /api/operations/:id` permit zero-citation responses whose `servingModel !== 'none'` even when no active index generation exists. Authentication (`binding`) remains required. In production this flag is always forced to `false`.
>
> **Non-production development flag (`ALLOW_DRAFT_RETRIEVAL`)**: When `NODE_ENV !== 'production'` and `ALLOW_DRAFT_RETRIEVAL=true`, `searchIndex` sets `allowDraft: true` so indexed `Draft` documents may be retrieved alongside `Approved`/`Released` documents while retaining their `Draft` status badge in citations and source previews. Access-class checks (`canRead`) and egress checks remain enforced. In production this flag is always forced to `false`.

## Prompt assembly and prefix stability

When answering a request in a conversation, the worker constructs model messages in a **stable, append-only prefix order** so hosted model providers can apply automatic prefix caching:

1. **System message**: static Erwin instructions with no timestamps, request IDs or changing source passages. Use a constant system instruction across turns in a conversation so the prefix stays byte-identical.
2. **Prior conversation turns (oldest to newest)**: completed prior `(user, assistant)` pairs from the same conversation, excluding the current request. Every prior response passes through `filterResponsesForAccount` before inclusion so revoked or unreadable sources are never re-sent to the model. If a prior response is withheld, omit that response from history. Bound history to a configurable recent window (default: up to 20 turns / 24,000 characters) while keeping complete turns in chronological order.
3. **Current user message**: the current request text, followed by `Current date: YYYY-MM-DD (Africa/Lagos)` (keeping the system prompt static so prefix caching is preserved) and any retrieved source passages when grounded.

Do not share cached prefixes across users or permission scopes. Egress validation checks the most restrictive content class across retrieved passages and the question class.

The hosted gateway applies a **60,000 ms** per-attempt timeout inside a shared **90,000 ms** total request budget, backed by a **120 s** worker job lease, so longer responses have a full minute to complete while retaining headroom for fallback and settlement. When the provider supports streaming, the gateway requests `stream: true` and emits token-by-token `response.delta` events (`{ sequence, chars, text }`) over the authenticated, conversation-scoped SSE stream (splitting oversized chunks so PostgreSQL `NOTIFY` stays below its 8,000-byte limit). The UI displays partial text live and swaps to the persisted response on `response.completed` (or clears partial text on `response.failed`). Final persisted responses still pass `filterResponsesForAccount`. Because tokens are emitted live (Option B decision, 2026-12-27), a permission revocation occurring mid-stream cannot retract tokens already sent before completion.

## Controlled internet tool calling (`web_search` and `fetch_url`)

Tool calling is strictly opt-in and **fail-closed**. The worker attaches external web tools only when **all three** conditions hold:

1. The `web_search` feature flag is enabled (`false` by default).
2. A server-side search provider is configured (`WEB_SEARCH_PROVIDER` and `WEB_SEARCH_API_KEY`; `WEB_SEARCH_BASE_URL` optional, HTTPS required in production).
3. The user explicitly opts in on that request (`webSearch: true` in `POST /api/conversations/:id/requests`, defaulting to `false`).

### Tool contract and bounded loop

- `web_search({ query, maxResults? })`: queries the configured provider API and returns structured `{ title, url, snippet }[]`.
- `fetch_url({ url })`: fetches a single `http:` or `https:` URL (HTTPS only in production), enforces SSRF protection (blocking loopback, RFC 1918, CGNAT, link-local, cloud metadata, and private/multicast IPv6 addresses, re-validating every redirect hop with pinned IP fetch), caps response size (256 KiB before extraction, 8,000 characters returned to the model), strips scripts/styles/tags to plain text, and frames returned content explicitly as untrusted external web data.
- The worker runs a bounded tool-calling loop capped at `WEB_SEARCH_MAX_CALLS_PER_TURN` (default `3`, hard server cap) sharing the job `deadline` and `AbortSignal`.
- To preserve provider prefix caching, the system prompt stays **static** and tool calls plus `role: 'tool'` results are appended after the current user message.

### Egress, audit and citation separation

- Before dispatching any external search query, verify `isContentClassEgressEligible` on the active content class; never transmit `restricted` content classes.
- Emit structured audit events (`web_search.called`, `web_fetch.called`) containing query hash, domain and status only. Never log API keys or full sensitive prompts.
- Store and return external web citations separately as `webSources: { title: string; url: string; snippet?: string }[]`. Never mix external URLs into repository `citations` (`documentId`-based Git citations).
- `filterResponsesForAccount` continues to enforce document-level permissions on repository `citations`; external `webSources` are returned only on readable (non-withheld) responses.

## Worker inputs and effects

| Job | Idempotency key and result |
|---|---|
| Index reconciliation | Repository, verified head and indexing profile. Publish current search rows and the manifest atomically after validating Git, with explicit exclusion or degraded states as defined in the [retrieval design](../retrieval-design.md#index-storage-and-updates). |
| Draft publication | Draft ID and approved head revision. Recheck approvals and policy, open or reconcile the PR, require CI and compare the PR head before merging. Record the verified merge. |
| Urgent Task email | Task ID and a fixed urgent notification kind. Recheck recipient and Task rights, and send a pointer to the Task. Retain the provider receipt or reconciliation state. Use one urgent send per Task, including a Task that later becomes overdue. |
| Daily digest | Account ID and configured local calendar date. Include all authorised outstanding Tasks at send time. |
| Overdue escalation | Task ID. Record one escalation to the workstream owner or PMO as specified and expose it on the Dashboard. |
| Health and alert check | Alert kind and condition interval. Monitor the service, repeated fallback and queue growth under FR-045. Restrict recipients to the designated operator. |

Ordinary job payloads reference records by ID. Do not include raw conversation, source passages or credentials in operational messages. Process stale leases without repeating a completed authoritative write or an accepted notification. The configured notification schedule determines the digest day, and the recipient opens Erwin to act on the Task.

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Defined the first-release web, repository and background job contracts. |
| 1.0.1 | Added `GET /api/me` current-user profile contract. |
| 1.0.2 | Added `chatModel` and `avatarUrl` to `GET /api/me`, `{ conversation, requests, responses }` on `GET /api/conversations/:id`, withheld/empty-evidence display copy, and documented the non-production `ALLOW_UNGROUNDED_CHAT` flag across agent, conversations and operations routes. |
| 1.0.3 | Added multi-turn prompt assembly contract with stable, append-only prefix ordering and permission-filtered history. |
| 1.0.4 | Added opt-in controlled internet tool-calling contract (`web_search`, `fetch_url`), egress/SSRF rules, audit events and separate `webSources` representation. |
| 1.0.5 | Raised hosted gateway per-attempt timeout from `10,000 ms` to `30,000 ms` within the `50,000 ms` total request budget. |
| 1.0.6 | Raised per-attempt timeout to `60,000 ms`, total request budget to `90,000 ms`, and default worker job lease to `120 s`; recorded metadata-only `response.delta` streaming behaviour. |
| 1.0.7 | Switched `response.delta` to token-by-token text streaming (`{ sequence, chars, text }`, Option B) with live Markdown rendering and clear-on-failure behaviour; documented the mid-stream revocation trade-off and chunk splitting for PostgreSQL `NOTIFY`. |
| 1.0.8 | Added Wave 1 contracts: `POST /api/operations/:id/cancel`, `PATCH /api/conversations/:id` title validation and best-effort auto-titling after the first reply, retry/regenerate, edit-and-resend / copy-to-composer, fenced code-block language header and copy button, and streaming cursor / non-fighting scroll UX. |
| 1.0.9 | Added Wave 2 contracts: `/compact` (`POST /api/conversations/:id/compact`), `contextUsage` and `compaction` checkpoint invalidation on revocation, conversation-scoped attachments (`POST/DELETE /api/conversations/:id/attachments`) with explicit access classification, slash commands, request timestamps, permitted model switcher metadata, and keyboard shortcuts. |
| 1.0.10 | Added Wave 3 contracts: clickable inline citations (`[1]`, `[2]`) linked to the access-checked source preview side panel (`GET /api/sources/:documentId`) and one-click `Create Decision Draft` action from an Erwin reply calling `POST /api/conversations/:id/decision-drafts` (requiring workstream and respecting the `decision_drafts` feature flag). |
| 1.0.11 | Added fork-as-conversation branching contract (`POST /api/conversations/:id/branch`) with `parentConversationId` and `branchedFromRequestId` lineage metadata, `inclusive` and `before` modes for the `Branch` button and `Edit` flow. |
| 1.0.12 | Added `Current date: YYYY-MM-DD (Africa/Lagos)` to the current user message (preserving the static system prompt for prefix caching) and numbered default branch titles (`(Branch)`, `(Branch 2)`, …). |
| 1.0.13 | Recorded Branch/Edit icon placement (Branch on earlier requests pre-filling composer and scrolling to bottom; Edit on last request only) and collapsed `Sources (N)` popup with deduplicated citations in the response footer. |
| 1.0.14 | Removed the redundant `Use` button from request actions (`Copy`, `Branch` icon on earlier requests, and `Edit` icon on the last request remain). |
| 1.0.15 | Replaced `Sources (N)` text with a compact info/sources icon button (`Sources and model details`), moved `Serving model` into the popup, and removed inline `Degraded response` display from the response footer. |
| 1.0.16 | Added `POST /api/conversations/:id/requests/:requestId/regenerate` for in-place regeneration of the latest response (blocked if linked to a Decision Draft) and restricted the **Regenerate** refresh icon button to the last response only. |
| 1.0.17 | Moved request timestamp and action icons (branch, copy, edit) below each request bubble and hid them until hover or focus (visible on touch devices). |
| 1.0.18 | Recorded client-side `localStorage` conversation reading position tracking (`atBottom` or message anchor + pixel offset) restored once on open. |
| 1.0.19 | Kept response footer actions always visible on the latest response and hid them on earlier responses until hover or focus (visible while the Sources popup is open and on touch devices). |
| 1.0.20 | Added conversation archiving via `archived_at` (`PATCH /api/conversations/:id` with `archived?: boolean`), read-only enforcement while archived (`409`), and collapsible **Archived** sidebar section. |
| 1.0.21 | Restricted `DELETE /api/conversations/:id` to archived conversations with no linked Decision Drafts (`409`), and moved **Delete conversation** behind archived state in the chat UI. |
| 1.0.22 | Moved the response timestamp from the `Erwin` byline into the response footer alongside its action icons. |
| 1.0.23 | Switched header Archive, Unarchive and Delete conversation buttons to compact icon buttons (keeping inline text confirmation for Delete). |
| 1.0.24 | Switched header **Export as JSON** button to a compact download icon button matching Archive and Delete. |
| 1.0.25 | Blocked `DELETE /api/conversations/:id` (`409`) when a conversation has child branches, backed by `ON DELETE RESTRICT` on branch lineage foreign keys. |
| 1.0.26 | Documented the non-production `ALLOW_DRAFT_RETRIEVAL` flag allowing indexed `Draft` documents into retrieval with `Draft` citation badges intact. |
