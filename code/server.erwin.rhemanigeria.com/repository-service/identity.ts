// Google OIDC identity (T008, ARCH-007). One-use state + nonce, PKCE,
// verified claims only. Explicit provisioning only: an unprovisioned but
// verified Google user is rejected, never auto-created.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  discovery, buildAuthorizationUrl, authorizationCodeGrant, randomState, randomNonce,
  type Configuration, type TokenEndpointResponseHelpers,
} from 'openid-client';
import { unauthenticated, unavailable } from '../common/errors.js';

export interface IdentityProvider {
  buildAuthorizationUrl(opts: { redirectUri: string }): Promise<{ url: URL; state: string; nonce: string; codeVerifier: string }>;
  exchangeCallback(opts: { callbackUrl: string; state: string; nonce: string; codeVerifier: string }): Promise<VerifiedClaims>;
}
export interface VerifiedClaims { issuer: string; subject: string; email: string; emailVerified: boolean; }

export function generatePkce(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export class GoogleOidcProvider implements IdentityProvider {
  private configPromise: Promise<Configuration> | null = null;
  constructor(private readonly clientId: string, private readonly clientSecret: string) {}
  private config(): Promise<Configuration> {
    this.configPromise ??= discovery(new URL('https://accounts.google.com'), this.clientId, undefined,
      (_as, _client, body) => { body.set("client_id", this.clientId); body.set("client_secret", this.clientSecret); }).catch(() => { this.configPromise = null; throw unavailable('Identity provider unavailable'); });
    return this.configPromise;
  }
  async buildAuthorizationUrl(opts: { redirectUri: string }) {
    const { codeVerifier, codeChallenge } = generatePkce();
    const state = randomState(); const nonce = randomNonce();
    const url = buildAuthorizationUrl(await this.config(), {
      redirect_uri: opts.redirectUri, response_type: 'code', scope: 'openid email profile',
      state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256',
    });
    return { url, state, nonce, codeVerifier };
  }
  async exchangeCallback(opts: { callbackUrl: string; state: string; nonce: string; codeVerifier: string }): Promise<VerifiedClaims> {
    let res: TokenEndpointResponseHelpers;
    try {
      res = await authorizationCodeGrant(await this.config(), new URL(opts.callbackUrl), {
        pkceCodeVerifier: opts.codeVerifier, expectedState: opts.state, expectedNonce: opts.nonce,
      });
    } catch { throw unauthenticated('Identity verification failed'); }
    const claims = res.claims();
    const c = claims as unknown as Record<string, unknown> | undefined;
    if (!c?.sub || c.iss !== 'https://accounts.google.com' || c.email_verified !== true || typeof c.email !== "string") {
      throw unauthenticated('Unverified identity claims');
    }
    return { issuer: String(c.iss), subject: String(c.sub), email: c.email as string, emailVerified: true };
  }
}

// Server-side pending login: one-use, short-lived, stores only PKCE/state/nonce.
// LIMITATION: in-memory only. Pending logins do not survive a process restart
// and are not shared across web instances, so multi-instance / rolling
// restarts drop in-flight logins (user retries). Acceptable for the single-
// instance pilot; a shared store is a known follow-up, not built here.
export interface PendingLogin { id: string; state: string; nonce: string; codeVerifier: string; redirectUri: string; expiresAt: number; used: boolean; }
export class InMemoryPendingLogins {
  private store = new Map<string, PendingLogin>();
  create(redirectUri: string, state: string, nonce: string, codeVerifier: string, ttlSeconds = 600): PendingLogin {
    const p: PendingLogin = { id: randomUUID(), state, nonce, codeVerifier, redirectUri, expiresAt: Date.now() + ttlSeconds * 1000, used: false };
    this.store.set(p.id, p); return p;
  }
  peek(id: string): PendingLogin | null {
    const p = this.store.get(id);
    if (!p || p.used || p.expiresAt <= Date.now()) return null;
    return p;
  }
  consume(id: string): PendingLogin {
    const p = this.store.get(id);
    if (!p || p.used || p.expiresAt <= Date.now()) throw unauthenticated('Login session expired or already used');
    p.used = true; this.store.delete(id); return p;
  }
}

export interface AccountRecord { id: string; issuer: string; subject: string; googleEmail: string; emailVerified: boolean; active: boolean; approvalRecord: string | null; }
export interface SessionRecord { id: string; accountId: string; csrfToken: string; createdAt: string; expiresAt: string; revokedAt: string | null; }

export interface IdentityStore {
  findByIssuerSubject(issuer: string, subject: string): Promise<AccountRecord | null>;
  findAccountById?(id: string): Promise<AccountRecord | null>;
  createSession(accountId: string, ttlSeconds: number): Promise<SessionRecord>;
  findSession(id: string): Promise<SessionRecord | null>;
  revokeSession(id: string): Promise<void>;
  touchLastLogin?(accountId: string): Promise<void>;
  touchLastActive?(accountId: string): Promise<void>;
  revokeAllSessions?(accountId: string): Promise<void>;
}

export async function authenticateClaims(store: IdentityStore, claims: VerifiedClaims): Promise<AccountRecord> {
  const account = await store.findByIssuerSubject(claims.issuer, claims.subject);
  if (!account) throw unauthenticated('Account not provisioned');
  if (!account.active || !account.emailVerified || !account.approvalRecord) throw unauthenticated('Account inactive');
  return account;
}

export function isSessionValid(session: SessionRecord | null, now: Date = new Date()): boolean {
  return !!session && !session.revokedAt && new Date(session.expiresAt) > now;
}
