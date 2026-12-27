import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgAuditStore, redactValue, isRedactedKey } from '../../common/audit.js';
import { InMemoryHostAdminStore, PgHostAdminStore, scrubErrorMessage, type HostUser } from '../../repository-service/host-admin.js';

function user(id: string, overrides: Partial<HostUser> = {}): HostUser {
  return { id, googleEmail: `${id}@example.test`, active: true, createdAt: '2026-01-01T00:00:00.000Z', lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [], ...overrides };
}
function mockPool(handler: (sql: string, params?: unknown[]) => { rows: unknown[] }) {
  const calls: { sql: string; params?: unknown[] | undefined }[] = [];
  const client = { release() {}, query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params); } };
  return { calls, pool: { query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params); }, connect: async () => client } as never };
}
const auditRow = (id: string, created_at: string) => ({ id, actor_account_id: null, actor_kind: 'system', action: 'a', subject_type: 't', subject_id: 's', workstream: null, correlation_id: 'c', created_at, detail_hash: null });

test('InMemory revoke then re-grant reactivates same grant, history granted/revoked/granted', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1')] });
  const g = await store.grantRole({ accountId: 'u1', role: 'editor', workstream: 'W', reason: 'r', actorId: 'a' });
  await store.revokeRole('u1', g.grantId!, 'r', 'a');
  const g2 = await store.grantRole({ accountId: 'u1', role: 'editor', workstream: 'W', reason: 'r2', actorId: 'a' });
  assert.equal(g2.grantId, g.grantId);
  assert.deepEqual((await store.listRoleHistory('u1')).entries.map((e) => e.action), ['granted', 'revoked', 'granted']);
  assert.equal((await store.getUser('u1'))?.roles.filter((r) => r.active).length, 1);
  await assert.rejects(() => store.grantRole({ accountId: 'u1', role: 'editor', workstream: 'W', reason: 'r', actorId: 'a' }), /already active/);
});

test('Pg grantRole reactivates inactive grant instead of inserting', async () => {
  const { pool, calls } = mockPool((sql) => {
    if (sql.includes('SELECT 1 FROM accounts')) return { rows: [{ '?column?': 1 }] };
    if (sql.includes('SELECT id FROM role_grants')) return { rows: [{ id: 'existing-1' }] };
    if (sql.includes('INSERT INTO role_grant_history')) return { rows: [{ id: 'h1', account_id: 'u1', grant_id: 'existing-1', role: 'editor', workstream: 'W', document_type: null, action: 'granted', effective_at: '2026-01-01T00:00:00.000Z', changed_by_account_id: 'a', reason: 'r' }] };
    return { rows: [] };
  });
  const res = await new PgHostAdminStore(pool).grantRole({ accountId: 'u1', role: 'editor', workstream: 'W', reason: 'r', actorId: 'a' });
  assert.equal(res.grantId, 'existing-1');
  assert.ok(calls.some((c) => c.sql.includes('UPDATE role_grants SET active = true, granted_by')));
  assert.ok(!calls.some((c) => c.sql.includes('INSERT INTO role_grants (id')));
});

test('previewDashboard openTaskCount: InMemory seed, default 0, Pg open+pending', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1'), user('u2')], taskCounts: { u1: 3 } });
  assert.equal((await store.previewDashboard('u1')).openTaskCount, 3);
  assert.equal((await store.previewDashboard('u2')).openTaskCount, 0);
  const { pool, calls } = mockPool((sql) => sql.includes('FROM tasks') ? { rows: [{ n: 7 }] } : { rows: [] });
  assert.equal((await new PgHostAdminStore(pool).previewDashboard('u1')).openTaskCount, 7);
  assert.match(calls.find((c) => c.sql.includes('FROM tasks'))!.sql, /status IN \('open','pending'\)/);
});

test('scrubErrorMessage colon and quoted JSON forms', () => {
  const out = scrubErrorMessage('token: abc123 api_key: KEY999 "token": "jsonsecret" \'token\': \'sqsecret\' password: hunter2 ok');
  for (const leak of ['abc123', 'KEY999', 'jsonsecret', 'sqsecret', 'hunter2']) assert.ok(!out.includes(leak), leak);
  assert.ok(out.includes('[redacted]') && out.includes('ok'));
});

test('audit isRedactedKey: apikey and token-prefixed keys', () => {
  assert.equal(isRedactedKey('apiKey'), true);
  assert.equal(isRedactedKey('apikey'), true);
  assert.equal(isRedactedKey('tokenValue'), true);
  assert.equal(isRedactedKey('token'), true);
  assert.deepEqual(redactValue({ apiKey: 'x', tokenValue: 'y', safe: 'v' }), { apiKey: '[redacted]', tokenValue: '[redacted]', safe: 'v' });
});

test('PgAuditStore.list defaults to bound 200; listFiltered ORDER BY created_at, id, limit+1 and cursor', async () => {
  const rows = [auditRow('a1', '2026-01-01T00:00:00.000Z'), auditRow('a2', '2026-01-02T00:00:00.000Z'), auditRow('a3', '2026-01-03T00:00:00.000Z')];
  const { pool, calls } = mockPool(() => ({ rows }));
  const store = new PgAuditStore(pool);
  await store.list();
  assert.match(calls[0]!.sql, /ORDER BY created_at, id LIMIT \$1/); assert.deepEqual(calls[0]!.params, [200]);
  const page = await store.listFiltered({ limit: 2 });
  const firstPage = calls.find((c, i) => i > 0 && /ORDER BY created_at, id/.test(c.sql));
  assert.ok(firstPage); assert.deepEqual(firstPage!.params, [3]);
  assert.equal(page.events.length, 2);
  assert.equal(page.nextCursor, '2026-01-02T00:00:00.000Z|a2');
  const mark = calls.length;
  await store.listFiltered({ limit: 2, cursor: page.nextCursor! });
  const cursorCall = calls.slice(mark).find((c) => /ORDER BY created_at, id/.test(c.sql));
  assert.ok(cursorCall); assert.match(cursorCall!.sql, /\(created_at, id\) >/); assert.deepEqual(cursorCall!.params, ['2026-01-02T00:00:00.000Z', 'a2', 3]);
  const last = await store.listFiltered({ limit: 5 });
  assert.equal(last.nextCursor, undefined);
});

test('InMemory suspend/reinstate return active-only roles', async () => {
  const store = new InMemoryHostAdminStore({ users: [user('u1', { roles: [{ id: 'g1', role: 'editor', workstream: null, documentType: null, active: true }, { id: 'g2', role: 'old', workstream: null, documentType: null, active: false }] })] });
  assert.deepEqual((await store.suspendUser('u1', 'r', 'a')).roles.map((r) => r.id), ['g1']);
  assert.deepEqual((await store.reinstateUser('u1', 'r', 'a')).roles.map((r) => r.id), ['g1']);
});

test('Pg tie-stable ordering: listUsers, listErrorEvents, listRoleHistory', async () => {
  const { pool, calls } = mockPool(() => ({ rows: [] }));
  const store = new PgHostAdminStore(pool);
  await store.listUsers({}); assert.match(calls[0]!.sql, /ORDER BY a\.google_email, a\.id/);
  const mark = calls.length;
  await store.listErrorEvents({});
  const errCall = calls.slice(mark).find((c) => /ORDER BY occurred_at DESC, id DESC/.test(c.sql));
  assert.ok(errCall);
  const roleMark = calls.length;
  await store.listRoleHistory('u1');
  const roleCall = calls.slice(roleMark).find((c) => /ORDER BY effective_at, id/.test(c.sql));
  assert.ok(roleCall);
});
