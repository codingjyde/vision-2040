// PG-gated: PgConversationStore end-to-end through dispatchJob.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../../common/database.js';
import { PgConversationStore, enqueueRequest } from '../../repository-service/conversations.js';
import { PgJobStore, claimJob, failJob, type Job } from '../../worker/jobs.js';
import { dispatchJob } from '../../worker/dispatch.js';
import { FixtureGateway, fixtureEgressPolicy } from '../../agents/gateway.js';
import { ErwinAgent } from '../../agents/agent.js';
import { canRead } from '../../retrieval/search.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { buildFixtureGeneration } from '../fixtures/retrieval.js';

const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL not set; integration tests skipped' : false;

test('PgConversationStore: enqueue, dispatch persists answer, owner checks, fallback, duplicate idempotency', { skip }, async () => {
  const pool = createPool(url!);
  assert.ok(pool);
  const owner = `pg-conv-${randomUUID()}`;
  const other = `pg-other-${randomUUID()}`;
  const suffix = randomUUID().slice(0, 8);
  await pool!.query("INSERT INTO accounts (id, issuer, subject, google_email, active) VALUES ($1,'fixture',$3,$4,true),($2,'fixture',$5,$6,true) ON CONFLICT (id) DO NOTHING", [owner, other, `pg-conv-${suffix}`, `a-${suffix}@example.invalid`, `pg-other-${suffix}`, `b-${suffix}@example.invalid`]);
  const store = new PgConversationStore(pool!);
  const jobs = new PgJobStore(pool!);
  let opId = '';
  try {
    const conv = await store.create(owner, 'PG test');
    assert.equal(conv.ownerId, owner);
    await assert.rejects(store.getOwned(conv.id, other), /not found/i);
    const idem = `k-pg-${randomUUID().slice(0, 8)}`;
    const { request, replay } = await store.createRequest(conv.id, owner, idem, 'campus target');
    assert.equal(replay, false);
    assert.equal(request.conversationId, conv.id);
    assert.equal(request.idempotencyKey, idem);
    // Duplicate createRequest returns existing row (mapped, not raw snake_case).
    const dup = await store.createRequest(conv.id, owner, idem, 'campus target');
    assert.equal(dup.replay, true);
    assert.equal(dup.request.id, request.id);

    const op = await enqueueRequest(store, jobs, { conversationId: conv.id, ownerId: owner, requestId: request.id, idempotencyKey: idem, correlationId: 'corr-pg', });
    opId = op.id;
    // Duplicate enqueue returns the existing operation via getOperationById.
    const again = await enqueueRequest(store, jobs, { conversationId: conv.id, ownerId: owner, requestId: request.id, idempotencyKey: idem, correlationId: 'corr-pg', });
    assert.equal(again.id, op.id);

    const { generation, embeddings } = await buildFixtureGeneration();
    const gw = new FixtureGateway();
    const deps = {
      store, jobs, policy: approvedFixturePolicy(), canRead, getGeneration: () => generation, embeddings,
      agent: new ErwinAgent(gw, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1'),
      gateway: gw, syntheticOnly: true, egressPolicy: fixtureEgressPolicy(), gatewayEndpoint: 'fixture://local', gatewayModel: 'fixture-chat-1',
      loadBinding: async (id: string) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
      requireAccount: async () => ({ id: owner }),
    };
    // Isolation: claim ONLY this test's job by its unique operation-key
    // prefix (`answer:<conversationId>:<idempotencyKey>`). Foreign jobs are
    // never claimed or failed. See pg-stores.test.ts for the shared-DB
    // isolation approach and optional `_pgconv` database suffix.
    let claimed: Job | null = null;
    for (let i = 0; i < 20 && !claimed; i++) {
      claimed = (await jobs.claimNextByKey?.('w-pg', 60, `answer:${conv.id}:${idem}`)) ?? null;
      if (!claimed) await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(claimed);
    assert.equal((claimed!.payload as { operationId?: string }).operationId, op.id);
    claimed!.payload = { ...claimed!.payload, }; // exercise getRequestById fallback
    const res = await dispatchJob(claimed!, { conversations: deps as never });
    assert.equal(res.dispatched, true);
    const done = await store.getOperation(op.id, owner);
    assert.equal(done.status, 'completed');
    assert.ok(done.responseId);
    assert.equal(done.conversationId, conv.id);
    const resp = await store.responseForRequest(request.id);
    assert.ok(resp);
    assert.equal(resp!.requestId, request.id);
    assert.equal(resp!.conversationId, conv.id);
    assert.ok(resp!.text.length > 0);
    const listed = await store.listResponses(conv.id, owner);
    assert.equal(listed.length, 1);
    await assert.rejects(store.listResponses(conv.id, other), /not found/i);
    await assert.rejects(store.getOperation(op.id, other), /not found/i);
    assert.equal(await store.getOperationById('nonexistent'), null);
    assert.equal((await store.getOperationById(op.id))?.id, op.id);
    const byId = await store.getRequestById(request.id);
    assert.equal(byId?.text, 'campus target');
    assert.equal(byId?.conversationId, conv.id);
  } finally {
    // Accounts cascade to conversations/requests/responses/operations.
    // worker_jobs has no FK, so remove jobs by their payload operation id.
    await pool!.query("DELETE FROM worker_jobs WHERE payload->>'operationId' = $1", [opId]).catch(() => undefined);
    await pool!.query('DELETE FROM accounts WHERE id IN ($1,$2)', [owner, other]).catch(() => undefined);
    await pool!.end();
  }
});

test("PG-gated: submitRequest atomic, completeResponse persists citations, getRequestById owner/sources", { skip }, async () => {
  const pool = createPool(url!); assert.ok(pool);
  const owner = 'pg-sub-' + randomUUID();
  await pool!.query("INSERT INTO accounts (id, issuer, subject, google_email, active) VALUES ($1,'fixture',$2,$3,true) ON CONFLICT (id) DO NOTHING", [owner, `pg-sub-${randomUUID().slice(0, 8)}`, `sub-${randomUUID().slice(0, 8)}@example.invalid`]);
  const store = new PgConversationStore(pool!);
  let subOpId = '';
  try {
    const conv = await store.create(owner, "PG submit");
    const idem2 = `ks-${randomUUID().slice(0, 8)}`;
    const sub = await store.submitRequest({ conversationId: conv.id, ownerId: owner, idempotencyKey: idem2, text: "hello", correlationId: "c1" });
    subOpId = sub.operation.id;
    assert.equal(sub.replay, false);
    const dup = await store.submitRequest({ conversationId: conv.id, ownerId: owner, idempotencyKey: idem2, text: "hello", correlationId: "c1" });
    assert.equal(dup.replay, true);
    await store.completeResponse(sub.operation.id, { id: randomUUID(), requestId: sub.request.id, conversationId: conv.id, text: "answer", servingModel: "fixture-chat-1", citations: [{ documentId: "doc-1" }], degraded: false, createdAt: new Date().toISOString() });
    const got = await store.getRequestById(sub.request.id);
    assert.equal(got?.ownerId, owner);
    assert.deepEqual(got?.sources, ["doc-1"]);
    const op = await store.getOperationById(sub.operation.id);
    assert.equal(op?.status, "completed");
  } finally {
    await pool!.query("DELETE FROM worker_jobs WHERE payload->>'operationId' = $1", [subOpId]).catch(() => undefined);
    await pool!.query('DELETE FROM accounts WHERE id = $1', [owner]).catch(() => undefined);
    await pool!.end();
  }
});
