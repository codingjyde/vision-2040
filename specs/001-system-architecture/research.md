# Erwin first-release planning research

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release planning research |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

## Runtime and web interface

**Decision.** Use Node.js 24 LTS, TypeScript 6.0.3, Fastify 5.12.10 and server-rendered HTML with browser CSS and scripts. Pin the runtime patch, Docker digests and npm lockfile at setup. Use the built-in Node test runner and Fastify injection for request tests, and browser tests for the first-release screens.

**Rationale.** Fastify supplies the HTTP boundary for the existing lightweight UI design, request validation and testing. Repository modules and workers run from the same package. Considered a separate front-end build and a framework-owned agent API. Those patterns add distinct build or request boundaries to the pilot. [Node.js releases](https://nodejs.org/en/about/previous-releases) · [Fastify testing](https://fastify.dev/docs/latest/Guides/Testing/) · [TypeScript releases](https://www.typescriptlang.org/download/)

## Agent layer and the hosted gateway

**Decision.** Defer `@mastra/core`, `@mastra/memory` and `@mastra/pg`. Use the custom in-process gateway-routed persona layer (`agents/agent.ts`) and PostgreSQL-backed memory interface (`agents/memory.ts`). Derive resource and thread scope from the signed-in user and project past Messages through current access rules.

**Rationale.** Erwin's first-release priorities are fail-closed access control, strict provider egress, rate limiting, fallback routing and auditability. A thin custom layer gives direct control over every prompt, citation and PostgreSQL read with fewer dependencies and lower upgrade churn. Mastra can be added later behind the same `agents/` interface if complex multi-step agent workflows or framework tooling become necessary.

Use the [approved ARCH-016 arrangement](../../docs/arch-016-amendment-byom.md#default-model-and-fallback) and the [NVIDIA embedding profile](retrieval-design.md#chunking-and-embeddings). Require the approved model IDs, gateway credentials and permitted content classes as deployment inputs. The product's displayed fallback name does not establish an endpoint identifier. Use hosted adapters for live operation and deterministic fakes in the isolated fixture environment.

## Identity and permissions

**Decision.** Pin openid-client 6.9.1 and @casl/ability 7.1.4. Use server-side Google Authorization Code with PKCE, one-use state and nonce. Admins invite users by email with assigned roles and workstreams (with `subject` initially unset / pending first login). On the user's first Google OIDC sign-in with `email_verified = true` matching an invited account, bind the verified `issuer` and stable `subject` permanently and activate the binding. All subsequent sign-ins match strictly on `issuer` + `subject`. Keep verified email for roster matching and notifications. Generate abilities from the current PostgreSQL bindings and versioned policy, and enforce them at operation time.

**Rationale.** This implements ARCH-007 and the [access policy](../../docs/repository-access.md#google-identity-and-assignments). Considered Google-domain admission for provisioning. An approved individual binding is required by the proposed pilot policy. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) · [openid-client v6.9.1](https://github.com/panva/openid-client/releases/tag/v6.9.1) · [CASL](https://github.com/stalniy/casl)

## Storage, jobs and startup

**Decision.** Use PostgreSQL 17 with the maintained minor and pgvector 1.0.0, pg 8.23.1 and node-pg-migrate 9.0.1. Use transactional outbox inserts with unique job keys, short claims with FOR UPDATE SKIP LOCKED, durable lease tokens, and compare-and-set completion. Execute network and Git work outside the claim transaction. The Compose database must become healthy and migrations must complete before the application starts.

**Rationale.** PostgreSQL already owns operational state. A transactional outbox supports restart recovery and concurrency without a separate queue service. Considered a managed queue and approximate vector search. The first-release design uses exact ranking over a small authorised set. [PostgreSQL version policy](https://www.postgresql.org/support/versioning/) · [Row locking](https://www.postgresql.org/docs/17/sql-select.html#SQL-FOR-UPDATE-SHARE) · [pgvector v1.0.0](https://github.com/pgvector/pgvector/tree/v1.0.0) · [Migration package](https://www.npmjs.com/package/node-pg-migrate/v/9.0.1) · [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)

## Git publication and ingestion

**Decision.** Fetch and push to the private repository over SSH. Use a restricted GitHub App installation for protected pull request operations. Match the approved head SHA when merging and keep required CI and branch protection active. Poll the verified authoritative ref for ingestion and enqueue idempotent reconciliations keyed by Git head and indexing profile.

**Rationale.** Publication is gated by both recorded Erwin approval and protected Git merge rules. Polling can recover missed or reordered events without a new public webhook endpoint. Considered a webhook as a wake-up mechanism. Any future webhook still requires an independent ref check. [Git fetch](https://git-scm.com/docs/git-fetch) · [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) · [GitHub merge API](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request) · [GitHub App authentication](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation)

## Email delivery

**Decision.** Use the ZeptoMail account's configured Send Mail HTTPS endpoint and token through native fetch. Deduplicate urgent mail, digest and escalation records in PostgreSQL. Store the provider receipt and client reference for reconciliation. Route uncertain outcomes to an operator reconciliation state before retrying.

**Rationale.** The existing decision specifies the provider and the Task queue as the decision surface. Treat provider acceptance as a submission receipt. Considered a standalone notification service and a vendor SDK. The first release needs one HTTP adapter and a durable outbox. [Send Mail API](https://www.zoho.com/cpaas/help/api/email-sending.html) · [ZeptoMail service migration note](https://cdn.zoho.com/blog/cpaas/zeptomail-is-now-zoho-cpaas.html)

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded stack pins and integration choices for implementation. |
