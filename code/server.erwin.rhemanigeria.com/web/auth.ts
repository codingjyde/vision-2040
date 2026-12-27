// Google OIDC routes (T008). Redirect flow with one-use pending logins,
// server-side sessions, httpOnly/sameSite cookies (Secure in production).
// CSRF: erwin-csrf cookie (non-HttpOnly, set at callback) plus header.
// State is checked BEFORE the pending login is burned (peek then consume).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { unauthenticated, unavailable, forbidden, AppError } from '../common/errors.js';
import { authenticateClaims, isSessionValid, type IdentityProvider, type IdentityStore } from '../repository-service/identity.js';
import type { AuditStore } from '../common/audit.js';
import { InMemoryPendingLogins } from '../repository-service/identity.js';
import { privateHeaders, setCookie, clearCookie, readCookies, safeEqual } from './http.js';
import { publishSafe, makeEvent, type EventBus } from '../common/events.js';
import { isAllowedOrigin } from '../common/config.js';
import type { EmailSender } from '../worker/zeptomail.js';
import { sendHostAdminLoginEmail } from '../worker/account-emails.js';

export interface AuthDeps {
  identityStore: IdentityStore;
  audit?: AuditStore;
  provider: IdentityProvider;
  pendingLogins?: InMemoryPendingLogins;
  sessionTtlSeconds: number;
  redirectUri: string; cookieSecure: boolean; eventBus?: EventBus;
  allowedOrigins?: string[];
  emailSender?: EmailSender;
  isHostAdmin?: (accountId: string) => Promise<boolean>;
  baseUrl?: string;
  hostBaseUrl?: string;
}

export function requestOrigin(req: FastifyRequest, allowedOrigins: readonly string[] | undefined): string | undefined {
  if (!allowedOrigins) return undefined;
  const host = req.headers.host;
  if (typeof host !== 'string' || !host) return undefined;
  const origin = `${req.protocol}://${host}`;
  return isAllowedOrigin(origin, allowedOrigins) ? origin : undefined;
}

const RETURN_TO_PREFIXES = ['/users', '/errors', '/features', '/audit', '/conversations', '/app/', '/dashboard', '/tasks'];
export function validateReturnTo(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/dashboard';
  let url: URL;
  try { url = new URL(raw, 'http://local'); } catch { return '/dashboard'; }
  if (url.origin !== 'http://local') return '/dashboard';
  return RETURN_TO_PREFIXES.some((prefix) => prefix.endsWith('/') ? url.pathname.startsWith(prefix) : url.pathname === prefix || url.pathname.startsWith(prefix + '/')) ? raw : '/dashboard';
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const pending = deps.pendingLogins ?? new InMemoryPendingLogins();
  app.get('/auth/google', async (req, reply) => {
    privateHeaders(req, reply);
    // Select the exact registered callback URI for this request's origin.
    // With an allowlist configured, an unlisted origin is rejected outright.
    const origin = requestOrigin(req, deps.allowedOrigins);
    if (deps.allowedOrigins && !origin) return reply.redirect('/login?error=auth_failed');
    const redirectUri = origin ? `${origin}/auth/google/callback` : deps.redirectUri;
    const { url, state, nonce, codeVerifier } = await deps.provider.buildAuthorizationUrl({ redirectUri });
    const returnTo = validateReturnTo((req.query as Record<string, unknown>)?.returnTo);
    const p = pending.create(redirectUri, state, nonce, codeVerifier, 600, returnTo === '/dashboard' ? undefined : returnTo, origin);
    setCookie(reply, 'erwin_pending', p.id, 600, deps.cookieSecure);
    return reply.redirect(url.toString());
  });
  const loginErrorUrl = (error: string): string => `/login?error=${error}`;
  app.get('/auth/google/callback', async (req, reply) => {
    privateHeaders(req, reply);
    const q = req.query as Record<string, string>;
    try {
    const pendingId = readCookies(req)['erwin_pending'];
    if (!pendingId || !q.state) throw unauthenticated('Login session missing');
    const peeked = pending.peek(pendingId);
    if (!peeked || peeked.state !== q.state) throw unauthenticated('State mismatch');
    // Verify the callback URI before consuming the pending login: re-derive
    // it from the current request origin and require it to be an allowlisted
    // origin whose callback URI matches the value stored at login start.
    // A mismatched or unlisted callback URI is rejected without burning state.
    if (deps.allowedOrigins) {
      const origin = requestOrigin(req, deps.allowedOrigins);
      if (!origin) throw unauthenticated('Callback origin not allowed');
      if (peeked.redirectUri !== `${origin}/auth/google/callback`) throw unauthenticated('Callback URI mismatch');
    }
    const p = pending.consume(pendingId); // burn only after state + callback URI match
    const claims = await deps.provider.exchangeCallback({
      callbackUrl: `${p.redirectUri}?${new URLSearchParams(q).toString()}`,
      state: p.state, nonce: p.nonce, codeVerifier: p.codeVerifier,
    });
    let account;
    try {
      account = await authenticateClaims(deps.identityStore, claims, { audit: deps.audit, correlationId: req.id });
    } catch (e) {
      // Browser flow: redirect, never leak JSON. Unprovisioned is distinct
      // from other auth failures (inactive account, bad token, ...).
      const unprovisioned = e instanceof AppError && e.category === 'unauthenticated' && e.message === 'Account not provisioned';
      return reply.redirect(loginErrorUrl(unprovisioned ? 'unprovisioned' : 'auth_failed'));
    }
    const session = await deps.identityStore.createSession(account.id, deps.sessionTtlSeconds);
    try { await deps.identityStore.touchLastLogin?.(account.id); } catch { /* best-effort: never fail login */ }
    if (claims.picture && deps.identityStore.updateAvatarUrl) {
      try { await deps.identityStore.updateAvatarUrl(account.id, claims.picture); } catch { /* best-effort */ }
    }
    if (deps.emailSender && deps.isHostAdmin && account.googleEmail) {
      void deps.isHostAdmin(account.id).then((isAdmin) => {
        if (!isAdmin) return;
        return sendHostAdminLoginEmail(deps.emailSender, {
          to: account.googleEmail,
          recipientName: account.displayName ?? null,
          ip: req.ip,
          correlationId: req.id,
          ...(deps.hostBaseUrl ? { hostBaseUrl: deps.hostBaseUrl } : {}),
          ...(deps.baseUrl ? { avatarBaseUrl: deps.baseUrl } : {}),
          idempotencyKey: `host-login:${session.id}`,
        });
      }).catch(() => undefined);
    }
    setCookie(reply, 'erwin_session', session.id, deps.sessionTtlSeconds, deps.cookieSecure);
    setCookie(reply, 'erwin-csrf', session.csrfToken, deps.sessionTtlSeconds, deps.cookieSecure, false);
    clearCookie(reply, 'erwin_pending', deps.cookieSecure);
    return reply.redirect(p.returnTo ?? '/dashboard');
    } catch {
      return reply.redirect(loginErrorUrl('auth_failed'));
    }
  });
  app.post('/auth/logout', async (req: FastifyRequest, reply) => {
    privateHeaders(req, reply);
    const cookies = readCookies(req);
    const sessionId = cookies['erwin_session'];
    if (!sessionId) throw unauthenticated('No session');
    const session = await deps.identityStore.findSession(sessionId);
    if (!isSessionValid(session)) throw unauthenticated('Session expired');
    const header = req.headers['x-csrf-token'];
    const cookieToken = cookies['erwin-csrf'];
    // Double-submit CSRF: header present AND header equals cookie token AND
    // both equal the server-side session token. Cookie-only or header-only
    // requests must fail.
    const ok = typeof header === 'string' && !!cookieToken &&
      safeEqual(header, session!.csrfToken) && safeEqual(cookieToken, session!.csrfToken) && safeEqual(header, cookieToken);
    if (!ok) throw forbidden('Anti-forgery check failed');
    await deps.identityStore.revokeSession(sessionId);
    publishSafe(deps.eventBus, makeEvent('session.revoked', { accountId: session!.accountId }));
    clearCookie(reply, 'erwin_session', deps.cookieSecure);
    clearCookie(reply, 'erwin-csrf', deps.cookieSecure, false);
    return reply.code(204).send();
  });
}
export { unavailable };
