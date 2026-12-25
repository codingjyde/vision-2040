import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createHostAdminApp, registerPublicFeatureRoutes, type HostAdminDeps } from '../../web/host-admin.js';
import { InMemoryHostAdminStore, DEFAULT_FEATURE_FLAGS, type HostUser } from '../../repository-service/host-admin.js';
import { InMemoryAuditStore } from '../../common/audit.js';
import { AppError } from '../../common/errors.js';

function user(id: string, roles: HostUser['roles'] = []): HostUser {
  return { id, googleEmail: `${id}@example.test`, active: true, createdAt: '2026-01-01T00:00:00.000Z', lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles };
}
function seed() {
  return new InMemoryHostAdminStore({
    users: [
      user('admin-1', [{ id: 'g-admin', role: 'host_admin', workstream: null, documentType: null, active: true }]),
      user('user-1'),
    ],
    errorEvents: [{ id: 'e1', accountId: 'user-1', correlationId: 'c1', source: 'web', route: '/x', category: 'internal', message: 'token=secret123 boom', statusCode: 500, occurredAt: '2026-01-02T00:00:00.000Z' }],
  });
}
function deps(store = seed(), audit = new InMemoryAuditStore(), extra: Partial<HostAdminDeps> = {}): HostAdminDeps {
  const sessions: Record<string, string> = { 'admin-1': 'csrf-1', 'user-1': 'csrf-2' };
  return {
    store, audit, enabled: true, ...extra,
    requireAccount: async (req) => {
      const id = req.headers['x-test-account'];
      if (typeof id !== 'string' || !(id in sessions)) throw new AppError('unauthenticated', 'no session');
      return { id, session: { csrfToken: sessions[id]! } };
    },
  };
}
const csrfHeaders = { 'x-test-account': 'admin-1', 'x-csrf-token': 'csrf-1', cookie: 'erwin-csrf=csrf-1' };
const admin = { 'x-test-account': 'admin-1' };

test('enabled undefined registers nothing -> 404', async () => {
  const app = createHostAdminApp(deps(seed(), new InMemoryAuditStore(), { enabled: undefined }));
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users', headers: admin })).statusCode, 404);
  await app.close();
});
test('disabled registers nothing -> 404', async () => {
  const app = createHostAdminApp(deps(seed(), new InMemoryAuditStore(), { enabled: false }));
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users', headers: admin })).statusCode, 404);
  await app.close();
});
test('non-admin 403, unauthenticated 401, admin allowed', async () => {
  const app = createHostAdminApp(deps());
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users', headers: { 'x-test-account': 'user-1' } })).statusCode, 403);
  const ok = await app.inject({ method: 'GET', url: '/api/host/users', headers: admin });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.headers['x-frame-options'], 'DENY');
  assert.ok(ok.headers['x-correlation-id']);
  assert.equal((ok.json() as { items: unknown[] }).items.length, 2);
  await app.close();
});
test('CSRF missing on mutation -> 403; suspend revokes sessions; self-suspend blocked; reinstate', async () => {
  const store = seed(); store.addSession('user-1', 's1');
  const app = createHostAdminApp(deps(store));
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: admin, payload: { reason: 'x' } })).statusCode, 403);
  const r = await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: csrfHeaders, payload: { reason: 'abuse' } });
  assert.equal(r.statusCode, 200); assert.equal(r.json().active, false);
  assert.deepEqual(store.sessionIds('user-1'), []);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/admin-1/suspend', headers: csrfHeaders, payload: { reason: 'x' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: csrfHeaders, payload: {} })).statusCode, 422);
  const re = await app.inject({ method: 'POST', url: '/api/host/users/user-1/reinstate', headers: csrfHeaders, payload: { reason: 'ok' } });
  assert.equal(re.statusCode, 200); assert.equal(re.json().active, true);
  await app.close();
});
test('last-admin host_admin revoke blocked; grant then revoke other user', async () => {
  const store = seed();
  const app = createHostAdminApp(deps(store));
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/host/users/admin-1/roles/g-admin', headers: csrfHeaders, payload: { reason: 'x' } })).statusCode, 409);
  const g = await app.inject({ method: 'POST', url: '/api/host/users/user-1/roles', headers: csrfHeaders, payload: { role: 'workstream_lead', workstream: 'Training', reason: 'init' } });
  assert.equal(g.statusCode, 201);
  const grantId = g.json().grantId;
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/host/users/user-1/roles/${grantId}`, headers: csrfHeaders, payload: { reason: 'rotation' } })).statusCode, 200);
  await app.close();
});
test('history chronology and permissions/at', async () => {
  const store = seed();
  const app = createHostAdminApp(deps(store));
  const g = await app.inject({ method: 'POST', url: '/api/host/users/user-1/roles', headers: csrfHeaders, payload: { role: 'workstream_lead', workstream: 'Training', reason: 'init' } });
  store.history[0]!.effectiveAt = '2026-01-02T00:00:00.000Z';
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users/user-1/permissions/history', headers: admin })).statusCode, 200);
  const at = await app.inject({ method: 'GET', url: '/api/host/users/user-1/permissions/at?timestamp=2026-01-03T00:00:00.000Z', headers: admin });
  assert.deepEqual(at.json().workstreamGrants, ['Training']);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users/user-1/permissions/at', headers: admin })).statusCode, 422);
  await app.close();
});
test('preview GET sets header, audits, no mutation; POST -> 404', async () => {
  const store = seed(); const audit = new InMemoryAuditStore();
  const before = store.sessionIds('user-1').length;
  const app = createHostAdminApp(deps(store, audit));
  const r = await app.inject({ method: 'GET', url: '/api/host/preview/user-1/dashboard', headers: admin });
  assert.equal(r.statusCode, 200); assert.equal(r.headers['x-erwin-preview-user'], 'user-1');
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/preview/user-1/dashboard', headers: csrfHeaders })).statusCode, 404);
  assert.equal(store.sessionIds('user-1').length, before);
  assert.ok((await audit.list()).some((e) => e.action === 'preview.dashboard'));
  await app.close();
});
test('errors list redacted; audit list filtered host_admin', async () => {
  const audit = new InMemoryAuditStore();
  const store = seed();
  const recorded = await store.recordErrorEvent({ accountId: 'user-1', correlationId: 'c2', source: 'web', route: '/x', category: 'internal', message: 'token=secret123 boom', statusCode: 500 });
  const app = createHostAdminApp(deps(store, audit));
  await app.inject({ method: 'GET', url: '/api/host/errors', headers: admin });
  const one = await app.inject({ method: 'GET', url: `/api/host/errors/${recorded.id}`, headers: admin });
  assert.equal(one.statusCode, 200); assert.ok(!JSON.stringify(one.body).includes('secret123'));
  const list = await app.inject({ method: 'GET', url: '/api/host/audit', headers: admin });
  assert.equal(list.statusCode, 200);
  assert.ok((list.json() as { items: { actorKind: string }[] }).items.every((e) => e.actorKind === 'host_admin'));
  await app.close();
});
test('features defaults, PATCH toggles + audit, unknown rejected; public exposes only public keys', async () => {
  const store = seed(); const audit = new InMemoryAuditStore();
  const app = createHostAdminApp(deps(store, audit));
  const list = await app.inject({ method: 'GET', url: '/api/host/features', headers: admin });
  assert.equal(list.json().length, DEFAULT_FEATURE_FLAGS.length);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/host/features/byom', headers: csrfHeaders, payload: { enabled: true, reason: 'pilot' } })).statusCode, 200);
  assert.equal((await store.getFeatureFlag('byom'))?.enabled, true);
  assert.ok((await audit.list()).some((e) => e.action === 'feature.toggled'));
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/host/features/nope', headers: csrfHeaders, payload: { enabled: true, reason: 'x' } })).statusCode, 422);
  const pub = Fastify({ logger: false }); registerPublicFeatureRoutes(pub, { store });
  const pres = await pub.inject({ method: 'GET', url: '/api/features' });
  assert.equal(pres.statusCode, 200);
  const keys = (pres.json() as { features: { key: string }[] }).features.map((f) => f.key);
  assert.deepEqual(keys, [...keys].sort());
  assert.ok(keys.includes('byom') && keys.includes('conversations_enabled'));
  await pub.close(); await app.close();
});

test('not-found envelope + headers for unmatched host routes', async () => {
  const app = createHostAdminApp(deps());
  for (const [method, url] of [['GET', '/api/host/nope'], ['POST', '/api/host/preview/user-1/dashboard']] as const) {
    const r = await app.inject({ method, url, headers: csrfHeaders });
    assert.equal(r.statusCode, 404); assert.equal((r.json() as any).error.category, 'not_found');
    assert.equal(r.headers['cache-control'], 'no-store'); assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-frame-options'], 'DENY'); assert.ok((r.json() as any).error.correlationId);
  }
  await app.close();
});
test('handler error returns envelope', async () => {
  const app = createHostAdminApp(deps());
  const r = await app.inject({ method: 'GET', url: '/api/host/users/nope', headers: admin });
  assert.equal(r.statusCode, 404); assert.equal((r.json() as any).error.category, 'not_found');
  await app.close();
});
test('CSRF fail-closed when session absent (with and without headers)', async () => {
  const d = deps(); d.requireAccount = async () => ({ id: 'admin-1' });
  const app = createHostAdminApp(d);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: admin, payload: { reason: 'x' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: csrfHeaders, payload: { reason: 'x' } })).statusCode, 403);
  await app.close();
});
test('denied CSRF writes denied audit entry', async () => {
  const audit = new InMemoryAuditStore(); const app = createHostAdminApp(deps(seed(), audit));
  await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: admin, payload: { reason: 'x' } });
  assert.ok((await audit.list()).some((e) => e.action === 'user.suspend.denied'));
  await app.close();
});
test('error-event reads scrub raw seeded messages', async () => {
  const app = createHostAdminApp(deps());
  const list = await app.inject({ method: 'GET', url: '/api/host/errors', headers: admin });
  assert.ok(!list.body.includes('secret123'));
  const one = await app.inject({ method: 'GET', url: '/api/host/errors/e1', headers: admin });
  assert.ok(!one.body.includes('secret123'));
  await app.close();
});
test('two-admin revoke own succeeds; suspended admin guard 403', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('admin-1', [{ id: 'g1', role: 'host_admin', workstream: null, documentType: null, active: true }]), user('admin-2', [{ id: 'g2', role: 'host_admin', workstream: null, documentType: null, active: true }]), user('user-1')] });
  const app = createHostAdminApp(deps(store));
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/host/users/admin-1/roles/g1', headers: csrfHeaders, payload: { reason: 'x' } })).statusCode, 200);
  await store.suspendUser('user-1', 'x', 'admin-1');
  const d2 = deps(store); d2.requireAccount = async () => ({ id: 'admin-1', session: { csrfToken: 'csrf-1' } });
  const app2 = createHostAdminApp(d2);
  assert.equal((await app2.inject({ method: 'GET', url: '/api/host/users', headers: admin })).statusCode, 403);
  await app.close(); await app2.close();
});
test('Decision 0004 via HTTP: second decision_approver grant -> 409', async () => {
  const app = createHostAdminApp(deps());
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/roles', headers: csrfHeaders, payload: { role: 'decision_approver', reason: 'r' } })).statusCode, 201);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/admin-1/roles', headers: csrfHeaders, payload: { role: 'decision_approver', reason: 'r' } })).statusCode, 409);
  await app.close();
});
test('CSRF required for reinstate, grant, revoke, PATCH', async () => {
  const app = createHostAdminApp(deps());
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/reinstate', headers: admin, payload: { reason: 'x' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/roles', headers: admin, payload: { role: 'editor', reason: 'x' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/host/users/user-1/roles/x', headers: admin, payload: { reason: 'x' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/host/features/byom', headers: admin, payload: { enabled: true, reason: 'x' } })).statusCode, 403);
  await app.close();
});
test('pagination clamp behaviour', async () => {
  const app = createHostAdminApp(deps());
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users?limit=0', headers: admin })).json().items.length, 1);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users?limit=abc', headers: admin })).json().items.length, 2);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users?limit=999', headers: admin })).json().items.length, 2);
  await app.close();
});
test('preview rate-limit 429; tasks+conversations preview', async () => {
  const app = createHostAdminApp(deps());
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/preview/user-1/tasks', headers: admin })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/preview/user-1/conversations', headers: admin })).statusCode, 200);
  for (let i = 0; i < 29; i++) await app.inject({ method: 'GET', url: '/api/host/preview/user-1/dashboard', headers: admin });
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/preview/user-1/dashboard', headers: admin })).statusCode, 429);
  await app.close();
});
test('public-features excludes non-public flag and shape is key/enabled only', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('admin-1')], flags: [...DEFAULT_FEATURE_FLAGS, { key: 'internal_secret_flag', enabled: true, description: 'x', updatedAt: '2026-01-01T00:00:00.000Z', updatedByAccountId: null }] });
  const pub = Fastify({ logger: false }); registerPublicFeatureRoutes(pub, { store });
  const r = await pub.inject({ method: 'GET', url: '/api/features' });
  const keys = (r.json() as any).features.map((f: any) => f.key);
  assert.ok(!keys.includes('internal_secret_flag'));
  assert.ok((r.json() as any).features.every((f: any) => Object.keys(f).sort().join(',') === 'enabled,key'));
  await pub.close();
});
test('disabled gate for mutation + preview -> 404', async () => {
  const app = createHostAdminApp(deps(seed(), new InMemoryAuditStore(), { enabled: false }));
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/preview/user-1/dashboard', headers: admin })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: csrfHeaders, payload: { reason: 'x' } })).statusCode, 404);
  await app.close();
});
test('audit actorKind override rejected', async () => {
  const app = createHostAdminApp(deps());
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/audit?actorKind=system', headers: admin })).statusCode, 403);
  await app.close();
});

// --- Chunk 3 closure additions (2026-12-23) ---
test('suspend revokes sessions and session-backed resolver then returns 401; reinstate restores active flag', async () => {
  const store = seed(); store.addSession('user-1', 's1'); store.addSession('user-1', 's2');
  // Simulate sessionAccountResolver: session must exist in store (suspend revokes them)
  // and account must be active. No live session -> unauthenticated (401).
  const d = deps(store);
  d.requireAccount = async (req) => {
    const id = req.headers['x-test-account'];
    if (typeof id !== 'string' || !(id in { 'admin-1': 1, 'user-1': 1 })) throw new AppError('unauthenticated', 'no session');
    const live = store.sessionIds(id);
    if (id === 'user-1' && live.length === 0) throw new AppError('unauthenticated', 'session revoked');
    const u = await store.getUser(id); if (!u?.active) throw new AppError('unauthenticated', 'inactive account');
    return { id, session: { csrfToken: id === 'admin-1' ? 'csrf-1' : 'csrf-2' } };
  };
  const app = createHostAdminApp(d);
  assert.equal((await store.getUser('user-1'))?.sessionCount, 2);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users', headers: { 'x-test-account': 'user-1' } })).statusCode, 403); // not host_admin
  const r = await app.inject({ method: 'POST', url: '/api/host/users/user-1/suspend', headers: csrfHeaders, payload: { reason: 'abuse' } });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(store.sessionIds('user-1'), []);
  assert.equal((await store.getUser('user-1'))?.sessionCount, 0);
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users', headers: { 'x-test-account': 'user-1' } })).statusCode, 401);
  const re = await app.inject({ method: 'POST', url: '/api/host/users/user-1/reinstate', headers: csrfHeaders, payload: { reason: 'ok' } });
  assert.equal(re.statusCode, 200); assert.equal((await store.getUser('user-1'))?.active, true);
  await app.close();
});
test('route-level users filters: status, search, role', async () => {
  const store = new InMemoryHostAdminStore({
    users: [
      { ...user('admin-1', [{ id: 'g-admin', role: 'host_admin', workstream: null, documentType: null, active: true }]), lastLoginAt: '2026-01-02T00:00:00.000Z' },
      user('user-1'),
      user('user-invited'),
    ],
    errorEvents: [],
  });
  await store.suspendUser('user-1', 'x', 'admin-1');
  const app = createHostAdminApp(deps(store));
  const suspendedRes = (await app.inject({ method: 'GET', url: '/api/host/users?status=suspended', headers: admin })).json();
  assert.deepEqual(suspendedRes.items.map((u: any) => u.id), ['user-1']);
  assert.deepEqual(suspendedRes.counts, { total: 3, active: 1, invited: 1, suspended: 1 });
  assert.equal(suspendedRes.total, 1);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/host/users?status=active', headers: admin })).json().items.map((u: any) => u.id), ['admin-1']);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/host/users?status=invited', headers: admin })).json().items.map((u: any) => u.id), ['user-invited']);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/host/users?search=USER-1', headers: admin })).json().items.map((u: any) => u.id), ['user-1']);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/host/users?role=host_admin', headers: admin })).json().items.map((u: any) => u.id), ['admin-1']);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/host/users?role=editor', headers: admin })).json().items, []);
  await app.close();
});
test('route-level errors filters: category, source, accountId', async () => {
  const store = seed();
  await store.recordErrorEvent({ accountId: 'admin-1', correlationId: 'c9', source: 'server', route: '/y', category: 'auth', message: 'plain', statusCode: 403 });
  const app = createHostAdminApp(deps(store));
  const ids = async (q: string) => (await app.inject({ method: 'GET', url: `/api/host/errors?${q}`, headers: admin })).json().items.map((e: any) => e.id);
  assert.deepEqual(await ids('category=auth'), (await store.listErrorEvents({ category: 'auth' })).events.map((e: any) => e.id));
  assert.ok((await ids('category=auth')).length === 1 && (await ids('source=web')).length === 1 && (await ids('accountId=admin-1')).length === 1);
  assert.equal((await ids('category=nope')).length, 0);
  await app.close();
});
test('preview all three kinds read-only: header, audit, sessions unchanged, no set-cookie', async () => {
  // Unique admin identity: previewBuckets is module-global, earlier tests saturate admin-1.
  const store = new InMemoryHostAdminStore({ users: [user('preview-admin', [{ id: 'g-pa', role: 'host_admin', workstream: null, documentType: null, active: true }]), user('user-1')], errorEvents: [] });
  store.addSession('user-1', 's1');
  const audit = new InMemoryAuditStore();
  const d = deps(store, audit); d.requireAccount = async () => ({ id: 'preview-admin', session: { csrfToken: 'csrf-pa' } });
  const app = createHostAdminApp(d);
  const pa = { 'x-test-account': 'preview-admin' };
  for (const kind of ['dashboard', 'tasks', 'conversations'] as const) {
    const r = await app.inject({ method: 'GET', url: `/api/host/preview/user-1/${kind}`, headers: pa });
    assert.equal(r.statusCode, 200, kind);
    assert.equal(r.headers['x-erwin-preview-user'], 'user-1', kind);
    assert.equal(r.headers['set-cookie'], undefined, kind);
  }
  assert.deepEqual(store.sessionIds('user-1'), ['s1']);
  assert.equal((await store.getUser('user-1'))?.sessionCount, 1);
  const actions = (await audit.list()).map((e) => e.action);
  for (const kind of ['dashboard', 'tasks', 'conversations']) assert.ok(actions.includes(`preview.${kind}`), kind);
  await app.close();
});

test('Phase 1: all four list endpoints return {items,nextCursor} shape', async () => {
  const app = createHostAdminApp(deps());
  for (const url of ['/api/host/users', '/api/host/users/user-1/permissions/history', '/api/host/errors', '/api/host/audit']) {
    const r = await app.inject({ method: 'GET', url, headers: admin });
    assert.equal(r.statusCode, 200, url);
    const body = r.json() as Record<string, unknown>;
    assert.ok(Array.isArray(body.items), url);
    assert.ok(!('users' in body) && !('entries' in body) && !('events' in body), url);
  }
  await app.close();
});
test('Phase 1: bad dates and malformed cursors return 400 envelope, never 500', async () => {
  const app = createHostAdminApp(deps());
  for (const url of ['/api/host/errors?from=not-a-date', '/api/host/errors?to=32/13/2026', '/api/host/audit?from=nope', '/api/host/users/user-1/permissions/history?to=also-bad', '/api/host/users?cursor=-1', '/api/host/users?cursor=bad%20cursor', '/api/host/errors?cursor=%21%21']) {
    const r = await app.inject({ method: 'GET', url, headers: admin });
    assert.equal(r.statusCode, 400, url);
    assert.equal((r.json() as { error: { category: string } }).error.category, 'validation');
    assert.ok((r.json() as { error: { correlationId: string } }).error.correlationId);
  }
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users?cursor=0', headers: admin })).statusCode, 200);
  await app.close();
});
test('keyset cursor ISO|id resumes via stub listFiltered; malformed keyset rejected', async () => {
  const cursor = '2026-01-02T00:00:00.000000Z|evt-1';
  const audit = new InMemoryAuditStore();
  (audit as unknown as { listFiltered: unknown }).listFiltered = async (f: { cursor?: string }) => {
    assert.equal(f.cursor, cursor);
    return { events: [{ id: 'evt-2' }], nextCursor: '2026-01-03T00:00:00.000000Z|evt-2' };
  };
  const app = createHostAdminApp(deps(seed(), audit));
  const r = await app.inject({ method: 'GET', url: `/api/host/audit?cursor=${encodeURIComponent(cursor)}`, headers: admin });
  assert.equal(r.statusCode, 200);
  assert.equal((r.json() as { nextCursor: string }).nextCursor, '2026-01-03T00:00:00.000000Z|evt-2');
  for (const bad of ['2026-01-02T00:00:00.000Z|', 'not-a-date|evt-1', '2026-01-02T00:00:00.000Z|bad id', '2026-01-02T00:00:00.000Z']) {
    assert.equal((await app.inject({ method: 'GET', url: `/api/host/audit?cursor=${encodeURIComponent(bad)}`, headers: admin })).statusCode, 400, bad);
  }
  await app.close();
});
test('strict ISO dates: Jan 1 2026 and 2026/01/01 rejected, date-only and offset accepted', async () => {
  const app = createHostAdminApp(deps());
  for (const bad of ['Jan 1 2026', '2026/01/01', '2026-13-01']) {
    assert.equal((await app.inject({ method: 'GET', url: `/api/host/errors?from=${encodeURIComponent(bad)}`, headers: admin })).statusCode, 400, bad);
  }
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/errors?from=2026-01-01&to=2026-01-02T03:04%2B02%3A00', headers: admin })).statusCode, 200);
  await app.close();
});
test('Phase 1: unknown host route returns 404 envelope', async () => {
  const app = createHostAdminApp(deps());
  const r = await app.inject({ method: 'GET', url: '/api/host/nope', headers: admin });
  assert.equal(r.statusCode, 404);
  assert.deepEqual(Object.keys(r.json()), ['error']);
  assert.equal((r.json() as { error: { category: string } }).error.category, 'not_found');
  await app.close();
});
test('Phase 1: revoke requires body reason; query reason is ignored', async () => {
  const app = createHostAdminApp(deps());
  const g = await app.inject({ method: 'POST', url: '/api/host/users/user-1/roles', headers: csrfHeaders, payload: { role: 'editor', reason: 'init' } });
  assert.equal(g.statusCode, 201);
  const grantId = g.json().grantId;
  const noBody = await app.inject({ method: 'DELETE', url: `/api/host/users/user-1/roles/${grantId}?reason=query-only`, headers: csrfHeaders });
  assert.equal(noBody.statusCode, 422);
  const ok = await app.inject({ method: 'DELETE', url: `/api/host/users/user-1/roles/${grantId}`, headers: csrfHeaders, payload: { reason: 'rotation' } });
  assert.equal(ok.statusCode, 200);
  await app.close();
});
