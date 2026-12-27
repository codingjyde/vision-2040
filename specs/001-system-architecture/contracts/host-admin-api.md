# Host DevOps Admin API Specification

## Document Control

| Field | Detail |
|---|---|
| Document | Host DevOps Admin API Specification |
| Version | 1.0.5 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-27 |
| Supersedes | None |

## Purpose

Defines the server endpoints in `code/server.erwin.rhemanigeria.com` that power the separate DevOps application (`code/host.erwin.rhemanigeria.com`).

These endpoints are high-privilege and must remain isolated from the standard user routes used by `code/app.erwin.rhemanigeria.com`.

## Security and Access Boundary

- **Authentication**: Requires an active, provisioned account with the explicit `host_admin` role grant in PostgreSQL.
- **Origin & exposure**: Served under `/api/host/*` only when `HOST_ADMIN_ENABLED=true`. Deploy behind a separate origin (`host.erwin.rhemanigeria.com`) with strict CORS allowlist and optional network/VPN/SSO restriction.
- **Session & CSRF**: Enforce a shorter session TTL for `host_admin` actions, require the `erwin-csrf` token on all state-changing requests (`POST`, `PATCH`, `DELETE`), and fail closed on missing or invalid grants.
- **Audit trail**: Every read of sensitive admin data (errors, user history, previews) and every mutation MUST write an append-only record to `audit_events` with `actor_kind = 'host_admin'`, `actor_account_id`, `action`, `subject_type`, `subject_id`, and `correlation_id`.
- **Redaction**: Never return secrets, OAuth tokens, BYOM API keys, raw SQL, or unredacted provider payloads in responses or error logs.

## Data Model Additions

1. **`accounts` columns**:
   - `last_login_at` (`timestamptz`, nullable) — updated on successful OIDC sign-in.
   - `last_active_at` (`timestamptz`, nullable) — throttled update (for example, at most once per 5 minutes) on authenticated requests.
   - `suspended_at` (`timestamptz`, nullable) and `suspension_reason` (`text`, nullable).
2. **`role_grant_history` (append-only)**:
   - `id`, `account_id`, `grant_id`, `role`, `workstream`, `document_type`, `action` (`granted` or `revoked`), `effective_at` (`timestamptz`), `changed_by_account_id`, `reason`.
   - Enforces the same append-only trigger pattern as `audit_events`.
3. **`client_errors` (or `error_events`, append-only)**:
   - `id`, `account_id` (nullable for unauthenticated errors), `correlation_id`, `source` (`server` or `web`), `route`, `category`, `message` (redacted), `status_code`, `occurred_at` (`timestamptz`).
4. **`feature_flags`**:
   - `key` (`text`, primary key, for example `decision_drafts`, `sse_realtime`, `streaming_responses`), `enabled` (`boolean`, default `false`), `description` (`text`), `updated_at` (`timestamptz`), `updated_by_account_id` (`text`, nullable).
   - Server evaluates flags dynamically with fail-closed defaults when a key is missing.

## Endpoints

All endpoints return `application/json` and use standard error envelopes (`{ error: { category, message, correlationId } }`). Pagination uses `?limit=` (default `50`, max `200`) and `?cursor=`.

### 1. Users

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/api/host/users` | List every user account | Supports `?status=active\|suspended`, `?search=`, `?role=`, pagination. Sorted by `google_email, id`. Returns `id`, `google_email`, `displayName` (empty in UI if null/unset), `active`, `created_at` (sign-up date), `last_login_at`, `last_active_at`, `suspended_at`, active role summary. UI splits Name and Email into separate columns with compact row height. |
| `GET` | `/api/host/users/:id` | Get full profile for one user | Includes current memberships, active role grants (sorted by All Workstreams, workstream code, role name, then grant date ascending), document read grants, and unexpired active session count (`expires_at > now()`, never session tokens). UI hides `Suspended at` and `Suspension reason` for active users, renders Google avatar, uses Title Case section headings and proper-case role labels, shows `Granted by` (falling back to `System`) with a grant-details dialogue, and uses a single Grant Role form with required Role and Workstream dropdowns plus an optional Document Type dropdown. |
| `POST` | `/api/host/users/invite` | Invite a new user by email | Body: `{ googleEmail, displayName?, workstreams, roles, reason }`. Creates a pending account with `subject = null` and `email_verified = false`. On first Google OIDC sign-in with `email_verified = true` matching `googleEmail`, the server permanently binds `issuer` + `subject`. Writes `audit_events`. |
| `POST` | `/api/host/users/:id/suspend` | Suspend a user | Body: `{ reason }`. Sets `active = false`, `suspended_at = now()`, `suspension_reason`, revokes all active sessions immediately, and writes `audit_events`. |
| `POST` | `/api/host/users/:id/reinstate` | Reinstate a suspended user | Body: `{ reason }`. Sets `active = true`, clears `suspended_at`/`suspension_reason`, and writes `audit_events`. |

### 2. Roles and Permission History

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/api/host/users/:id/permissions/history` | Full chronological log of role and grant changes for a user | Supports `?from=`, `?to=`, `?limit=`, `?cursor=`. Reads from `role_grant_history`. |
| `GET` | `/api/host/users/:id/permissions/at` | Reconstruct effective roles and grants at a specific point in time | Query param `?timestamp=<ISO-8601>` (required). Replays `role_grant_history` up to `timestamp`. Returns `roles`, `workstreamGrants`, `documentReadGrants`. |
| `POST` | `/api/host/users/:id/roles` | Grant a role to a user | Body: `{ role, workstream?, documentType?, reason }`. Enforces Decision 0004 sole-approver rule, inserts into `role_grants` and `role_grant_history`, and writes `audit_events`. |
| `DELETE` | `/api/host/users/:id/roles/:grantId` | Revoke a role grant | Body: `{ reason }` (JSON body only; query reason is ignored). Marks grant inactive, appends `revoked` row to `role_grant_history`, and writes `audit_events`. |

### 3. Read-Only User Preview ("View as user")

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/api/host/preview/:userId/dashboard` | Read-only Dashboard projection as `:userId` sees it | Compiles CASL ability for `:userId` without creating or hijacking a session. Sets `X-Erwin-Preview-User: <userId>` header and logs `preview.dashboard` in `audit_events`. |
| `GET` | `/api/host/preview/:userId/tasks` | Read-only Tasks queue projection as `:userId` sees it | Same rules as above. Logs `preview.tasks`. |
| `GET` | `/api/host/preview/:userId/conversations` | Read-only Conversation list projection as `:userId` sees it | Returns metadata only (titles, timestamps, counts) unless explicitly authorised. Logs `preview.conversations`. |

**Hard rule**: No `POST`, `PUT`, `PATCH`, or `DELETE` preview endpoints are permitted. Admins must never perform mutations as another user.

### 4. Errors

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/api/host/errors` | List errors and the user who experienced each | Supports `?accountId=`, `?category=`, `?source=server\|web`, `?from=`, `?to=`, pagination. Returns redacted records from `error_events`. |
| `GET` | `/api/host/errors/:id` | Get redacted detail for a single error | Includes `correlation_id`, `route`, `status_code`, `account_id` (and email), `occurred_at`, and redacted context. |

### 5. DevOps Change Log

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/api/host/audit` | List every change made through the DevOps app | Reads append-only `audit_events` filtered to `actor_kind = 'host_admin'` (or `?actorKind=` if broader audit inspection is authorised). Supports `?actorId=`, `?action=`, `?subjectId=`, `?from=`, `?to=`, pagination. |

### 6. Feature Flags

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/api/host/features` | List all feature flags and current states | Returns `key`, `enabled`, `description`, `updated_at`, `updated_by_account_id`. |
| `PATCH` | `/api/host/features/:key` | Toggle a main app feature on or off | Body: `{ enabled, reason }`. Updates `feature_flags`, writes `audit_events` (`action = 'feature.toggled'`), and notifies connected clients to refresh feature state. |

Note: The main app reads only the public non-sensitive subset of active flags (for example, via `GET /api/features` or server-rendered bootstrap state) so it can hide disabled UI controls, while the server always enforces the flag on every guarded API route.

Default seed keys:

| Key | Default | Purpose |
|---|---|---|
| `conversations_enabled` | `true` | Allow submitting new Requests; existing history remains readable when off. |
| `sse_realtime` | `true` | Enable SSE live updates; clients fall back to polling when off. |
| `streaming_responses` | `true` | Enable `stream: true` in `HttpGateway` when supported by the provider. |
| `decision_drafts` | `false` | Gate decision draft creation and approval submission until the retrieval gate passes. |
| `tasks_approvals` | `true` | Allow approve, reject and comment actions on assigned Tasks. |
| `knowledge_capture` | `false` | Enable conversation-to-draft capture suggestion cards (`FR-043`). |
| `byom` | `false` | Enable Bring Your Own Model gateway access (`FR-028`). |
| `web_search` | `false` | Enable opt-in controlled internet access (`web_search` and `fetch_url` tools). |
| `notifications_email` | `false` | Enable outbound ZeptoMail urgent, digest and escalation emails. |
| `pdf_ocr` | `true` | Enable local OCR fallback during background PDF indexing. |
| `maintenance_mode` | `false` | Show a read-only banner in the main app and block mutations. |

Security controls (authentication, CSRF, access policy enforcement, and audit logging) MUST NOT be gated behind feature flags.

## Non-Functional Requirements

- **Fail closed**: If `HOST_ADMIN_ENABLED` is unset or `false`, none of `/api/host/*` are registered.
- **No self-lockout**: Prevent a `host_admin` from suspending their own account or revoking their own `host_admin` grant if they are the last active `host_admin`.
- **Rate limiting**: Apply stricter per-admin rate limits on preview and error-export routes.
- **Session expiry return-to-page**: After session expiry, `host.erwin.rhemanigeria.com` preserves the validated relative path and query string across sign-in and redirects back to the last viewed page.
- **Response headers**: Include `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.

## Open Questions

- Should `GET /api/host/preview/:userId/conversations` allow reading full message bodies during support troubleshooting, or stay metadata-only by default?
- What retention period should apply to `error_events` (for example, 90 days to match operational logs)?

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Initial draft of DevOps Host Admin API specification. |
| 1.0.1 | Added `feature_flags` table and `/api/host/features` toggle endpoints. |
| 1.0.2 | Added default feature flag seed keys and security boundary rule. |
| 1.0.3 | Added `POST /api/host/users/invite` for invite-by-email with first-login `issuer` + `subject` binding. |
| 1.0.4 | Documented email sorting, split Name/Email columns, unexpired session filtering, `Granted by` (`System` fallback) and grant-details dialogue, role grant sorting, single Grant Role form, proper-case labels, hidden suspension fields for active users, and return-to-page redirect on session expiry. |
| 1.0.5 | Added `web_search` feature flag seed key (default `false`). |
