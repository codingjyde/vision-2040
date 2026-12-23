# Erwin operations runbook

Status: Draft. Owner: Rhema Nigeria. Version: 1.0.0.

## Local start

```sh
cd code
npm install --ignore-scripts
node node_modules/typescript/bin/tsc -p tsconfig.json
node --test "dist/tests/**/*.test.js"
MODE=all FIXTURE_MODE=true ERWIN_DEMO_MODE=1 node dist/main.js
```

## Production start

```sh
cd code
docker compose -f compose.production.yml up -d --build
```

Set secrets in the deployment environment only. Never commit `.env`.

## Migrations, backup and restore

```sh
DATABASE_URL=postgres://... npm run migrate
pg_dump "$DATABASE_URL" -f erwin-backup.sql
pg_restore -d "$DATABASE_URL" erwin-backup.sql
```

Verify restore on a disposable database before relying on it.

## Health checks

```sh
curl -fsS http://127.0.0.1:3000/health/live
curl -fsS http://127.0.0.1:3000/health/ready
```

## Rollback

Re-deploy the previous image and, if migrations changed schema in a
breaking way, restore from the pre-release backup. Do not edit merged
decision records directly on main.

## Server-Sent Events (SSE)

Realtime updates are served only by the web process (MODE=web or MODE=all),
never by a worker-only process. Endpoints are GET /api/events (signed-in
user scope) and GET /api/conversations/:id/events (owner only; missing and
non-owned conversations return an identical 404). Unauthenticated requests
return 401. Streams send connected on open and a heartbeat every 25 seconds.

Event types are limited to: connected, heartbeat, request.queued,
request.thinking, response.delta, response.completed, response.failed,
task.created, task.updated, model.status.

Payloads are ID-based only and must never contain raw question or response
text, passages, comments, or credentials. response.delta carries only
sequence and character-count metadata; clients fetch content via the API.
PostgreSQL LISTEN/NOTIFY (erwin_events) bridges processes when a database
is configured; otherwise an in-memory bus is used. On client disconnect the
server clears the heartbeat and unsubscribes. response.delta is only emitted
when a streaming gateway invokes the delta callback. The streaming
HttpGateway sends `stream: true` whenever the callback is present, parses
the SSE response incrementally, and forwards deltas as metadata only
(sequence and character count). It falls back to a non-streaming JSON parse
if the provider ignores `stream: true`, and throws on HTTP, network or
mid-stream errors so QueuedGateway can retry with a fallback model. Calls
without a delta callback keep the non-streaming behaviour and emit no
fabricated deltas.
