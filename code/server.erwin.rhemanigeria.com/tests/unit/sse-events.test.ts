import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerConversationRoutes, processRequestJob } from '../../web/conversations.js';
import { registerEventRoutes } from '../../web/events.js';
import { InMemoryEventBus, PgEventBus, makeEvent, type ErwinEvent } from '../../common/events.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryJobStore } from '../../worker/jobs.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { FixtureGateway, fixtureEgressPolicy } from '../../agents/gateway.js';
import { ErwinAgent } from '../../agents/agent.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { buildFixtureGeneration } from '../fixtures/retrieval.js';
import { canRead } from '../../retrieval/search.js';
import { AppError } from '../../common/errors.js';

async function makeApp(heartbeatMs = 50) {
  const store = new InMemoryConversationStore(); const jobs = new InMemoryJobStore();
  const approvalStore = new InMemoryApprovalStore();
  const { generation } = await buildFixtureGeneration();
  const gateway = new FixtureGateway();
  const bus = new InMemoryEventBus();
  const deps: any = {
    store, jobs, policy: approvedFixturePolicy(), canRead, eventBus: bus,
    getGeneration: () => generation, agent: new ErwinAgent(gateway, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1'),
    gateway, syntheticOnly: true, egressPolicy: fixtureEgressPolicy(), gatewayEndpoint: 'fixture://local', gatewayModel: 'fixture-chat-1',
    loadBinding: async (id: string) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    requireAccount: async (req: any) => { const id = req.headers['x-account-id']; if (typeof id !== 'string' || !id) throw new Error('unauthenticated'); return { id }; },
  };
  const app = Fastify({ logger: false });
  registerConversationRoutes(app, deps);
  registerEventRoutes(app, { bus, store, approvalStore, heartbeatMs, requireAccount: deps.requireAccount });
  app.setErrorHandler((err, _r, reply) => {
    if (err instanceof AppError) return reply.code(err.statusCode).send({ category: err.category, message: err.message });
    return reply.code(500).send({ category: 'internal', message: 'Internal error' });
  });
  return { app, store, jobs, approvalStore, bus, deps, gateway };
}

async function start(app: any) { await app.listen({ port: 0, host: '127.0.0.1' }); return `http://127.0.0.1:${(app.server.address() as any).port}`; }

// Read SSE chunks until predicate matches or timeout; returns collected text.
async function collect(url: string, headers: Record<string, string>, want: (text: string) => boolean, timeoutMs = 3000): Promise<string> {
  const ctl = new AbortController();
  const res = await fetch(url, { headers, signal: ctl.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  assert.equal(res.headers.get('cache-control'), 'no-cache, no-transform');
  assert.equal(res.headers.get('x-accel-buffering'), 'no');
  const reader = res.body!.getReader(); let text = ''; const dec = new TextDecoder();
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      const { value, done } = (await Promise.race([reader.read(), new Promise((r) => setTimeout(() => r({ value: undefined, done: true } as any), 200))])) as { value?: Uint8Array; done: boolean };
      if (done && value === undefined) continue;
      if (done) break;
      text += dec.decode(value); if (want(text)) break;
    }
  } finally { ctl.abort(); await reader.cancel().catch(() => undefined); }
  return text;
}

test('PgEventBus without databaseUrl delivers via local fallback', async () => {
  const bus = new PgEventBus(undefined);
  const received: ErwinEvent[] = [];
  const unsub = bus.subscribe(() => true, (e) => { received.push(e); });
  assert.equal(bus.subscriberCount, 1);
  await bus.publish(makeEvent('task.updated', { accountId: 'alice', taskId: 't1' }));
  assert.equal(received.length, 1);
  assert.equal(received[0]!.type, 'task.updated');
  assert.equal(received[0]!.taskId, 't1');
  unsub();
  assert.equal(bus.subscriberCount, 0);
  await bus.publish(makeEvent('task.updated', { accountId: 'alice', taskId: 't2' }));
  assert.equal(received.length, 1, 'unsubscribed handler must not receive');
  await bus.close();
});

test('unauthenticated SSE endpoints return 401', async () => {
  const { app } = await makeApp();
  assert.equal((await app.inject({ method: 'GET', url: '/api/events' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/api/conversations/anything/events' })).statusCode, 401);
  await app.close();
});

test('connected then heartbeat, headers, and disconnect cleanup', async () => {
  const { app, bus } = await makeApp(50);
  const base = await start(app);
  const baseline = bus.subscriberCount;
  const text = await collect(`${base}/api/events`, { 'x-account-id': 'alice' }, (t) => t.includes('event: heartbeat'));
  assert.match(text, /event: connected/);
  assert.match(text, /"accountId":"alice"/);
  assert.match(text, /event: heartbeat/);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bus.subscriberCount, baseline, 'subscriber removed on disconnect');
  await app.close();
});

test('conversation events 404 identically for missing and non-owned', async () => {
  const { app } = await makeApp();
  const base = await start(app);
  const created = await fetch(`${base}/api/conversations`, { method: 'POST', headers: { 'x-account-id': 'alice', 'content-type': 'application/json' }, body: '{}' });
  const cid = (await created.json()).id;
  const missing = await fetch(`${base}/api/conversations/nope/events`, { headers: { 'x-account-id': 'alice' } });
  const foreign = await fetch(`${base}/api/conversations/${cid}/events`, { headers: { 'x-account-id': 'bob' } });
  assert.equal(missing.status, 404); assert.equal(foreign.status, 404);
  assert.deepEqual(await missing.json(), await foreign.json());
  await app.close();
});

test('owner isolation: B events never reach A, B receives its own', async () => {
  const { app, bus, approvalStore } = await makeApp(5000);
  const base = await start(app);
  await approvalStore.createTask({ id: 'task-b', kind: 'approval', assigneeId: 'bob', draftId: null, draftRevision: null, step: 'review', status: 'open', dueAt: null, escalated: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  const dec = new TextDecoder();
  const open = async (id: string) => {
    const ctl = new AbortController();
    const res = await fetch(`${base}/api/events`, { headers: { 'x-account-id': id }, signal: ctl.signal });
    const reader = res.body!.getReader();
    assert.match(dec.decode((await reader.read()).value), /event: connected/);
    return { ctl, reader };
  };
  const a = await open('alice'); const b = await open('bob');
  bus.publish(makeEvent('task.updated', { accountId: 'bob', taskId: 'task-b' }));
  const bRead = await Promise.race([b.reader.read(), new Promise((r) => setTimeout(() => r({ timeout: true } as any), 2000))]) as any;
  assert.ok(bRead.value, 'B should receive its task event');
  assert.match(dec.decode(bRead.value), /event: task.updated/);
  // A must receive nothing for this event (allow a short window).
  const aRead = await Promise.race([a.reader.read(), new Promise((r) => setTimeout(() => r({ timeout: true } as any), 400))]) as any;
  assert.ok(aRead.timeout, 'A must not receive B task event');
  a.ctl.abort(); b.ctl.abort();
  await a.reader.cancel().catch(() => undefined); await b.reader.cancel().catch(() => undefined);
  await app.close();
});

test('E2E queued -> thinking -> completed (delta metadata only), and failed on provider failure', async () => {
  const { app, deps, bus } = await makeApp();
  const seen: ErwinEvent[] = [];
  bus.subscribe(() => true, (e) => { seen.push(e); });
  const created = await app.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} });
  const cid = created.json().id;
  const r = await app.inject({ method: 'POST', url: `/api/conversations/${cid}/requests`, headers: { 'x-account-id': 'alice' }, payload: { text: 'campus target', idempotencyKey: 'sse-1' } });
  assert.equal(r.statusCode, 202);
  await processRequestJob(deps, { payload: { operationId: r.json().operationId, requestId: r.json().requestId, conversationId: cid, text: 'campus target' } });
  const types = seen.map((e) => e.type);
  assert.deepEqual(types.slice(0, 3), ['request.queued', 'request.thinking', 'response.delta']);
  assert.equal(types[types.length - 1], 'response.completed');
  const delta = seen.find((e) => e.type === 'response.delta')!;
  assert.deepEqual(Object.keys(delta.data ?? {}).sort(), ['chars', 'sequence']);
  assert.ok(!JSON.stringify(delta).includes('campus target'));
  await app.close();

  const failing = new FixtureGateway(); failing.chat = async () => { throw new Error('provider down'); };
  const m2 = await makeApp();
  m2.deps.agent = new ErwinAgent(failing, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1');
  const seen2: ErwinEvent[] = []; m2.bus.subscribe(() => true, (e) => { seen2.push(e); });
  const c2 = await m2.app.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} });
  const r2 = await m2.app.inject({ method: 'POST', url: `/api/conversations/${c2.json().id}/requests`, headers: { 'x-account-id': 'alice' }, payload: { text: 'campus target', idempotencyKey: 'sse-2' } });
  await assert.rejects(() => processRequestJob(m2.deps, { payload: { operationId: r2.json().operationId, requestId: r2.json().requestId, conversationId: c2.json().id, text: 'campus target' } }));
  assert.deepEqual(seen2.map((e) => e.type), ['request.queued', 'request.thinking', 'response.failed']);
  await m2.app.close();
});
