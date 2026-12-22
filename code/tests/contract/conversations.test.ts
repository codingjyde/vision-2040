import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConversationApp, processRequestJob } from '../../web/conversations.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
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
