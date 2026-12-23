# Erwin first-release interface contracts

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release interface contracts |
| Version | 1.0.1 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-23 |
| Supersedes | None |

These are the same-origin application and worker contracts for the [implementation plan](../plan.md). All protected routes resolve the current session, acting account and permission scope on the server. Apply request validation, anti-forgery checks for authenticated mutations, and no-store caching for private content. The API returns a correlation ID and an error category. Use an indistinguishable unavailable result for inaccessible and missing resources.

## HTTP routes

| Method and path | Input and successful result | Boundary |
|---|---|---|
| GET /auth/google and GET /auth/google/callback | Authorisation redirect and callback. Establish the server session after the verified and active account binding, then redirect to the Dashboard. | One-use state and nonce, PKCE and verified Google token claims. |
| POST /auth/logout | Revoke the session and return 204. | Current session and anti-forgery check. |
| GET /api/me | Return the current signed-in user's minimal profile (`id`, `email`, `displayName`, `roles`, `workstreams`, `active`) for the app shell header and UI gating. Returns `401` when unauthenticated or suspended. | Authenticated session only. Never return session tokens, OAuth issuer subjects, secrets, or other users' data. Set `Cache-Control: no-store`. |
| GET /dashboard, GET /conversations, GET /tasks | Server-rendered views with shared tabs. The Dashboard reads authorised decisions and blockers, the fifteen approved goal targets and model status. | Each page limits records to the current account and action. |
| GET /conversations/:id and GET /tasks/:id | Render an owned conversation or an assigned Task with a collapsible authorised conversation projection. Desktop can open the same conversation in an overlay. Mobile opens the page. | Scope is checked again for each conversation, Task and source. |
| POST /api/conversations | Create a private conversation, return 201 with its ID. | Server assigns the owner. |
| POST /api/conversations/:id/requests | Accept text and an idempotency key. Return Request and Response with authorised citations and serving model, or 202 with an operation ID while queued. | Owner-only. Persist no generated answer on provider failure. Include a clear category and preserve any existing draft or Task state. |
| GET /api/operations/:id | Return status, wait information or the result of a previously accepted Request. | Only the owning account can resolve the operation. Filter citations and fragments under current permission. |
| GET /api/conversations/:id/export and DELETE /api/conversations/:id | Export owned Messages and visible sources, or delete the user's conversation and return 204. | Owner-only. Preserve document provenance references and required audit data under the data model. |
| GET /api/sources/:documentId | Accept version and locator. Resolve approved current source or explicitly entitled historical source. | Access-checked source gateway. A URL alone grants no access. |
| POST /api/conversations/:id/decision-drafts | Accept originating Request ID, confirmed draft content or proposal ID, and idempotency key. Return a draft and current approval status or Task ID. | Enabled after the retrieval gate. Server derives workstream, classification, allowed path and chain with the scoped policy. |
| POST /api/tasks/:id/decisions | Accept expected draft revision, the step's permitted decision, a review comment and idempotency key. Return the resulting Task state. | Human action by the eligible assignee on the current revision. Stale revisions conflict. The requester or editor cannot approve. |
| GET /health/live and GET /health/ready | Return minimal process and dependency health. | Keep dependency details and correlation logs on the operator surface. |

A citation carries document ID, title, status, version and a supported locator. Its link resolves through the service. A Response carries text, authorised citations, serving model and any degraded status or source limitation. Pending and rejected changes stay outside approved retrieval. Error categories and retries follow FR-046.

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
