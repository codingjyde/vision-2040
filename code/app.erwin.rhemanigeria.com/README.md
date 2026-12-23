# Erwin front-end — Chunk 2

Vite 6, React 19 and TypeScript (strict). Native JSON conversations plus
SSE realtime. Dashboard and Tasks are server-rendered by the server and
embedded in same-origin iframes (see below); there is no JSON API for
them.

## Running

Start the server first, on `PORT_WEB=20400`, then:

```sh
npm install
npm run dev
```

Vite proxies `/api`, `/auth`, `/dashboard`, `/tasks`, `/assets` and
`/health` to `http://127.0.0.1:20400` with `changeOrigin`, so cookies
(including the `erwin-csrf` double-submit cookie) work same-origin.
`/app/*`, `/conversations*` and `/login` are SPA routes: they are not
proxied and the history fallback serves `index.html` on refresh or deep
link. `VITE_API_BASE_URL` stays empty in `.env.example`; set it only if
the API lives on another origin.

Production reverse proxy: serve the SPA for `/app/*` and
`/conversations*` (history fallback to `index.html`), and proxy `/api`,
`/auth`, `/dashboard`, `/tasks`, `/assets` and `/health` to
`server:20400` (same origin). Do not proxy `/app/*`, `/conversations` or
`/login` to the server. The SPA shell routes are `/app/dashboard` and
`/app/tasks`; the server pages at `/dashboard` and `/tasks` remain
proxy-only (iframe embeds and direct visits), so the live Model Status
card and Tasks badge render in production.

## Production callback URLs (both origins, one server endpoint)

Both origins proxy `/auth/*` to the same server callback endpoint
(`GET /auth/google/callback` on `erwin:20400`), so a single
`GOOGLE_REDIRECT_URI` is registered with Google:

- Main app: `GOOGLE_REDIRECT_URI=https://erwin.rhemanigeria.com/auth/google/callback`
  (the app origin; set this value in `compose.production.yml`).
- Host: `https://host.erwin.rhemanigeria.com/auth/google/callback` reaches
  the same server endpoint through the host nginx `/auth/` proxy. Sign-in
  links pass `?returnTo=...` (e.g. `/users` on host, `/conversations` on
  app) and the server returns to that same-origin path after the callback.
  Do not register a second Google client for the host origin.
- `/api/host/*` is proxied only by the host origin; the app nginx returns
  404 for it. Traefik discovery is explicit per service
  (`traefik.enable=true` on app/host, `false` on erwin/migrate/postgres).

## Scripts

- `npm run dev` — development server
- `npm run build` — `tsc -b && vite build`
- `npm run lint` — ESLint, zero warnings
- `npm test` / `npm run test:watch` — Vitest + Testing Library (fetch mocked)

## Notes

- Routing is a small dependency-free history router (see `src/router.ts`):
  the app has three client routes, so React Router would add weight for
  no benefit.
- Auth state is probed with `GET /api/conversations`. The server has no
  `/me` endpoint, so the shell shows a generic "Signed in" label; no
  account data is invented.
- Realtime is SSE-first (`src/realtime/events.ts`): an app-wide stream
  (`GET /api/events`) and a per-thread stream
  (`GET /api/conversations/:id/events`). Cookie auth is automatic on the
  same-origin proxy. EventSource retries natively; the wrapper adds a
  capped manual reconnect (backoff, 5 attempts) and an `sseAvailable`
  signal. When SSE is down, Chat falls back to the chunk-1 polling of
  `GET /api/operations/:id` with backoff for in-flight requests only.
  `response.delta` carries metadata only (`{sequence, chars}`) and is
  never rendered as partial text; `response.completed` fetches the full
  Response via the operations API, and `response.failed` fetches the
  operation to surface its error category. Connections are singletons
  per URL and are closed on unmount, navigation and sign-out.
- Dashboard and Tasks are server-rendered HTML pages with no JSON API.
  The SPA embeds them in same-origin iframes (after a credentials probe
  for loading and error states) so server forms, CSRF, assignee checks
  and Draft vs Approved distinctions work natively. The front end adds
  only a native Model Status card driven by SSE `model.status` (unknown
  until the first event, never invented), a Tasks tab "Updated" badge
  plus iframe reload on `task.created` / `task.updated`, and a
  Draft/Approved explanatory banner. Decision actions are never
  reimplemented in the front end. Duplication risk: the server dashboard
  view also renders a static model-status line, so the live card can
  duplicate it until the server view drops its own line. The server
  HTML is never parsed or scraped into front-end data.
- No third-party analytics, Runable branding, or watermarks are used.
  Only brand tokens, fonts and the Erwin avatar were reused.
