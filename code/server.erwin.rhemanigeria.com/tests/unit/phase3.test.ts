import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { HttpGateway, validateEgress, fixtureEgressPolicy } from '../../agents/gateway.js';
import { AppError } from '../../common/errors.js';
import { FeatureFlagService, FAIL_CLOSED_FEATURE_FLAGS } from '../../repository-service/feature-flags.js';
import { InMemoryHostAdminStore } from '../../repository-service/host-admin.js';
import { InMemoryConversationStore, enqueueRequest } from '../../repository-service/conversations.js';
import { InMemoryJobStore, claimJob } from '../../worker/jobs.js';
import { ReconcileState, handleReconcileJob } from '../../worker/reconcile-index.js';
import { createDecisionDraft, FakeGitWrite } from '../../repository-service/decision-draft.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';
import type { IndexGeneration } from '../../retrieval/generations.js';

const encoder = new TextEncoder();
const sse = (chunks: string[], cancelled?: { value: boolean }) => new Response(new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(encoder.encode(x)); if (!cancelled) c.close(); }, cancel() { if (cancelled) cancelled.value = true; } }), { headers: { 'content-type': 'text/event-stream' } });
const delta = (content: string) => `data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content } }] })}\n`;

test('H12: stream without [DONE] and trailing partial line is an error; clean EOF after complete line is accepted', async () => {
  const bad = new HttpGateway({ baseUrl: 'http://p.test', chatModel: 'm1', embedModel: 'e1', fetchImpl: (async () => sse([delta('hi')])) as typeof fetch });
  await assert.rejects(bad.chat({ messages: [{ role: 'user', content: 'x' }], onDelta: () => undefined }), AppError);
  const good = new HttpGateway({ baseUrl: 'http://p.test', chatModel: 'm1', embedModel: 'e1', fetchImpl: (async () => sse([delta('hi'), 'data: [DONE]\n'])) as typeof fetch });
  assert.equal((await good.chat({ messages: [{ role: 'user', content: 'x' }], onDelta: () => undefined })).text, 'hi');
});
test('H12: oversized line rejected; [DONE] cancels reader', async () => {
  const cancelled = { value: false };
  const big = new HttpGateway({ baseUrl: 'http://p.test', chatModel: 'm1', embedModel: 'e1', fetchImpl: (async () => sse(['data: ' + 'x'.repeat(70 * 1024) + '\n', 'data: [DONE]\n'])) as typeof fetch });
  await assert.rejects(big.chat({ messages: [{ role: 'user', content: 'x' }], onDelta: () => undefined }), AppError);
  const doneGw = new HttpGateway({ baseUrl: 'http://p.test', chatModel: 'm1', embedModel: 'e1', fetchImpl: (async () => sse([delta('ok'), 'data: [DONE]\n'], cancelled)) as typeof fetch });
  assert.equal((await doneGw.chat({ messages: [{ role: 'user', content: 'x' }], onDelta: () => undefined })).text, 'ok');
  assert.equal(cancelled.value, true);
});
test('H12: restricted egress requires explicit provider approval', async () => {
  const pol = fixtureEgressPolicy();
  assert.equal(pol.approvedContentClasses.includes('restricted'), false);
  assert.throws(() => validateEgress(pol, { endpoint: 'fixture://local', model: 'fixture-chat-1', contentClass: 'restricted', synthetic: true }), AppError);
  const approved = { ...pol, providerApprovals: [{ provider: 'fixture://local', model: 'fixture-chat-1', contentClass: 'restricted' }] };
  validateEgress(approved, { endpoint: 'fixture://local', model: 'fixture-chat-1', contentClass: 'restricted', synthetic: true });
});
test('H9: feature flag store error fails closed; missing key disabled', async () => {
  const svc = new FeatureFlagService({ getFeatureFlag: async () => { throw new Error('db down'); }, listFeatureFlags: async () => [] });
  assert.equal(await svc.isEnabled('conversations_enabled'), false);
  const svc2 = new FeatureFlagService(new InMemoryHostAdminStore());
  assert.equal(await svc2.isEnabled('no_such_key'), false);
  assert.ok(FAIL_CLOSED_FEATURE_FLAGS.every((f) => !f.enabled));
});
test('H10: enqueueRequest payload contains no text; duplicate returns existing operation', async () => {
  const store = new InMemoryConversationStore(); const jobs = new InMemoryJobStore();
  const conv = await store.create('alice', 't'); const { request } = await store.createRequest(conv.id, 'alice', 'k1', 'secret question');
  const op = await enqueueRequest(store, jobs, { conversationId: conv.id, ownerId: 'alice', requestId: request.id, idempotencyKey: 'k1', correlationId: 'c' });
  const job = await jobs.findByOperationKey(`answer:${conv.id}:k1`);
  assert.equal('text' in job!.payload, false); assert.deepEqual(Object.keys(job!.payload).sort(), ['conversationId', 'operationId', 'requestId']);
  const again = await enqueueRequest(store, jobs, { conversationId: conv.id, ownerId: 'alice', requestId: request.id, idempotencyKey: 'k1', correlationId: 'c' });
  assert.equal(again.id, op.id);
  // submitRequest atomic pair + stale fence rejected
  const sub = await store.submitRequest({ conversationId: conv.id, ownerId: 'alice', idempotencyKey: 'k2', text: 'second', correlationId: 'c' });
  assert.equal(sub.replay, false);
  const dup = await store.submitRequest({ conversationId: conv.id, ownerId: 'alice', idempotencyKey: 'k2', text: 'second', correlationId: 'c' });
  assert.equal(dup.replay, true); assert.equal(dup.operation.id, sub.operation.id);
  await assert.rejects(store.updateOperation(sub.operation.id, { status: 'completed' }, { attemptToken: 'stale', jobStore: jobs }), AppError);
  // Real claim: enqueue the submitted operation, claim it, then the
  // claimed attempt token fences a write while a stale one does not.
  const { enqueueJob } = await import('../../worker/jobs.js');
  await enqueueJob(jobs, 'answer-request', sub.operation.operationKey!, { operationId: sub.operation.id, conversationId: conv.id, requestId: sub.request.id }, 'c');
  let claimed: Awaited<ReturnType<typeof claimJob>> = null;
  for (let i = 0; i < 5 && claimed?.operationKey !== sub.operation.operationKey; i++) claimed = await claimJob(jobs, 'w1');
  assert.ok(claimed); assert.equal(claimed!.status, 'claimed'); assert.ok(claimed!.attemptToken);
  await store.updateOperation(sub.operation.id, { status: 'running' }, { attemptToken: claimed!.attemptToken!, jobStore: jobs });
  await assert.rejects(store.updateOperation(sub.operation.id, { status: 'completed' }, { attemptToken: 'stale', jobStore: jobs }), AppError);
});
test('H11: handleReconcileJob without head resolver returns failure', async () => {
  const state = new ReconcileState();
  const res = await handleReconcileJob(state, { commit: 'a'.repeat(40), sequence: 1, trusted: false, files: [] });
  assert.equal(res.applied, false);
});
const pol = { version: '1.0.0', status: 'Approved', approval_record: 'fixture', default_effect: 'deny', workstreams: ['WS07'], roles: {}, decision_authorities: {}, access_classes: { workstream: { read: [], write: [], approve: [] }, team: { read: [], write: [], approve: [] } }, write_rules: [{ document_type: 'decision_record', classification: 'workstream', directory: 'corpus/decisions', extension: '.md', draft_branch_required: true, allowed_source_classes: ['workstream', 'team'], approval_chain: 'workstream_decision' }], workflow: {}, approval_chains: { workstream_decision: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }] } } as unknown as AccessPolicy;
const binding: ServerBinding = { accountId: 'author', active: true, roles: [{ role: 'workstream_contributor', workstream: 'WS07', documentType: null }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 };
const fm = (ws: string) => `---\nid: d1\ntitle: T\npurpose: p\nkind: document\nowner: o\nstatus: Draft\nversion: 1.0.0\nclassification: workstream\nworkstream: ${ws}\nrelated_documents: []\napproval_status: draft_approved\nreview_cycle: annual\nprovenance: p\nlast_updated: "2026-12-23"\nretrieval: reference\n---\nBody`;
function genDocs(): IndexGeneration { return { id: 'g1', head: 'a'.repeat(40), headSequence: 1, verified: true, profile: { dimensions: 3, model: 'e', extractorRevision: '1', chunkerRevision: '1' } as never, documents: new Map([['d1', { id: 'd1', path: 'corpus/d1.md', blob: 'b', commit: 'a'.repeat(40), version: '1.0.0', status: 'Approved', classification: 'workstream', workstream: 'WS07', retrieval: 'default', kind: 'document', title: 'D1', state: 'ok' }]]), chunks: [], activatedAt: '' }; }
test('H5: tampered frontmatter, unowned request and unreadable source rejected', async () => {
  const store = new InMemoryApprovalStore(); const git = new FakeGitWrite();
  const base = { store, policy: pol, git, loadBinding: async () => binding, resolveApprover: async () => 'lead', conversationExists: async () => true, requestBelongs: async () => true, verifyRevisionHash: async () => true };
  const req = { id: 'r1', conversationId: 'c1', ownerId: 'author', idempotencyKey: 'k', text: 'q', createdAt: '', sources: ['d1'] };
  const deps = { ...base, getRequest: async () => req, getGeneration: () => genDocs(), canRead: () => true };
  await assert.rejects(createDecisionDraft(deps, 'author', { conversationId: 'c1', requestId: 'r1', workstream: 'WS07', documentType: 'decision_record', title: 'T', content: fm('WS08'), sourceClasses: ['workstream'], sourceWorkstreams: ['WS07'], idempotencyKey: 'k1' }), AppError);
  await assert.rejects(createDecisionDraft({ ...deps, getRequest: async () => ({ ...req, ownerId: 'someone-else' }) }, 'author', { conversationId: 'c1', requestId: 'r1', workstream: 'WS07', documentType: 'decision_record', title: 'T', content: fm('WS07'), sourceClasses: ['workstream'], sourceWorkstreams: ['WS07'], idempotencyKey: 'k2' }), AppError);
  await assert.rejects(createDecisionDraft({ ...deps, canRead: () => false }, 'author', { conversationId: 'c1', requestId: 'r1', workstream: 'WS07', documentType: 'decision_record', title: 'T', content: fm('WS07'), sourceClasses: ['workstream'], sourceWorkstreams: ['WS07'], idempotencyKey: 'k3' }), AppError);
  const ok = await createDecisionDraft(deps, 'author', { conversationId: 'c1', requestId: 'r1', workstream: 'WS99', documentType: 'decision_record', title: 'T', content: fm('WS07'), sourceClasses: ['restricted'], sourceWorkstreams: ['WS99'], idempotencyKey: 'k4' });
  assert.equal(ok.draft.workstream, 'WS07'); assert.deepEqual(ok.draft.sourceClasses, ['workstream']);
  await assert.rejects(createDecisionDraft({ ...deps, verifyRevisionHash: async () => false }, 'author', { conversationId: 'c1', requestId: 'r1', workstream: 'WS07', documentType: 'decision_record', title: 'T2', content: fm('WS07'), sourceClasses: ['workstream'], sourceWorkstreams: ['WS07'], idempotencyKey: 'k5' }), AppError);
});

test("H12 fallback: restricted content is not sent to an unapproved fallback model", async () => {
  const { QueuedGateway } = await import("../../agents/gateway.js");
  const calls: string[] = [];
  const inner = { chat: async (req: { model?: string }) => { calls.push(req.model!); return { text: "ok", servingModel: req.model! }; }, embed: async () => [] };
  const pol = { approvedEndpoints: ["http://p.test"], approvedContentClasses: ["team"], approvedModels: ["primary", "fallback"], fallbackModels: ["fallback"], providerApprovals: [{ provider: "http://p.test", model: "primary", contentClass: "restricted" }] };
  const q = new QueuedGateway(inner as never, new (await import("../../agents/gateway.js")).RateGate(), 50, 10000, { fallbackModels: ["fallback"], egressPolicy: pol as never, endpoint: "http://p.test" });
  // Primary approved but inner fails; fallback must not receive restricted content.
  const failing = { chat: async (req: { model?: string }) => { calls.push(req.model!); if (req.model === "primary") throw new Error("primary down"); return { text: "ok", servingModel: req.model! }; }, embed: async () => [] };
  const q2 = new QueuedGateway(failing as never, new (await import("../../agents/gateway.js")).RateGate(), 50, 10000, { fallbackModels: ["fallback"], egressPolicy: pol as never, endpoint: "http://p.test" });
  await assert.rejects(q2.chat({ messages: [{ role: "user", content: "x" }], model: "primary", contentClass: "restricted" }));
  assert.deepEqual(calls, ["primary"]);
  void q;
});

test("H9: cold cache loads flag value; toggle invalidates; fail-closed stub maintenance on", async () => {
  const svc = new FeatureFlagService(new InMemoryHostAdminStore());
  assert.equal(svc.isEnabledCached("streaming_responses"), false); // cold cache
  assert.equal(await svc.isEnabled("streaming_responses"), true); // loaded from store
  assert.equal(svc.isEnabledCached("streaming_responses"), true);
  svc.invalidate("streaming_responses");
  assert.equal(svc.isEnabledCached("streaming_responses"), false);
  const stub = (await import("../../repository-service/feature-flags.js")).failClosedFeatureFlags();
  assert.equal(await stub.isEnabled("streaming_responses"), false);
  assert.equal(await stub.isEnabled("maintenance_mode"), true);
});

test("H5: in-memory completeResponse persists citation documentIds as Request sources; no-response draft rejected", async () => {
  const store = new InMemoryConversationStore();
  const conv = await store.create("author", "t");
  const { request } = await store.createRequest(conv.id, "author", "k1", "q");
  const fresh = await store.getRequestById(request.id);
  assert.equal(fresh?.ownerId, "author");
  assert.deepEqual(fresh?.sources ?? [], []);
  const sub = await store.submitRequest({ conversationId: conv.id, ownerId: "author", idempotencyKey: "k2", text: "q2", correlationId: "c" });
  await store.completeResponse(sub.operation.id, { id: randomUUID(), requestId: sub.request.id, conversationId: conv.id, text: "a", servingModel: "m", citations: [{ documentId: "d1" }, { documentId: "d1" }, { documentId: "d2" }], degraded: false, createdAt: "" });
  const after = await store.getRequestById(sub.request.id);
  assert.deepEqual(after?.sources, ["d1", "d2"]);
  // Draft against a request with no completed response (no sources) is rejected.
  const base = { store: new InMemoryApprovalStore(), policy: pol, git: new FakeGitWrite(), loadBinding: async () => binding, resolveApprover: async () => "lead", conversationExists: async () => true, requestBelongs: async () => true, verifyRevisionHash: async () => true, getRequest: async () => fresh, getGeneration: () => genDocs(), canRead: () => true };
  await assert.rejects(createDecisionDraft(base, "author", { conversationId: conv.id, requestId: request.id, workstream: "WS07", documentType: "decision_record", title: "T", content: fm("WS07"), sourceClasses: ["workstream"], sourceWorkstreams: ["WS07"], idempotencyKey: "k9" }), AppError);
});

test("dispatchJob: reconcile without state throws; unknown kind is skipped not thrown", async () => {
  const { dispatchJob } = await import("../../worker/dispatch.js");
  await assert.rejects(dispatchJob({ id: "j1", kind: "reconcile-index", payload: { event: { commit: "a", sequence: 1 } } } as never, { conversations: {} as never }), /reconcile-index/);
  const res = await dispatchJob({ id: "j2", kind: "mystery" } as never, { conversations: {} as never });
  assert.equal(res.dispatched, false);
});

test("H11: PgGenerationStore.publishGeneration inserts generation, documents and chunks via fake pool", async () => {
  const { PgGenerationStore } = await import("../../retrieval/generations.js");
  const calls: string[] = [];
  const pool = { query: async (sql: string) => { calls.push(sql); return { rows: [], rowCount: 1 }; } };
  const store = new PgGenerationStore(pool as never);
  const gen = { id: "g1", head: "a".repeat(40), headSequence: 1, verified: false, profile: { model: "m" } as never, documents: new Map([["d1", { id: "d1", path: "p.md", blob: "b", commit: "a".repeat(40), version: null, status: "Approved", classification: "workstream", workstream: "WS07", retrieval: "default", kind: "document", title: "D1", state: "ok" }]]), chunks: [{ id: "c1", documentId: "d1", ordinal: 0, text: "t", embeddingInput: "t", locator: "l", heading: null, status: "ok" }], activatedAt: "", embeddings: new Map([["c1", [1, 2, 3]]]) };
  await store.publishGeneration(gen as never);
  assert.ok(calls.some((c) => c.includes("INSERT INTO index_generations")));
  assert.ok(calls.some((c) => c.includes("INSERT INTO indexed_documents")));
  assert.ok(calls.some((c) => c.includes("INSERT INTO chunks")));
});
