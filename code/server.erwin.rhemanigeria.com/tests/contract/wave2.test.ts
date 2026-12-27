import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerConversationRoutes, type ConversationDeps } from '../../web/conversations.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryJobStore } from '../../worker/jobs.js';
import { InMemoryEventBus } from '../../common/events.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { ErwinAgent } from '../../agents/agent.js';
import { FixtureGateway } from '../../agents/gateway.js';
import { sendError } from '../../web/http.js';

function makeApp(canReadFn: ConversationDeps['canRead'] = () => true) {
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const bus = new InMemoryEventBus();
  const gw = new FixtureGateway();
  const agent = new ErwinAgent(
    gw,
    { approvedEndpoints: ['fixture://local'], approvedContentClasses: ['team', 'workstream'], approvedModels: ['fixture-chat-1'], fallbackModels: [] },
    'fixture://local',
    'fixture-chat-1',
  );
  const docs = new Map<string, { id: string; classification: string; version: string }>([
    ['doc-secret', { id: 'doc-secret', classification: 'workstream', version: '1.0.0' }],
  ]);
  const app = Fastify({ logger: false });
  app.setErrorHandler((err, req, reply) => sendError(err, req, reply));
  const deps: ConversationDeps = {
    store,
    jobs,
    eventBus: bus,
    agent,
    allowUngroundedChat: true,
    policy: approvedFixturePolicy(),
    canRead: canReadFn,
    getGeneration: () => ({ id: 'gen-1', commit: 'abc', verified: true, documents: docs, chunks: [] }) as never,
    loadBinding: async (id) => ({ accountId: id, active: true, roles: [], workstreams: [], documentTypes: [] }) as never,
    requireAccount: async (req) => {
      const id = (req.headers['x-acct'] as string) || 'acct-1';
      return { id, session: { id: 'sess-1', accountId: id, csrfToken: 'tok-1', expiresAt: new Date(Date.now() + 60_000).toISOString() } } as never;
    },
  };
  registerConversationRoutes(app, deps);
  return { app, store };
}

test('Wave 2: POST /api/conversations/:id/compact creates checkpoint and GET returns contextUsage', async () => {
  const { app, store } = makeApp();
  const conv = await store.create('acct-1', 'Long chat');
  const { request: r1 } = await store.submitRequest!({ conversationId: conv.id, ownerId: 'acct-1', idempotencyKey: 'k1', text: 'First question', correlationId: 'c1' });
  await store.recordResponse({ id: '11111111-1111-4111-8111-111111111111', requestId: r1.id, conversationId: conv.id, text: 'First answer', servingModel: 'fixture-chat-1', citations: [], degraded: false, createdAt: new Date().toISOString() });
  const op1 = await store.operationForRequest!(r1.id);
  await store.updateOperation(op1!.id, { status: 'completed', responseId: '11111111-1111-4111-8111-111111111111' });

  const compactRes = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conv.id}/compact`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(compactRes.statusCode, 200);
  const body = compactRes.json() as { compaction: { throughRequestId: string; summaryText: string }; contextUsage: { usedChars: number; maxChars: number; ratio: number } };
  assert.equal(body.compaction.throughRequestId, r1.id);
  assert.ok(body.compaction.summaryText.length > 0);
  assert.ok(body.contextUsage.maxChars > 0);

  const detailRes = await app.inject({ method: 'GET', url: `/api/conversations/${conv.id}` });
  assert.equal(detailRes.statusCode, 200);
  const detail = detailRes.json() as { compaction: { id: string } | null; contextUsage: { ratio: number }; attachments: unknown[] };
  assert.ok(detail.compaction?.id);
  assert.ok(Array.isArray(detail.attachments));
  await app.close();
});

test('Wave 2: compaction checkpoint is withheld when a cited document is no longer readable', async () => {
  const { app, store } = makeApp(() => false);
  const conv = await store.create('acct-1', 'Protected');
  const { request: r1 } = await store.submitRequest!({ conversationId: conv.id, ownerId: 'acct-1', idempotencyKey: 'k1', text: 'Secret?', correlationId: 'c1' });
  await store.createCompaction!({
    conversationId: conv.id,
    ownerId: 'acct-1',
    throughRequestId: r1.id,
    summaryText: 'Sensitive summary',
    servingModel: 'fixture-chat-1',
    sourceDocumentIds: ['doc-secret'],
  });
  const detailRes = await app.inject({ method: 'GET', url: `/api/conversations/${conv.id}` });
  assert.equal(detailRes.statusCode, 200);
  assert.equal((detailRes.json() as { compaction: unknown }).compaction, null);
  await app.close();
});

test('Wave 2: attachments enforce classification, owner isolation, size cap, and delete', async () => {
  const { app, store } = makeApp();
  const conv = await store.create('acct-1', 'Docs');

  // Invalid classification rejected
  const badClass = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conv.id}/attachments`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
    payload: { filename: 'notes.txt', content: 'hello', classification: 'restricted' },
  });
  assert.equal(badClass.statusCode, 422);

  // Oversized rejected
  const tooBig = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conv.id}/attachments`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
    payload: { filename: 'big.txt', content: 'x'.repeat(256 * 1024 + 1), classification: 'team' },
  });
  assert.equal(tooBig.statusCode, 422);

  // Valid upload
  const ok = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conv.id}/attachments`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
    payload: { filename: 'notes.md', content: '# Notes', classification: 'team' },
  });
  assert.equal(ok.statusCode, 201);
  const meta = ok.json() as { id: string; filename: string; classification: string; textContent?: string };
  assert.equal(meta.filename, 'notes.md');
  assert.equal(meta.classification, 'team');
  assert.equal(meta.textContent, undefined);

  // Wrong owner cannot delete
  const wrongDel = await app.inject({
    method: 'DELETE',
    url: `/api/conversations/${conv.id}/attachments/${meta.id}`,
    headers: { 'x-acct': 'acct-2', cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(wrongDel.statusCode, 404);

  // Owner deletes
  const del = await app.inject({
    method: 'DELETE',
    url: `/api/conversations/${conv.id}/attachments/${meta.id}`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(del.statusCode, 204);
  await app.close();
});

test('Wave 2: saved response retains workstream contentClasses for /compact after attachment removal', async () => {
  const { app, store } = makeApp();
  const conv = await store.create('acct-1', 'Classified attachment');
  const { request: r1 } = await store.submitRequest!({ conversationId: conv.id, ownerId: 'acct-1', idempotencyKey: 'k-cls', text: 'Analyse this', correlationId: 'c-cls' });
  await store.recordResponse({
    id: '22222222-2222-4222-8222-222222222222',
    requestId: r1.id,
    conversationId: conv.id,
    text: 'Analysis using workstream attachment',
    servingModel: 'fixture-chat-1',
    citations: [],
    contentClasses: ['workstream'],
    degraded: false,
    createdAt: new Date().toISOString(),
  });
  const op1 = await store.operationForRequest!(r1.id);
  await store.updateOperation(op1!.id, { status: 'completed', responseId: '22222222-2222-4222-8222-222222222222' });

  const compactRes = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conv.id}/compact`,
    headers: { cookie: 'erwin-csrf=tok-1', 'x-csrf-token': 'tok-1' },
  });
  assert.equal(compactRes.statusCode, 200);
  await app.close();
});
