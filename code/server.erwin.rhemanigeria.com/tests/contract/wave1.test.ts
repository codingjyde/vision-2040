import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerConversationRoutes, processRequestJob, type ConversationDeps } from '../../web/conversations.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryJobStore, enqueueJob, claimJob } from '../../worker/jobs.js';
import { InMemoryEventBus } from '../../common/events.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { canRead } from '../../retrieval/search.js';
import { ErwinAgent } from '../../agents/agent.js';
import { FixtureGateway } from '../../agents/gateway.js';
import { sendError } from '../../web/http.js';

function makeApp(store: InMemoryConversationStore, jobs: InMemoryJobStore, bus: InMemoryEventBus, accountId = 'acct-1', csrf = 'tok-1') {
  const app = Fastify({ logger: false });
  app.setErrorHandler((err, req, reply) => sendError(err, req, reply));
  const deps: ConversationDeps = {
    store,
    jobs,
    eventBus: bus,
    policy: approvedFixturePolicy(),
    canRead,
    getGeneration: () => ({ id: 'gen-1', commit: 'abc', verified: true, documents: new Map(), chunks: [] }) as never,
    loadBinding: async (id) => ({ accountId: id, active: true, roles: [], workstreams: [], documentTypes: [] }) as never,
    requireAccount: async (req) => {
      const id = (req.headers['x-acct'] as string) || accountId;
      return { id, session: { id: 'sess-1', accountId: id, csrfToken: csrf, expiresAt: new Date(Date.now() + 60_000).toISOString() } } as never;
    },
  };
  registerConversationRoutes(app, deps);
  return { app, deps };
}

test('Wave 1: cancel active operation returns 200, emits response.failed(cancelled), and rejects terminal 409', async () => {
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const bus = new InMemoryEventBus();
  const events: { type: string; data?: Record<string, unknown> }[] = [];
  bus.subscribe(() => true, (e) => { events.push({ type: e.type, ...(e.data ? { data: e.data } : {}) }); });
  const { app } = makeApp(store, jobs, bus);

  const conv = await store.create('acct-1', 'Hello');
  const { operation } = await store.submitRequest!({ conversationId: conv.id, ownerId: 'acct-1', idempotencyKey: 'k1', text: 'Hi', correlationId: 'c1' });

  // Wrong owner gets 404
  const wrongOwner = await app.inject({
    method: 'POST',
    url: `/api/operations/${operation.id}/cancel`,
    headers: { 'x-acct': 'acct-2', cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(wrongOwner.statusCode, 404);

  // Valid owner cancels
  const ok = await app.inject({
    method: 'POST',
    url: `/api/operations/${operation.id}/cancel`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(ok.statusCode, 200);
  const body = ok.json() as { id: string; status: string; errorCategory: string };
  assert.equal(body.id, operation.id);
  assert.equal(body.status, 'failed');
  assert.equal(body.errorCategory, 'cancelled');
  assert.ok(events.some((e) => e.type === 'response.failed' && e.data?.errorCategory === 'cancelled'));

  // Cancelling again conflicts (409)
  const again = await app.inject({
    method: 'POST',
    url: `/api/operations/${operation.id}/cancel`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(again.statusCode, 409);
  await app.close();
});

test('Wave 1: PATCH /api/conversations/:id trims title and rejects > 120 chars', async () => {
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const bus = new InMemoryEventBus();
  const { app } = makeApp(store, jobs, bus);
  const conv = await store.create('acct-1', 'Old');

  const ok = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${conv.id}`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
    payload: { title: '  New concise title  ' },
  });
  assert.equal(ok.statusCode, 200);
  assert.equal((ok.json() as { title: string }).title, 'New concise title');

  const tooLong = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${conv.id}`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
    payload: { title: 'a'.repeat(121) },
  });
  assert.equal(tooLong.statusCode, 422);
  await app.close();
});

test('Wave 1: auto-title failure never breaks completion of the main answer', async () => {
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const bus = new InMemoryEventBus();
  let calls = 0;
  const gw = new FixtureGateway();
  const origChat = gw.chat.bind(gw);
  gw.chat = async (req) => {
    calls += 1;
    if (calls >= 2) throw new Error('auto-title failed');
    return origChat(req);
  };
  const agent = new ErwinAgent(gw, { approvedEndpoints: ['fixture://local'], approvedContentClasses: ['team'], approvedModels: ['fixture-chat-1'], fallbackModels: [] }, 'fixture://local', 'fixture-chat-1');
  const { deps } = makeApp(store, jobs, bus);
  deps.agent = agent;
  deps.allowUngroundedChat = true;

  const conv = await store.create('acct-1', 'First question');
  const { request, operation } = await store.submitRequest!({ conversationId: conv.id, ownerId: 'acct-1', idempotencyKey: 'k-title', text: 'First question', correlationId: 'c-title' });
  await enqueueJob(jobs, 'answer-request', operation.operationKey!, { operationId: operation.id, conversationId: conv.id, requestId: request.id }, 'submitted');
  const job = (await claimJob(jobs, 'w1'))!;
  await processRequestJob(deps, job);
  const done = await store.getOperation(operation.id, 'acct-1');
  assert.equal(done.status, 'completed');
  assert.ok(done.responseId);

  // Conditional auto-title never overwrites a concurrent manual rename
  await store.updateConversation(conv.id, 'acct-1', { title: 'Manual Rename' });
  const updated = await store.updateConversationTitleIfMatches(conv.id, 'acct-1', 'First question', 'Auto Generated');
  assert.equal(updated, false);
  assert.equal((await store.getOwned(conv.id, 'acct-1')).title, 'Manual Rename');
});
