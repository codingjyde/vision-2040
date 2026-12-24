import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { parseTrustedProxies, parseAllowedOrigins, loadConfig, isAllowedOrigin } from '../../common/config.js';
import { parseLsTreeZ, isManagedCorpusPath, GitReadBoundary } from '../../repository-service/git-read.js';
import { registerAuthRoutes, requestOrigin } from '../../web/auth.js';
import { InMemoryPendingLogins } from '../../repository-service/identity.js';

test('trustProxy parsing: unset dev loopback-only, unset prod false, explicit CIDRs, reject true', () => {
  assert.deepEqual(parseTrustedProxies(undefined, false), ['127.0.0.1', '::1']);
  assert.equal(parseTrustedProxies(undefined, true), false);
  assert.deepEqual(parseTrustedProxies('172.17.0.0/16, 10.0.0.1', true), ['172.17.0.0/16', '10.0.0.1']);
  assert.equal(parseTrustedProxies('', true), false);
  assert.throws(() => parseTrustedProxies('true', true));
  assert.throws(() => parseTrustedProxies('*', false));
  const cfg = loadConfig({ NODE_ENV: 'production', MODE: 'web', DATABASE_URL: 'x', GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's', GIT_REMOTE: 'r' });
  assert.equal(cfg.trustedProxies, false);
  assert.equal(cfg.gitRepoRoot, process.cwd());
  assert.ok(cfg.gitDraftWorktree.endsWith('/.erwin-drafts'));
});

test('allowed origins default includes both production hosts and loopback ports', () => {
  const d = parseAllowedOrigins(undefined);
  assert.ok(d.includes('https://erwin.rhemanigeria.com') && d.includes('https://host.erwin.rhemanigeria.com'));
  assert.ok(isAllowedOrigin('http://127.0.0.1:20401', d));
  assert.ok(!isAllowedOrigin('https://evil.example', d));
});

test('ls-tree -z parsing: real blob ids, Zone.Identifier skipped, outside prefix and dot paths rejected', () => {
  const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), d = 'd'.repeat(40);
  const raw = Buffer.from(`100644 blob ${a}\tdocs/x.md\0` + `100644 blob ${b}\tcorpus/y.md\0` + `100644 blob ${c}\tcode/erwin-ui-kit/foo:Zone.Identifier\0` + `100644 blob ${d}\t.git/config\0` + `100644 blob ${a}\tREADME.md\0`);
  const entries = parseLsTreeZ(raw);
  assert.deepEqual(entries.map((e) => e.path), ['docs/x.md', 'corpus/y.md']);
  assert.equal(entries[0]!.blobId, a);
  assert.equal(entries[1]!.blobId, b);
  assert.equal(isManagedCorpusPath('docs/a.md'), true);
  assert.equal(isManagedCorpusPath('docs/a:Zone.Identifier'), false);
  assert.equal(isManagedCorpusPath('.hidden/x'), false);
});

test('ls-tree -z parsing rejects tree entries, invalid blob ids and dot-segments inside managed prefixes', () => {
  const ok = 'e'.repeat(40);
  const rec = (meta: string, path: string) => `${meta}\t${path}\0`;
  const raw = Buffer.from(
    rec(`040000 tree ${ok}`, 'docs/subdir') +
    rec(`100644 blob ${'g'.repeat(40)}`, 'docs/bad-hex.md') +
    rec(`100644 blob ${'e'.repeat(39)}`, 'docs/short.md') +
    rec(`100644 blob ${'E'.repeat(40)}`, 'docs/uppercase.md') +
    rec(`100644 blob ${ok}`, 'docs/../escape.md') +
    rec(`100644 blob ${ok}`, 'docs/./dot.md') +
    rec(`100644 blob ${ok}`, 'docs/.hidden/x.md') +
    rec(`100644 blob ${ok}`, 'corpus/a/../b.md') +
    rec(`100644 blob ${ok}`, 'specs/good.md'),
  );
  assert.deepEqual(parseLsTreeZ(raw), [{ path: 'specs/good.md', blobId: ok, mode: '100644' }]);
  assert.equal(isManagedCorpusPath('docs/../escape.md'), false);
  assert.equal(isManagedCorpusPath('docs/./dot.md'), false);
  assert.equal(isManagedCorpusPath('docs/.hidden/x.md'), false);
});

test('parseTrustedProxies rejects case-insensitive true/* and garbage, accepts CIDR/IP/hostname', () => {
  for (const bad of ['TRUE', 'True', 'tRuE', '*', 'not-a-cidr!', '999.1.1.1', '10.0.0.0/33', '::1/129', '10.0.0.0/-1', '10.0.0.0/x', 'bad host', '-bad.example', 'bad-.example']) {
    assert.throws(() => parseTrustedProxies(bad, true), bad);
  }
  assert.deepEqual(parseTrustedProxies('172.16.0.0/12,10.0.0.0/8,::1,traefik.internal', true), ['172.16.0.0/12', '10.0.0.0/8', '::1', 'traefik.internal']);
});

test('parseAllowedOrigins: custom origins normalised, invalid entries rejected', () => {
  assert.deepEqual(parseAllowedOrigins('https://example.com/,http://127.0.0.1:20400,https://example.com'), ['https://example.com', 'http://127.0.0.1:20400']);
  for (const bad of ['not-a-url', 'ftp://example.com', 'https://', 'https://ok.example,garbage']) {
    assert.throws(() => parseAllowedOrigins(bad), bad);
  }
});

test('GitReadBoundary.listEntries uses ls-tree -z and returns blob ids', async () => {
  const blob = 'f'.repeat(40);
  const runner = { run: async () => { throw new Error('run must not be used'); }, runBuffer: async (args: string[]) => { assert.deepEqual(args.slice(0, 3), ['ls-tree', '-l', '-z']); return { stdout: Buffer.from(`100644 blob ${blob} 12\tspecs/plan.md\0`) }; } };
  const boundary = new GitReadBoundary(runner as never, '/repo', { record: async () => undefined } as never, false);
  assert.deepEqual(await boundary.listEntries('e'.repeat(40)), [{ path: 'specs/plan.md', blobId: blob, mode: '100644', size: 12 }]);
  assert.deepEqual(await boundary.listFiles('e'.repeat(40)), ['specs/plan.md']);
});

test('OIDC callbackUrl always uses deps.redirectUri regardless of stored origin; returnTo still honoured', async () => {
  const seen: string[] = [];
  const pending = new InMemoryPendingLogins();
  const app = Fastify({ trustProxy: true });
  registerAuthRoutes(app, {
    identityStore: { findByIssuerSubject: async () => ({ id: "a1", issuer: "https://accounts.google.com", subject: "sub", googleEmail: "a@b.c", emailVerified: true, active: true, approvalRecord: "0001" }), findSession: async () => null, createSession: async () => ({ id: 's1', accountId: 'a1', csrfToken: 't' }), revokeSession: async () => undefined } as never,
    provider: { buildAuthorizationUrl: async () => ({ url: new URL('https://accounts.google.com/x'), state: 'st', nonce: 'n', codeVerifier: 'v' }), exchangeCallback: async (o: { callbackUrl: string }) => { seen.push(o.callbackUrl); return { issuer: 'https://accounts.google.com', subject: 'sub', email: 'a@b.c', emailVerified: true }; } },
    pendingLogins: pending, sessionTtlSeconds: 60,
    redirectUri: 'https://erwin.rhemanigeria.com/auth/google/callback', cookieSecure: false,
    allowedOrigins: ['https://erwin.rhemanigeria.com', 'https://host.erwin.rhemanigeria.com'],
  } as never);
  // Stored origin differs from redirectUri and is otherwise allowed; the
  // token exchange must still use the registered redirectUri. The stored
  // returnTo (validated relative path) drives the post-login redirect.
  const created = pending.create('https://erwin.rhemanigeria.com/auth/google/callback', 'st', 'n', 'v', 600, '/users', 'https://host.erwin.rhemanigeria.com');
  const id = created.id;
  assert.equal(requestOrigin({ protocol: 'https', headers: { host: 'evil.example' } } as never, ['https://erwin.rhemanigeria.com']), undefined);
  const res = await app.inject({ method: 'GET', url: '/auth/google/callback?code=x&state=st', headers: { host: 'erwin.rhemanigeria.com', 'x-forwarded-proto': 'https', cookie: `erwin_pending=${id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(seen[0], 'https://erwin.rhemanigeria.com/auth/google/callback?code=x&state=st');
  assert.equal(res.headers.location, '/users');
  await app.close();
});

test('OIDC callback re-validation: stored origin no longer allowed still falls back to redirectUri', async () => {
  const seen: string[] = [];
  const pending = new InMemoryPendingLogins();
  const app = Fastify({ trustProxy: true });
  registerAuthRoutes(app, {
    identityStore: { findByIssuerSubject: async () => ({ id: "a1", issuer: "https://accounts.google.com", subject: "sub", googleEmail: "a@b.c", emailVerified: true, active: true, approvalRecord: "0001" }), findSession: async () => null, createSession: async () => ({ id: 's1', accountId: 'a1', csrfToken: 't' }), revokeSession: async () => undefined } as never,
    provider: { buildAuthorizationUrl: async () => ({ url: new URL('https://accounts.google.com/x'), state: 'st', nonce: 'n', codeVerifier: 'v' }), exchangeCallback: async (o: { callbackUrl: string }) => { seen.push(o.callbackUrl); return { issuer: 'https://accounts.google.com', subject: 'sub', email: 'a@b.c', emailVerified: true }; } },
    pendingLogins: pending, sessionTtlSeconds: 60,
    redirectUri: 'https://erwin.rhemanigeria.com/auth/google/callback', cookieSecure: false,
    // host origin was allowed when the pending login was created but is no
    // longer in the current allow-list at callback time.
    allowedOrigins: ['https://erwin.rhemanigeria.com'],
  } as never);
  const created = pending.create('https://erwin.rhemanigeria.com/auth/google/callback', 'st', 'n', 'v', 600, undefined, 'https://host.erwin.rhemanigeria.com');
  const res = await app.inject({ method: 'GET', url: '/auth/google/callback?code=x&state=st', headers: { host: 'erwin.rhemanigeria.com', 'x-forwarded-proto': 'https', cookie: `erwin_pending=${created.id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(seen[0], 'https://erwin.rhemanigeria.com/auth/google/callback?code=x&state=st');
  assert.equal(res.headers.location, '/dashboard');
  await app.close();
});
