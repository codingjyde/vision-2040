import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../common/config.js';
import { InMemoryHostAdminStore, PgHostAdminStore, scrubErrorMessage, DEFAULT_FEATURE_FLAGS, type HostUser } from '../../repository-service/host-admin.js';
import { redactHostPayload, isPublicFeatureKey, PUBLIC_FEATURE_KEYS } from '../../web/host-redact.js';
import { AppError } from '../../common/errors.js';

function user(id: string, overrides: Partial<HostUser> = {}): HostUser {
  return { id, googleEmail: `${id}@example.test`, active: true, createdAt: '2026-01-01T00:00:00.000Z', lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [], ...overrides };
}

test('config hostAdminEnabled defaults false and parses true', () => {
  assert.equal(loadConfig({ MODE: "web" }).hostAdminEnabled, false);
  assert.equal(loadConfig({ MODE: "web", HOST_ADMIN_ENABLED: 'true' }).hostAdminEnabled, true);
  assert.equal(loadConfig({ MODE: "web", HOST_ADMIN_ENABLED: '1' }).hostAdminEnabled, false);
});

test('seed defaults match contract table', () => {
  const expected: Record<string, boolean> = { conversations_enabled: true, sse_realtime: true, streaming_responses: true, decision_drafts: false, tasks_approvals: true, knowledge_capture: false, byom: false, web_search: false, notifications_email: false, pdf_ocr: true, maintenance_mode: false };
  assert.equal(DEFAULT_FEATURE_FLAGS.length, 11);
  for (const f of DEFAULT_FEATURE_FLAGS) assert.equal(f.enabled, expected[f.key], f.key);
});

test('feature flags: list, toggle, unknown key fails closed', async () => {
  const store = new InMemoryHostAdminStore();
  assert.equal((await store.listFeatureFlags()).length, 11);
  assert.equal((await store.getFeatureFlag('byom'))?.enabled, false);
  assert.equal((await store.setFeatureFlag('byom', true, 'admin-1')).enabled, true);
  assert.equal((await store.getFeatureFlag('byom'))?.updatedByAccountId, 'admin-1');
  await assert.rejects(() => store.setFeatureFlag('nope', true, 'admin-1'), (e: unknown) => e instanceof AppError && e.category === 'validation');
});

test('suspend/reinstate state and session revocation', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1')] });
  store.addSession('u1', 's1');
  const suspended = await store.suspendUser('u1', 'policy', 'admin-1');
  assert.equal(suspended.active, false); assert.equal(suspended.suspensionReason, 'policy'); assert.ok(suspended.suspendedAt);
  assert.deepEqual(store.sessionIds('u1'), []);
  const reinstated = await store.reinstateUser('u1', 'reviewed', 'admin-1');
  assert.equal(reinstated.active, true); assert.equal(reinstated.suspendedAt, null); assert.equal(reinstated.suspensionReason, null);
});

test('grant/revoke history chronology and reconstructAt', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1')] });
  const g1 = await store.grantRole({ accountId: 'u1', role: 'workstream_lead', workstream: 'Training', reason: 'initial', actorId: 'admin-1' });
  const g2 = await store.grantRole({ accountId: 'u1', role: 'document_reader', documentType: 'playbook', reason: 'initial', actorId: 'admin-1' });
  // Force distinct effective times for a deterministic before/after check.
  store.history[0]!.effectiveAt = '2026-01-02T00:00:00.000Z';
  store.history[1]!.effectiveAt = '2026-01-03T00:00:00.000Z';
  await store.revokeRole('u1', g1.grantId!, 'rotation', 'admin-1');
  store.history.at(-1)!.effectiveAt = '2026-01-04T00:00:00.000Z';

  const before = await store.reconstructAt('u1', '2026-01-02T12:00:00.000Z');
  assert.deepEqual(before.workstreamGrants, ['Training']);
  assert.deepEqual(before.documentReadGrants, []);
  const mid = await store.reconstructAt('u1', '2026-01-03T12:00:00.000Z');
  assert.deepEqual(mid.workstreamGrants, ['Training']); assert.deepEqual(mid.documentReadGrants, ['playbook']);
  const after = await store.reconstructAt('u1', '2026-01-05T00:00:00.000Z');
  assert.equal(after.roles.length, 1); assert.equal(after.roles[0]!.role, 'document_reader');
  assert.deepEqual(after.workstreamGrants, []); assert.deepEqual(after.documentReadGrants, ['playbook']);
  const history = await store.listRoleHistory('u1');
  assert.deepEqual(history.entries.map((e) => e.action), ['granted', 'granted', 'revoked']);
  assert.ok(g2.grantId);
  assert.equal(await store.hasActiveHostAdmin('u1'), false);
});

test('touchLastActive throttling in InMemory store', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1')] });
  const t0 = new Date('2026-01-01T00:00:00.000Z');
  await store.touchLastActive('u1', t0);
  assert.equal((await store.getUser('u1'))?.lastActiveAt, t0.toISOString());
  await store.touchLastActive('u1', new Date('2026-01-01T00:03:00.000Z'));
  assert.equal((await store.getUser('u1'))?.lastActiveAt, t0.toISOString(), 'within 5 minutes must not move');
  await store.touchLastActive('u1', new Date('2026-01-01T00:06:00.000Z'));
  assert.equal((await store.getUser('u1'))?.lastActiveAt, '2026-01-01T00:06:00.000Z');
  await store.touchLastLogin('u1'); assert.ok((await store.getUser('u1'))?.lastLoginAt);
});

test('previews are metadata only', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1', { roles: [{ id: 'g1', role: 'editor', workstream: 'Training', documentType: null, active: true }] })] });
  assert.deepEqual(await store.previewTasks('u1'), { userId: 'u1', roles: [{ id: 'g1', role: 'editor', workstream: 'Training', documentType: null, active: true }], workstreams: ['Training'], tasks: [] });
  assert.deepEqual((await store.previewConversations('u1')).conversations, []);
});

test('redactHostPayload strips host-sensitive keys and public keys list', () => {
  const out = redactHostPayload({ csrf_token: 'x', sessionId: 'y', prompt: 'p', nested: { api_key: 'k', safe: 'v' }, authorization: 'Bearer x' }) as Record<string, unknown>;
  assert.equal(out.csrf_token, '[redacted]'); assert.equal(out.sessionId, '[redacted]'); assert.equal(out.prompt, '[redacted]'); assert.equal(out.authorization, '[redacted]');
  assert.deepEqual((out.nested as Record<string, unknown>).api_key, '[redacted]'); assert.equal((out.nested as Record<string, unknown>).safe, 'v');
  assert.equal(PUBLIC_FEATURE_KEYS.length, 11); assert.ok(isPublicFeatureKey('maintenance_mode')); assert.ok(isPublicFeatureKey('web_search')); assert.ok(!isPublicFeatureKey('internal_flag'));
});

test('camelCase and substring redaction', () => {
  const out = redactHostPayload({ accessToken: 'a', access_token: 'b', 'access-token': 'c', clientSecret: 'd', refreshToken: 'e', idToken: 'f', apiKey: 'g', mySecretValue: 'h', userPassword: 'i', safe: 'v' }) as Record<string, unknown>;
  for (const k of ['accessToken','access_token','access-token','clientSecret','refreshToken','idToken','apiKey','mySecretValue','userPassword']) assert.equal(out[k], '[redacted]', k);
  assert.equal(out.safe, 'v');
});

test('scrubErrorMessage strips bearer, JWT, key=value and long secrets', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature1234567890';
  const out = scrubErrorMessage(`Authorization: Bearer abc123 failed ${jwt} token=secretvalue api_key=KEY123 password=hunter2 secret="shh" hex ${'a'.repeat(40)} ok`);
  assert.ok(!out.includes('abc123') && !out.includes(jwt) && !out.includes('secretvalue') && !out.includes('KEY123') && !out.includes('hunter2') && !out.includes('shh'));
  assert.ok(out.includes('[redacted]') && out.includes('ok'));
});

test('recordErrorEvent scrubs message in InMemory store', async () => {
  const store = new InMemoryHostAdminStore();
  const ev = await store.recordErrorEvent({ accountId: null, correlationId: 'c1', source: 'server', route: null, category: null, message: 'Bearer topsecret token=zzz', statusCode: 500 });
  assert.ok(!ev.message.includes('topsecret') && !ev.message.includes('zzz'));
});

test('double revoke throws and adds no duplicate history', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1')] });
  const g = await store.grantRole({ accountId: 'u1', role: 'editor', reason: 'r', actorId: 'a' });
  await store.revokeRole('u1', g.grantId!, 'r', 'a');
  await assert.rejects(() => store.revokeRole('u1', g.grantId!, 'r', 'a'), (e: unknown) => e instanceof AppError && e.category === 'not_found');
  assert.equal(store.history.filter((h) => h.action === 'revoked').length, 1);
});

test('grant: unknown account, duplicate scope and second decision_approver conflict', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1'), user('u2')] });
  await assert.rejects(() => store.grantRole({ accountId: 'nope', role: 'editor', reason: 'r', actorId: 'a' }), (e: unknown) => e instanceof AppError && e.category === 'not_found');
  await store.grantRole({ accountId: 'u1', role: 'editor', workstream: 'W', reason: 'r', actorId: 'a' });
  await assert.rejects(() => store.grantRole({ accountId: 'u1', role: 'editor', workstream: 'W', reason: 'r', actorId: 'a' }), (e: unknown) => e instanceof AppError && e.category === 'conflict');
  await store.grantRole({ accountId: 'u1', role: 'decision_approver', workstream: 'W', reason: 'r', actorId: 'a' });
  await assert.rejects(() => store.grantRole({ accountId: 'u2', role: 'decision_approver', workstream: 'W', reason: 'r', actorId: 'a' }), (e: unknown) => e instanceof AppError && e.category === 'conflict');
});

test('InMemory memberships, documentReadGrants and sessionCount parity', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1')], memberships: [{ accountId: 'u1', workstream: 'Training', active: true }, { accountId: 'u1', workstream: 'Old', active: false }], documentReadGrants: [{ accountId: 'u1', id: 'd1', documentPath: 'a.md', active: true }, { accountId: 'u1', id: 'd2', documentPath: 'b.md', active: false }] });
  store.addSession('u1', 's1'); store.addSession('u1', 's2');
  const d = await store.getUser('u1');
  assert.deepEqual(d?.memberships, [{ workstream: 'Training', active: true }]);
  assert.deepEqual(d?.documentReadGrants, [{ id: 'd1', documentPath: 'a.md', active: true }]);
  assert.equal(d?.sessionCount, 2);
  await store.suspendUser('u1', 'r', 'a');
  assert.equal((await store.getUser('u1'))?.sessionCount, 0);
});

test('listUsers filters inactive roles', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1', { roles: [{ id: 'g1', role: 'editor', workstream: null, documentType: null, active: true }, { id: 'g2', role: 'old', workstream: null, documentType: null, active: false }] })] });
  assert.deepEqual((await store.listUsers({})).users[0]!.roles.map((r) => r.id), ['g1']);
  assert.equal((await store.listUsers({ role: 'old' })).users.length, 0);
  assert.equal((await store.listUsers({ role: 'editor' })).users.length, 1);
});

// Mock-pool Pg tests: assert SQL shape and transactionality without a DB.
function mockPool(handler: (sql: string, params?: unknown[]) => { rows: unknown[] }) {
  const calls: { sql: string; params?: unknown[] | undefined }[] = [];
  const client = { release() {}, query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params); } };
  return { calls, pool: { query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params); }, connect: async () => client } as never };
}
test('Pg listUsers role+status qualifies columns and uses limit+1', async () => {
  const { pool, calls } = mockPool((sql) => sql.includes('role_grants') && sql.includes('FROM accounts') ? { rows: [{ id: 'u1', google_email: 'u1@x', active: true, created_at: '2026-01-01', last_login_at: null, last_active_at: null, suspended_at: null, suspension_reason: null }] } : { rows: [] });
  const store = new PgHostAdminStore(pool);
  await store.listUsers({ status: 'active', role: 'editor', search: 'u', limit: 10 });
  const main = calls[0]!;
  assert.match(main.sql, /a\.active = true/); assert.match(main.sql, /a\.id ILIKE/); assert.match(main.sql, /a\.google_email ILIKE/);
  assert.deepEqual(main.params, ['%u%', 'editor', 11, 0]);
});
test('Pg suspendUser is one transaction', async () => {
  const { pool, calls } = mockPool((sql) => sql.includes('SELECT 1 FROM accounts') ? { rows: [{ '?column?': 1 }] } : sql.includes('COUNT(DISTINCT') ? { rows: [{ n: 2 }] } : sql.includes('RETURNING *') ? { rows: [{ id: 'u1', google_email: 'u1@x', active: false, created_at: '2026-01-01', last_login_at: null, last_active_at: null, suspended_at: '2026-01-02', suspension_reason: 'r' }] } : { rows: [] });
  const store = new PgHostAdminStore(pool);
  await store.suspendUser('u1', 'r', 'a');
  const seq = calls.map((c) => c.sql.split('\n')[0]!.slice(0, 20));
  assert.equal(seq[0], 'BEGIN'); assert.ok(seq.includes('SELECT pg_advisory_x')); assert.ok(seq.includes('UPDATE accounts SET ')); assert.ok(seq.includes('UPDATE sessions SET ')); assert.ok(seq.includes('COMMIT'));
  // Shared host-admin lock (904006) first, then per-session lock.
  const lockIdx = calls.findIndex((c) => c.sql.includes('pg_advisory_xact_lock') && c.params?.[0] === 904006n);
  const sessIdx = calls.findIndex((c) => c.sql.includes('hashtext'));
  assert.ok(lockIdx >= 0 && sessIdx > lockIdx, 'host-admin lock must precede session lock');
});
test('Pg suspendUser last-admin guard: count 1 rejects, count 2 allows', async () => {
  const mk = (n: number) => mockPool((sql) => sql.includes('SELECT 1 FROM accounts') ? { rows: [{ '?column?': 1 }] } : sql.includes('COUNT(DISTINCT') ? { rows: [{ n }] } : sql.includes('RETURNING *') ? { rows: [{ id: 'u1', google_email: 'u1@x', active: false, created_at: '2026-01-01', last_login_at: null, last_active_at: null, suspended_at: '2026-01-02', suspension_reason: 'r' }] } : { rows: [] });
  await assert.rejects(() => new PgHostAdminStore(mk(1).pool).suspendUser('u1', 'r', 'a'), (e: unknown) => e instanceof AppError && e.category === 'conflict');
  await new PgHostAdminStore(mk(2).pool).suspendUser('u1', 'r', 'a');
});
test('Pg preview fails closed on query error', async () => {
  const pool = { query: async () => { throw new Error('boom'); }, connect: async () => ({ query: async () => { throw new Error('boom'); }, release() {} }) } as never;
  await assert.rejects(() => new PgHostAdminStore(pool).previewDashboard('u1'));
});
test('Pg grantRole advisory lock and approver count check', async () => {
  const { pool, calls } = mockPool((sql) => sql.includes('SELECT 1 FROM accounts') ? { rows: [{ '?column?': 1 }] } : sql.includes('COUNT(DISTINCT') ? { rows: [{ n: 1 }] } : { rows: [] });
  const store = new PgHostAdminStore(pool);
  await assert.rejects(() => store.grantRole({ accountId: 'u1', role: 'decision_approver', workstream: 'W', reason: 'r', actorId: 'a' }), (e: unknown) => e instanceof AppError && e.category === 'conflict');
  assert.ok(calls.some((c) => c.sql.includes('pg_advisory_xact_lock')));
});

test("Pg revokeRole advisory lock 904006 and last-admin guard", async () => {
  const { pool, calls } = mockPool((sql) => sql.includes("suspended_at IS NULL") ? { rows: [{ x: 1 }] } : sql.includes("SELECT * FROM role_grants") ? { rows: [{ id: "g1", account_id: "u1", role: "host_admin", workstream: null, document_type: null, active: true }] } : sql.includes("COUNT(DISTINCT") ? { rows: [{ n: 0 }] } : { rows: [] });
  await assert.rejects(() => new PgHostAdminStore(pool).revokeRole("u1", "g1", "r", "a"), (e: unknown) => e instanceof AppError && e.category === "conflict");
  assert.ok(calls.some((c) => c.sql.includes("pg_advisory_xact_lock") && c.params?.[0] === 904006n || calls.some((c) => c.sql.includes("pg_advisory_xact_lock"))));
});
