# Proposed Amendment: ARCH-016 — Bring-Your-Own-Model (BYOM)

Status: Approved 2026-12-20. Incorporated into
`specs/001-system-architecture/spec.md` (FR-017, FR-028) and constitution
Principle VI. The "Proposed change" section below is retained as the
record of the proposal as written; where it conflicts with the
"Default model and fallback" section, the latter governs (NVIDIA NIM
default, GPT 6 Luna fallback).

## Proposed change

ARCH-016 currently states: single model (GPT 6 Luna) for all tasks,
hosted-only, no routing, no local inference.

Proposed replacement:

- The default model remains **GPT 6 Luna via OpenRouter**, hosted-only.
- Users may bring their own model (BYOM), prompted with the same
  access-filtered context the default would receive.
- BYOM keys are stored **server-side in a vault**, encrypted at rest,
  never returned to the client, never logged, and revocable by the user.
  All BYOM calls go through the repository service gateway, which
  assembles the prompt, applies access filtering, runs post-hoc checks,
  and records the model used in the audit trail.
- Local inference remains prohibited.

## Whitelist gate

A BYOM model is usable only if it is on the **model whitelist**. Per
decision 2026-12-25, the authoritative runtime whitelist is stored in
PostgreSQL (`byom_model_whitelist`) with monotonic revision numbers,
explicit per-destination approved content classes, and immutable
transactional audit records written on every Host Admin update.

When a user requests a model that is not on the whitelist, the system
creates an **approval task** for an admin. An admin approves or rejects
the model manually. A benchmark may be run as evidence to support the
admin's decision, but a passing benchmark score alone does not add a
model to the whitelist.

Models on the whitelist carry a tier:

- **Trusted** — approved by an admin. May answer, draft, and create tasks.
- **Unverified** — on the whitelist but not yet fully evaluated. May
  answer, with a visible model badge; may not create drafts or tasks.
- **Blocked** — removed from the whitelist. Requests are refused and the
  user is offered the default model.

## Default model and fallback

The server's default model is a whitelisted NVIDIA NIM model via
build.nvidia.com. **GPT 6 Luna via OpenRouter is the fallback model.**

The gateway MUST enforce a server-side rate limit of 40 requests per
minute for the NVIDIA account. When a client's request would exceed the
limit, the gateway MUST queue the request and return a message telling
the client to wait, rather than sending the request and receiving an
HTTP 429. On a 429, timeout, or throttling response, the gateway MUST
fall back to GPT 6 Luna via OpenRouter and record which model answered
in the audit trail and on the Response.

GPT 6 Luna via OpenRouter is also the permanent back-up if NVIDIA
removes or permanently blocks the account. The gateway MUST be able to
switch the default to the fallback without a code change, and Responses
MUST always identify which model answered.

## Provider example: NVIDIA NIM (build.nvidia.com)

NVIDIA Build offers 80+ models through an OpenAI-compatible REST API.
Its free tier is capped at 40 requests per minute (RPM) per account,
with dynamic throttling and HTTP 429 errors under load, and is
restricted to prototyping and non-commercial testing. Free-tier limits
cannot be raised.

Ask Erwin is used by a small volunteer team for an NGO, at low volume.
The free tier is therefore acceptable while use remains non-commercial
and within the 40 RPM cap, subject to the whitelist gate above. If
volume grows or use becomes commercial, NVIDIA models must move to a
paid or self-hosted endpoint (Partner Endpoints or self-hosted
deployments with an NVIDIA AI Enterprise licence). Client logic MUST
handle 429 responses with queuing, exponential backoff, and
rate-limiting middleware, and fall back to the default model when a
free-tier endpoint is throttled.

## Rationale

The corpus is organisational knowledge for a Bible school, not classified
material, and the default model is already routed through OpenRouter. The
risk of BYOM is therefore quality and consistency, not a new category of
exposure. The whitelist gate keeps a human decision over which models
touch the corpus, while the gateway keeps access filtering, citation
validation, and audit enforcement in one place regardless of model.
