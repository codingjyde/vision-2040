# Erwin front-end — Chunk 1

Vite 6, React 19 and TypeScript (strict). Native JSON conversations only;
Dashboard and Tasks are server-rendered by the server and embedded in
chunk 2.

## Running

Start the server first, on `PORT_WEB=20400`, then:

```sh
npm install
npm run dev
```

Vite proxies `/api`, `/auth`, `/dashboard`, `/tasks`, `/assets` and
`/health` to `http://127.0.0.1:20400` with `changeOrigin`, so cookies
(including the `erwin-csrf` double-submit cookie) work same-origin.
`/conversations*` and `/login` are SPA routes: they are not proxied and
the history fallback serves `index.html` on refresh or deep link.
`VITE_API_BASE_URL` stays empty in `.env.example`; set it only if the
API lives on another origin.

Production reverse proxy: serve the SPA for `/` and `/conversations*`
(history fallback to `index.html`), and proxy `/api`, `/auth`,
`/dashboard`, `/tasks`, `/assets` and `/health` to `server:20400`
(same origin). Do not proxy `/conversations` or `/login` to the server.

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
- Responses are polled via `GET /api/operations/:id` with backoff in
  chunk 1; server-sent events arrive in chunk 2.
- No third-party analytics, Runable branding, or watermarks are used.
  Only brand tokens, fonts and the Erwin avatar were reused.
