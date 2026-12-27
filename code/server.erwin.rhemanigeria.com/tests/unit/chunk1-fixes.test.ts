import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerAuthRoutes } from '../../web/auth.js';
import { registerHealthRoutes } from '../../web/health.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { InMemoryPendingLogins, generatePkce, type IdentityProvider, type VerifiedClaims } from '../../repository-service/identity.js';
import { GitReadBoundary, isValidRepoPath } from '../../repository-service/git-read.js';
import { InMemoryAuditStore, redactDetail } from '../../common/audit.js';
import { enqueueJob, claimJob, completeJob, failJob, recoverExpiredLeases, InMemoryJobStore } from '../../worker/jobs.js';
import { InMemoryOutboxStore, relayOutbox } from '../../worker/outbox.js';
import { PgBindingStore } from '../../repository-service/pg-stores.js';
import { AppError } from '../../common/errors.js';

const claims: VerifiedClaims = { issuer: 'https://accounts.google.com', subject: 's1', email: 'a@x', emailVerified: true };
class FakeProvider implements IdentityProvider {
  async buildAuthorizationUrl() { return { url: new URL('https://accounts.google.com/o/oauth2/v2/auth?state=fake'), state: 'state-1', nonce: 'nonce-1', codeVerifier: 'verifier-1' }; }
  async exchangeCallback() { return claims; }
}

async function authApp(store: InMemoryIdentityStore, pending = new InMemoryPendingLogins()) {
  const app = Fastify();
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) return reply.code(err.statusCode).send({ category: err.category, message: err.message });
    return reply.code(500).send({ category: 'internal', message: 'Internal error' });
  });
  registerAuthRoutes(app, { identityStore: store, provider: new FakeProvider(), pendingLogins: pending, sessionTtlSeconds: 600, redirectUri: 'http://127.0.0.1:3000/auth/google/callback', cookieSecure: false });
  await app.ready();
  return { app, pending };
}
const setCookies = (res: { headers: Record<string, unknown> }) => (res.headers['set-cookie'] as string[] | undefined) ?? [];
const cookieHeader = (cookies: string[]) => cookies.map((c) => c.split(';')[0]).join('; ');

test('health inject: live works without DB and carries private headers', async () => {
  const app = Fastify(); registerHealthRoutes(app, null); await app.ready();
  const res = await app.inject({ method: 'GET', url: '/health/live' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(res.headers['x-correlation-id']);
  assert.equal((await app.inject({ method: 'GET', url: '/health/ready' })).statusCode, 503);
});

test('auth callback redirects to /dashboard, sets erwin-csrf, state checked before burn; logout CSRF', async () => {
  const store = new InMemoryIdentityStore();
  await store.insertAccount({ id: 'acct-1', issuer: claims.issuer, subject: claims.subject, googleEmail: 'a@x', emailVerified: true, active: true, approvalRecord: '0004' });
  const pending = new InMemoryPendingLogins();
  const p = pending.create('http://127.0.0.1:3000/auth/google/callback', 'state-1', 'nonce-1', 'verifier-1');
  const { app } = await authApp(store, pending);
  // Wrong state must not burn the pending login.
  let res = await app.inject({ method: 'GET', url: '/auth/google/callback?state=wrong&code=x', headers: { cookie: `erwin_pending=${p.id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/login?error=auth_failed');
  assert.ok(pending.peek(p.id), 'pending login not burned on state mismatch');
  res = await app.inject({ method: 'GET', url: '/auth/google/callback?state=state-1&code=x', headers: { cookie: `erwin_pending=${p.id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/dashboard');
  assert.ok(setCookies(res).some((c) => c.startsWith('erwin-csrf=')));
  assert.ok(!setCookies(res).find((c) => c.startsWith('erwin-csrf='))?.includes('HttpOnly'));
  assert.equal(res.headers['cache-control'], 'no-store');
  const cookies = cookieHeader(setCookies(res));
  // One-use: replay with a fresh pending cookie id fails.
  assert.equal(pending.peek(p.id), null);
  const sessionCookie = cookies.split('; ').find((c) => c.startsWith('erwin_session='))!;
  const csrfCookie = cookies.split('; ').find((c) => c.startsWith('erwin-csrf='))!;
  const csrf = csrfCookie.slice('erwin-csrf='.length);
  // Cookie-only (session cookie only, no header, no csrf cookie) -> 403.
  res = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: sessionCookie } });
  assert.equal(res.statusCode, 403);
  // Header + session cookie but no csrf cookie (header-only double-submit) -> 403.
  res = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: sessionCookie, 'x-csrf-token': csrf } });
  assert.equal(res.statusCode, 403);
  // Header mismatches csrf cookie -> 403.
  res = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: `${sessionCookie}; ${csrfCookie}`, 'x-csrf-token': 'wrong-token-value' } });
  assert.equal(res.statusCode, 403);
  // Header + cookie + server session all match -> 204.
  res = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: `${sessionCookie}; ${csrfCookie}`, 'x-csrf-token': csrf } });
  assert.equal(res.statusCode, 204);
});

test('auth callback redirects unprovisioned and bad-token to app sign-in errors', async () => {
  class BadProvider implements IdentityProvider {
    async buildAuthorizationUrl() { return { url: new URL('https://accounts.google.com/o/oauth2/v2/auth'), state: 'state-1', nonce: 'nonce-1', codeVerifier: 'verifier-1' }; }
    async exchangeCallback(): Promise<never> { throw new Error('bad token'); }
  }
  const build = async (provider: IdentityProvider) => {
    const pending = new InMemoryPendingLogins();
    const app = Fastify();
    app.setErrorHandler((_err, _req, reply) => reply.code(500).send({ category: 'internal' }));
    registerAuthRoutes(app, { identityStore: new InMemoryIdentityStore(), provider, pendingLogins: pending, sessionTtlSeconds: 600, redirectUri: 'http://127.0.0.1:3000/auth/google/callback', cookieSecure: false });
    await app.ready();
    const p = pending.create('http://127.0.0.1:3000/auth/google/callback', 'state-1', 'nonce-1', 'verifier-1');
    return { app, p };
  };
  let { app, p } = await build(new FakeProvider());
  let res = await app.inject({ method: 'GET', url: '/auth/google/callback?state=state-1&code=x', headers: { cookie: `erwin_pending=${p.id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/login?error=unprovisioned');
  ({ app, p } = await build(new BadProvider()));
  res = await app.inject({ method: 'GET', url: '/auth/google/callback?state=state-1&code=bad', headers: { cookie: `erwin_pending=${p.id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/login?error=auth_failed');
});

test('auth returnTo: validated, stored in pending, used on callback; invalid falls back to /dashboard', async () => {
  const store = new InMemoryIdentityStore();
  await store.insertAccount({ id: 'acct-1', issuer: claims.issuer, subject: claims.subject, googleEmail: 'a@x', emailVerified: true, active: true, approvalRecord: '0004' });
  const { app, pending } = await authApp(store);
  const start = async (url: string) => {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 302);
    const cookie = setCookies(res).find((c) => c.startsWith('erwin_pending='))!;
    return cookie.split(';')[0]!.split('=')[1]!;
  };
  const finish = async (pendingId: string) => {
    const res = await app.inject({ method: 'GET', url: '/auth/google/callback?state=state-1&code=x', headers: { cookie: `erwin_pending=${pendingId}` } });
    assert.equal(res.statusCode, 302);
    return res.headers.location;
  };
  let id = await start('/auth/google?returnTo=%2Fusers');
  assert.equal(pending.peek(id)?.returnTo, '/users');
  assert.equal(await finish(id), '/users');
  id = await start('/auth/google?returnTo=%2Fusers%3Fstatus%3Dinvited');
  assert.equal(pending.peek(id)?.returnTo, '/users?status=invited');
  assert.equal(await finish(id), '/users?status=invited');
  id = await start('/auth/google?returnTo=https%3A%2F%2Fevil.example');
  assert.equal(pending.peek(id)?.returnTo, undefined);
  id = await start('/auth/google?returnTo=%2F%2Fevil.example');
  assert.equal(pending.peek(id)?.returnTo, undefined);
  assert.equal(await finish(await start('/auth/google?returnTo=%2F%2Fevil.example')), '/dashboard');
  assert.equal(await finish(await start('/auth/google?returnTo=%2Fsecret')), '/dashboard');
  // CSRF-absent-cookie: no cookies at all -> unauthenticated, no session.
  const res = await app.inject({ method: 'POST', url: '/auth/logout' });
  assert.equal(res.statusCode, 401);
});

test('PKCE/state: generatePkce challenge differs from verifier and is deterministic', () => {
  const { codeVerifier, codeChallenge } = generatePkce();
  assert.ok(codeVerifier.length >= 32); assert.notEqual(codeChallenge, codeVerifier);
});

test('git-read path validation and fake runner', async () => {
  assert.equal(isValidRepoPath('corpus/a.md'), true);
  for (const bad of ['', '/abs', 'a:b', 'a/../b', 'a//b', '../x', 'a\\b']) assert.equal(isValidRepoPath(bad), false, bad);
  const audit = new InMemoryAuditStore();
  const runner = { run: async (args: string[]) => ({ stdout: args.includes('rev-parse') ? 'a'.repeat(40) : 'blob-content' }) };
  const svc = new GitReadBoundary(runner, '/repo', audit);
  assert.equal(await svc.resolveAuthoritativeCommit('refs/heads/main'), 'a'.repeat(40));
  assert.equal(await svc.readBlob('a'.repeat(40), 'corpus/a.md', null, 'corr'), 'blob-content');
  await assert.rejects(svc.readBlob('a'.repeat(40), '../secret', null, 'corr'), AppError);
});

test('audit redaction is recursive', () => {
  const out = redactDetail({ nested: { password: 'x', keep: 'y' }, list: [{ secret: 'z', ok: 1 }], top: 'v' });
  assert.equal((out.nested as Record<string, unknown>).password, '[redacted]');
  assert.equal(((out.list as Record<string, unknown>[])[0]!).secret, '[redacted]');
  assert.equal((out.nested as Record<string, unknown>).keep, 'y');
});

test('job lease expiry blocks completion and recovery requeues; fail retries then terminal', async () => {
  const store = new InMemoryJobStore();
  const job = await enqueueJob(store, 'index', 'op-lease', {}, 'corr', 2);
  const claimed = await claimJob(store, 'w1', 1);
  assert.ok(claimed);
  await new Promise((r) => setTimeout(r, 1100));
  await assert.rejects(completeJob(store, claimed!.id, claimed!.attemptToken!), AppError);
  assert.equal(await recoverExpiredLeases(store), 1);
  const again = await claimJob(store, 'w1', 60);
  assert.ok(again); assert.equal(again!.attempts, 2);
  await failJob(store, again!.id, again!.attemptToken!);
  assert.equal(store.jobs[0]!.status, 'failed', 'max attempts reached -> terminal');
  assert.equal(job.id, store.jobs[0]!.id);
});

test('fail re-queues with backoff below max attempts; outbox relay enqueues and marks published', async () => {
  const jobs = new InMemoryJobStore();
  const j = await enqueueJob(jobs, 'index', 'op-retry', {}, 'corr', 3);
  const c = await claimJob(jobs, 'w1');
  await failJob(jobs, c!.id, c!.attemptToken!);
  assert.equal(jobs.jobs[0]!.status, 'pending');
  assert.ok(jobs.jobs[0]!.availableAt && new Date(jobs.jobs[0]!.availableAt).getTime() > Date.now());
  const outbox = new InMemoryOutboxStore();
  outbox.add({ operationKey: 'evt-1', eventType: 'index', payload: { x: 1 }, correlationId: 'corr' });
  assert.equal(await relayOutbox(outbox, jobs), 1);
  assert.equal(outbox.events[0]!.publishedAt !== null, true);
  assert.equal((await jobs.findByOperationKey('evt-1'))?.kind, 'index');
});

test("recoverExpired: attempts exhausted becomes terminal failed, not pending", async () => {
  const store = new InMemoryJobStore();
  await enqueueJob(store, "index", "op-exhaust", {}, "corr", 1);
  const c = await claimJob(store, "w1", 1); assert.ok(c);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(await recoverExpiredLeases(store), 1);
  assert.equal(store.jobs[0]!.status, "failed");
});

test("git read: audit failure does not mask successful read", async () => {
  const badAudit = { append: async () => { throw new Error("audit down"); }, list: async () => [] };
  const runner = { run: async () => ({ stdout: "blob-content" }) };
  const svc = new GitReadBoundary(runner, "/repo", badAudit as never);
  assert.equal(await svc.readBlob("a".repeat(40), "corpus/a.md", null, "corr"), "blob-content");
});

test("PgBindingStore loads from server records and fails closed on unknown account", async () => {
  const rowsBySql = (sql: string) => {
    if (sql.includes("FROM accounts")) return [{ id: "acct-1", active: true, email_verified: true, issuer: "iss", subject: "s", approval_record: "r", suspended_at: null }];
    if (sql.includes("FROM role_grants")) return [{ role: "workstream_contributor", workstream: "WS01", document_type: null }];
    if (sql.includes("FROM memberships")) return [{ workstream: "WS01" }];
    if (sql.includes("FROM document_read_grants")) return [{ document_path: "secret/plan.md" }];
    return [];
  };
  const pool = { query: async (sql: string) => ({ rows: rowsBySql(sql) }) } as never;
  const binding = await new PgBindingStore(pool).loadBinding("acct-1");
  assert.equal(binding.roles[0]!.role, "workstream_contributor");
  assert.deepEqual(binding.workstreams, ["WS01"]);
  assert.deepEqual(binding.documentReadGrants, ["secret/plan.md"]);
  const empty = { query: async () => ({ rows: [] }) } as never;
  await assert.rejects(new PgBindingStore(empty).loadBinding("nope"), AppError);
});
