import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConversationApp, processRequestJob } from '../../web/conversations.js';
import { InMemoryConversationStore, PgConversationStore } from '../../repository-service/conversations.js';
import { FeatureFlagService } from '../../repository-service/feature-flags.js';
import { unauthenticated } from '../../common/errors.js';
import { InMemoryJobStore } from '../../worker/jobs.js';
import { FixtureGateway, fixtureEgressPolicy } from '../../agents/gateway.js';
import { ErwinAgent } from '../../agents/agent.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { buildFixtureGeneration } from '../fixtures/retrieval.js';
import { canRead } from '../../retrieval/search.js';

async function makeApp(overrides: Record<string, unknown> = {}) {
  const store = new InMemoryConversationStore(); const jobs = new InMemoryJobStore();
  const { generation } = await buildFixtureGeneration();
  const gateway = new FixtureGateway();
  const deps = {
    store, jobs, policy: approvedFixturePolicy(), canRead,
    getGeneration: () => generation, agent: new ErwinAgent(gateway, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1'),
    gateway, syntheticOnly: true, egressPolicy: fixtureEgressPolicy(), gatewayEndpoint: 'fixture://local', gatewayModel: 'fixture-chat-1',
    loadBinding: async (id: string) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    requireAccount: async (req: { headers: Record<string, unknown> }) => { const id = req.headers['x-account-id']; if (typeof id !== 'string' || !id) throw new Error('unauthenticated'); return { id }; },
    ...overrides,
  };
  return { app: await createConversationApp(deps as never), store, jobs, deps, gateway };
}

test('conversation create, request 202, replay idempotency, export, delete 204', async () => {
  const { app, store } = await makeApp();
  const created = await app.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} });
  assert.equal(created.statusCode, 201); const cid = created.json().id;
  const r1 = await app.inject({ method: 'POST', url: `/api/conversations/${cid}/requests`, headers: { 'x-account-id': 'alice' }, payload: { text: 'campus target', idempotencyKey: 'k1' } });
  assert.equal(r1.statusCode, 202); assert.ok(r1.json().operationId);
  const r2 = await app.inject({ method: 'POST', url: `/api/conversations/${cid}/requests`, headers: { 'x-account-id': 'alice' }, payload: { text: 'campus target', idempotencyKey: 'k1' } });
  assert.equal(r2.statusCode, 202); assert.equal(r2.json().operationId, r1.json().operationId);
  // Another owner cannot read or export.
  assert.equal((await app.inject({ method: 'GET', url: `/api/conversations/${cid}/export`, headers: { 'x-account-id': 'bob' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `/api/operations/${r1.json().operationId}`, headers: { 'x-account-id': 'bob' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `/api/conversations/${cid}/export`, headers: { 'x-account-id': 'alice' } })).statusCode, 200);
  const del = await app.inject({ method: 'DELETE', url: `/api/conversations/${cid}`, headers: { 'x-account-id': 'alice' } });
  assert.equal(del.statusCode, 204); assert.equal(store.conversations.size, 0);
  await app.close();
});

test('worker handler persists answer on success, nothing on provider failure', async () => {
  const { app, deps } = await makeApp();
  const created = await app.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} });
  const req = await app.inject({ method: 'POST', url: `/api/conversations/${created.json().id}/requests`, headers: { 'x-account-id': 'alice' }, payload: { text: 'campus target', idempotencyKey: 'k2' } });
  const opId = req.json().operationId;
  await processRequestJob(deps, { payload: { operationId: opId, requestId: req.json().requestId, conversationId: created.json().id, text: 'campus target' } });
  const done = await app.inject({ method: 'GET', url: `/api/operations/${opId}`, headers: { 'x-account-id': 'alice' } });
  assert.equal(done.json().status, 'completed'); assert.ok(done.json().response);
  await app.close();

  const failing = new FixtureGateway();
  failing.chat = async () => { throw new Error('provider down'); };
  const { app: app2, deps: deps2 } = await makeApp({ agent: new ErwinAgent(failing, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1') });
  const c2 = await app2.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} });
  const r = await app2.inject({ method: 'POST', url: `/api/conversations/${c2.json().id}/requests`, headers: { 'x-account-id': 'alice' }, payload: { text: 'campus target', idempotencyKey: 'k3' } });
  await assert.rejects(() => processRequestJob(deps2, { payload: { operationId: r.json().operationId, requestId: r.json().requestId, conversationId: c2.json().id, text: 'campus target' } }));
  const failed = await app2.inject({ method: 'GET', url: `/api/operations/${r.json().operationId}`, headers: { 'x-account-id': 'alice' } });
  assert.equal(failed.json().status, 'failed'); assert.equal(failed.json().response, undefined);
  await app2.close();
});

test('source route: denied and missing are indistinguishable 404', async () => {
  const { app } = await makeApp();
  assert.equal((await app.inject({ method: 'GET', url: '/api/sources/qa-counts?version=1.0.0', headers: { 'x-account-id': 'alice' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/api/sources/does-not-exist', headers: { 'x-account-id': 'alice' } })).statusCode, 404);
  const ok = await app.inject({ method: 'GET', url: '/api/sources/goals?version=1.1.0', headers: { 'x-account-id': 'alice' } });
  assert.equal(ok.statusCode, 200); assert.equal(ok.json().version, '1.1.0');
  await app.close();
});

test('conversation groups CRUD, validation, duplicates, isolation, and ungrouping on delete', async () => {
  const { app } = await makeApp();
  const alice = { 'x-account-id': 'alice' };
  const bob = { 'x-account-id': 'bob' };

  const initial = await app.inject({ method: 'GET', url: '/api/conversation-groups', headers: alice });
  assert.equal(initial.statusCode, 200);
  assert.deepEqual(initial.json().groups, []);

  // Validation (422)
  for (const badName of ['', '   ', 'a'.repeat(81), 123, null]) {
    const res = await app.inject({ method: 'POST', url: '/api/conversation-groups', headers: alice, payload: { name: badName } });
    assert.equal(res.statusCode, 422, `expected 422 for ${String(badName)}`);
  }

  // Create (201) + trim
  const g1Res = await app.inject({ method: 'POST', url: '/api/conversation-groups', headers: alice, payload: { name: '  Governance  ' } });
  assert.equal(g1Res.statusCode, 201);
  const g1 = g1Res.json();
  assert.equal(g1.ownerId, 'alice');
  assert.equal(g1.name, 'Governance');
  assert.ok(g1.id && g1.createdAt && g1.updatedAt);

  // Case-insensitive duplicate (409)
  const dup = await app.inject({ method: 'POST', url: '/api/conversation-groups', headers: alice, payload: { name: 'governance' } });
  assert.equal(dup.statusCode, 409);

  // Second group for rename duplicate test
  const g2Res = await app.inject({ method: 'POST', url: '/api/conversation-groups', headers: alice, payload: { name: 'Campuses' } });
  assert.equal(g2Res.statusCode, 201);
  const g2 = g2Res.json();

  // Rename validation (422), duplicate (409), success (200)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversation-groups/${g2.id}`, headers: alice, payload: { name: '   ' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversation-groups/${g2.id}`, headers: alice, payload: { name: 'a'.repeat(81) } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversation-groups/${g2.id}`, headers: alice, payload: { name: 42 } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversation-groups/${g2.id}`, headers: alice, payload: { name: 'GOVERNANCE' } })).statusCode, 409);
  const renamed = await app.inject({ method: 'PATCH', url: `/api/conversation-groups/${g2.id}`, headers: alice, payload: { name: 'Campus Launch' } });
  assert.equal(renamed.statusCode, 200);
  assert.equal(renamed.json().name, 'Campus Launch');

  // Ordering by lower(name), id
  const listed = await app.inject({ method: 'GET', url: '/api/conversation-groups', headers: alice });
  assert.deepEqual(listed.json().groups.map((g: { name: string }) => g.name), ['Campus Launch', 'Governance']);

  // Create conversation includes groupId: null
  const cRes = await app.inject({ method: 'POST', url: '/api/conversations', headers: alice, payload: { title: 'Charter review' } });
  assert.equal(cRes.statusCode, 201);
  assert.equal(cRes.json().groupId, null);
  const cid = cRes.json().id;

  // Cross-owner isolation (404)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversation-groups/${g1.id}`, headers: bob, payload: { name: 'Hijack' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/conversation-groups/${g1.id}`, headers: bob })).statusCode, 404);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: bob, payload: { groupId: null } })).statusCode, 404);
  const bobConv = (await app.inject({ method: 'POST', url: '/api/conversations', headers: bob, payload: { title: 'Bob chat' } })).json();
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversations/${bobConv.id}`, headers: bob, payload: { groupId: g1.id } })).statusCode, 404);

  // Move conversation into g1 (200) and verify list/get/export
  const moved = await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { groupId: g1.id } });
  assert.equal(moved.statusCode, 200);
  assert.equal(moved.json().groupId, g1.id);
  const getOne = await app.inject({ method: 'GET', url: `/api/conversations/${cid}`, headers: alice });
  assert.equal(getOne.json().conversation.groupId, g1.id);
  const exp = await app.inject({ method: 'GET', url: `/api/conversations/${cid}/export`, headers: alice });
  assert.equal(exp.json().conversation.groupId, g1.id);

  // Invalid groupId (422), malformed UUIDs (422), and non-string title (422)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { groupId: '' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { groupId: 'not-a-uuid' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { groupId: 123 } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { title: 123 } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/conversation-groups/not-a-uuid', headers: alice, payload: { name: 'Bad' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/conversation-groups/not-a-uuid', headers: alice })).statusCode, 422);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/conversations/not-a-uuid', headers: alice, payload: { groupId: null } })).statusCode, 422);

  // Move conversation back to ungrouped via groupId: null
  const ungrouped = await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { groupId: null } });
  assert.equal(ungrouped.statusCode, 200);
  assert.equal(ungrouped.json().groupId, null);

  // Re-assign to g1 so delete-ungrouping check verifies FK/in-memory nulling
  const reassigned = await app.inject({ method: 'PATCH', url: `/api/conversations/${cid}`, headers: alice, payload: { groupId: g1.id } });
  assert.equal(reassigned.statusCode, 200);
  assert.equal(reassigned.json().groupId, g1.id);

  // Delete g1 leaves conversation ungrouped (groupId: null)
  const del = await app.inject({ method: 'DELETE', url: `/api/conversation-groups/${g1.id}`, headers: alice });
  assert.equal(del.statusCode, 204);
  const afterDel = await app.inject({ method: 'GET', url: `/api/conversations/${cid}`, headers: alice });
  assert.equal(afterDel.json().conversation.groupId, null);

  await app.close();
});

test('conversation group mutation routes enforce auth before maintenance, plus CSRF and maintenance mode', async () => {
  let maintenance = false;
  const featureFlags = new FeatureFlagService({
    getFeatureFlag: async (key: string) => (key === 'maintenance_mode' ? { key, description: '', enabled: maintenance, updatedAt: '', updatedByAccountId: null } : null),
    listFeatureFlags: async () => [],
  }, 0);
  const { app } = await makeApp({
    featureFlags,
    requireAccount: async (req: { headers: Record<string, unknown> }) => {
      if (req.headers['x-unauth'] === '1') throw unauthenticated();
      return { id: 'alice', session: { csrfToken: 'csrf-ok' } };
    },
  });

  const mutations = [
    { method: 'POST' as const, url: '/api/conversation-groups', payload: { name: 'Alpha' } },
    { method: 'PATCH' as const, url: '/api/conversation-groups/00000000-0000-0000-0000-000000000001', payload: { name: 'Beta' } },
    { method: 'DELETE' as const, url: '/api/conversation-groups/00000000-0000-0000-0000-000000000001' },
    { method: 'PATCH' as const, url: '/api/conversations/00000000-0000-0000-0000-000000000002', payload: { groupId: null } },
  ];

  // Missing CSRF -> 403
  for (const m of mutations) {
    const res = await app.inject({ method: m.method, url: m.url, ...(m.payload ? { payload: m.payload } : {}) });
    assert.equal(res.statusCode, 403, `expected CSRF 403 for ${m.method} ${m.url}`);
  }

  // Maintenance mode -> 401 for unauthenticated requests (auth checked before maintenance)
  maintenance = true;
  featureFlags.invalidate();
  for (const m of mutations) {
    const res = await app.inject({ method: m.method, url: m.url, headers: { 'x-unauth': '1' }, ...(m.payload ? { payload: m.payload } : {}) });
    assert.equal(res.statusCode, 401, `expected auth 401 before maintenance for ${m.method} ${m.url}`);
  }

  // Maintenance mode -> 503 for authenticated requests with valid CSRF
  const csrfHeaders = { cookie: 'erwin-csrf=csrf-ok', 'x-csrf-token': 'csrf-ok' };
  for (const m of mutations) {
    const res = await app.inject({ method: m.method, url: m.url, headers: csrfHeaders, ...(m.payload ? { payload: m.payload } : {}) });
    assert.equal(res.statusCode, 503, `expected maintenance 503 for ${m.method} ${m.url}`);
  }

  await app.close();
});

test('PgConversationStore maps 23505 to 409, 23503 to 404, orders groups, and always includes groupId', async () => {
  const queries: string[] = [];
  const mockPool = {
    async query(sql: string, _params?: unknown[]) {
      queries.push(sql);
      if (sql.startsWith('SELECT * FROM conversation_groups WHERE owner_id=')) {
        return { rows: [{ id: 'g1', owner_id: 'alice', name: 'Alpha', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] };
      }
      if (sql.startsWith('INSERT INTO conversation_groups')) {
        const err = new Error('dup') as Error & { code?: string };
        err.code = '23505';
        throw err;
      }
      if (sql.startsWith('UPDATE conversation_groups')) {
        const err = new Error('dup') as Error & { code?: string };
        err.code = '23505';
        throw err;
      }
      if (sql.startsWith('SELECT * FROM conversations WHERE id=')) {
        return { rows: [{ id: 'c1', owner_id: 'alice', title: 'Hi', group_id: null, created_at: '2026-01-01T00:00:00Z' }] };
      }
      if (sql.startsWith('SELECT id FROM conversation_groups WHERE id=')) {
        return { rows: [{ id: '00000000-0000-0000-0000-000000000099' }] };
      }
      if (sql.startsWith('UPDATE conversations SET')) {
        const err = new Error('fk violation') as Error & { code?: string };
        err.code = '23503';
        throw err;
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const store = new PgConversationStore(mockPool as never);

  const groups = await store.listGroups('alice');
  assert.equal(groups.length, 1);
  assert.match(queries[0]!, /ORDER BY lower\(name\), id/i);

  const conv = await store.getOwned('c1', 'alice');
  assert.equal(conv.groupId, null);

  await assert.rejects(() => store.createGroup('alice', 'Alpha'), (e: { statusCode?: number }) => e.statusCode === 409);
  await assert.rejects(() => store.renameGroup('g1', 'alice', 'Beta'), (e: { statusCode?: number }) => e.statusCode === 409);
  await assert.rejects(() => store.updateConversation('c1', 'alice', { groupId: '00000000-0000-0000-0000-000000000099' }), (e: { statusCode?: number }) => e.statusCode === 404);
});
