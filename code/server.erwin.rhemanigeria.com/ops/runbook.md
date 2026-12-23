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
