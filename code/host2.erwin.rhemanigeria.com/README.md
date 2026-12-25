# Erwin Host — Host Admin

DevOps host administration web app for Rhema Nigeria Vision 2040.
Separate from the main app (`code/app.erwin.rhemanigeria.com`): it talks
only to the server's `/api/host/*` routes and requires the `host_admin`
role grant.

## Run (development)

1. Start the server first with `PORT_WEB=20400` and `HOST_ADMIN_ENABLED=true`.
2. In this directory: `npm install`, then `npm run dev` (port 20403).

The Vite dev server proxies `/api`, `/auth` and `/health` to
`http://127.0.0.1:20400`, so sign-in and CSRF cookies stay same-origin.
`/login` is not proxied: the SPA history fallback serves the host
SignIn route.

## Production

Serve the built SPA for `/` behind a reverse proxy and proxy `/api` and
`/auth` to the server on port 20400. Use SPA fallback (serve the SPA
index) for `/login` and `/users*` rather than proxying them to the
server. Keep `HOST_ADMIN_ENABLED=true`
server-side; without it the server does not register `/api/host/*` and
this app shows the "Host Admin is disabled" panel.

## Scripts

- `npm run dev` — Vite dev server on 20403.
- `npm run build` — `tsc -b && vite build`.
- `npm run lint` — ESLint, zero warnings allowed.
- `npm test` — Vitest (mocked fetch).

Chunk 1 covers the shell, access gate, and Users page (list, invite,
suspend, reinstate). Chunk 2 is complete: full user detail (role
grants, revocation, permission history, point-in-time lookup),
read-only Preview, Errors, Feature Flags, and the Audit Log. All
pages use live `/api/host/*` data; there is no mock data.

Preview renders JSON projections from
`GET /api/host/preview/:userId/{dashboard,tasks,conversations}`, not
server-rendered HTML. It is read-only: the page contains no mutation
controls.
