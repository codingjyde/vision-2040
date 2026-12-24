import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryJobStore, enqueueJob, claimJob } from '../../worker/jobs.js';
import { appointedDecisionApprover } from '../../repository-service/approval.js';
import { HttpGateway, MAX_JSON_FALLBACK_BYTES } from '../../agents/gateway.js';
import { publishDraft, FakeGitHubBoundary } from '../../repository-service/git-publish.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { dispatchJob } from '../../worker/dispatch.js';
import { auditCursorOf, cursorOf } from '../../web/host-admin.js';
import { AppError } from '../../common/errors.js';
import { approvedFixturePolicy } from '../fixtures/local.js';

const binding = (id: string, dt: string | null, extra: Record<string, unknown> = {}) => ({ accountId: id, active: true, roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: dt }], workstreams: ['WS01'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1, emailVerified: true, issuer: 'https://accounts.google.com', subject: `s-${id}`, approvalRecord: 'decisions/0004', suspendedAt: null, ...extra });

test('V3: appointed approver requires exact document_type and eligibility', () => {
  assert.equal(appointedDecisionApprover([binding('a', 'decision_record')], 'WS01', 'decision_record'), 'a');
  assert.equal(appointedDecisionApprover([binding('a', null)], 'WS01', 'decision_record'), null);
  assert.equal(appointedDecisionApprover([binding('a', 'other')], 'WS01', 'decision_record'), null);
  assert.equal(appointedDecisionApprover([binding('a', 'decision_record', { approvalRecord: null })], 'WS01', 'decision_record'), null);
  assert.equal(appointedDecisionApprover([binding('a', 'decision_record'), binding('b', 'decision_record')], 'WS01', 'decision_record'), null);
});

test('V5: terminal operation cannot regress; malformed IDs rejected', async () => {
  const store = new InMemoryConversationStore();
  const conv = await store.create('owner', 't');
  const sub = await store.submitRequest({ conversationId: conv.id, ownerId: 'owner', idempotencyKey: 'k2', text: 'hi', correlationId: 'c' });
  await store.updateOperation(sub.operation.id, { status: 'completed', responseId: randomUUID() });
  await assert.rejects(store.updateOperation(sub.operation.id, { status: 'running' }), AppError);
  await assert.rejects(store.submitRequest({ conversationId: 'not-a-uuid', ownerId: 'owner', idempotencyKey: 'k3', text: 'x', correlationId: 'c' }), AppError);
});

test('V5: completeResponse settles the claimed job in the same unit of work', async () => {
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const conv = await store.create('owner', 't');
  const { request, operation } = await store.submitRequest({ conversationId: conv.id, ownerId: 'owner', idempotencyKey: 'k', text: 'hi', correlationId: 'c' });
  await enqueueJob(jobs, 'answer-request', operation.operationKey!, { operationId: operation.id, conversationId: conv.id, requestId: request.id }, 'c');
  const claimed = await claimJob(jobs, 'w');
  assert.ok(claimed);
  await store.completeResponse(operation.id, { id: randomUUID(), requestId: request.id, conversationId: conv.id, text: 'a', servingModel: 'm', citations: [], degraded: false, createdAt: new Date().toISOString() }, { attemptToken: claimed!.attemptToken!, jobStore: jobs });
  assert.equal((await jobs.findByOperationKey(operation.operationKey!))?.status, 'completed');
  await assert.rejects(store.completeResponse(operation.id, { id: randomUUID(), requestId: request.id, conversationId: conv.id, text: 'a', servingModel: 'm', citations: [], degraded: false, createdAt: new Date().toISOString() }, { attemptToken: claimed!.attemptToken!, jobStore: jobs }), AppError);
});

test('V6: publishDraft re-verifies branch+path before merge', async () => {
  const store = new InMemoryApprovalStore();
  const draft = { id: randomUUID(), requesterId: 'r', editorId: 'e', conversationId: randomUUID(), requestId: randomUUID(), workstream: 'WS01', classification: 'workstream', documentType: 'decision_record', targetPath: 'corpus/x.md', branch: 'erwin/draft-1', revision: 1, revisionHash: 'h1', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'approved_for_publication' as const, sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  await store.createDraft(draft);
  const gh = new FakeGitHubBoundary();
  await assert.rejects(publishDraft({ store, github: gh, policy: approvedFixturePolicy() as never, verifyDraftBranch: async () => false }, draft.id), AppError);
  assert.equal(gh.mergeCalls, 0);
});

test('V6: unknown job kind is flagged unknownKind, not completed', async () => {
  const res = await dispatchJob({ id: 'j', operationKey: 'x', kind: 'mystery', payload: {}, status: 'claimed', attemptToken: 't', claimedBy: 'w', leaseExpiresAt: null, attempts: 1, maxAttempts: 3, availableAt: null, correlationId: 'c', createdAt: '', updatedAt: '' }, { conversations: {} as never });
  assert.equal(res.dispatched, false);
  assert.equal(res.unknownKind, true);
});

test('V7: oversized JSON body throws (chat fallback path)', async () => {
  const big = JSON.stringify({ choices: [{ message: { content: 'x'.repeat(MAX_JSON_FALLBACK_BYTES + 10) } }] });
  const gw = new HttpGateway({ baseUrl: 'http://provider.test', chatModel: 'm', embedModel: 'e', fetchImpl: (async () => new Response(big, { headers: { 'content-type': 'application/json' } })) as typeof fetch });
  await assert.rejects(gw.chat({ messages: [{ role: 'user', content: 'hi' }] }), AppError);
});

test('V9/V11: cursor validity and offset/keyset separation', () => {
  assert.equal(cursorOf({ cursor: '12' }), '12');
  assert.throws(() => cursorOf({ cursor: '2026-01-01T00:00:00.000000Z|abc' }), AppError);
  assert.equal(auditCursorOf({ cursor: '2026-01-01T00:00:00.000000Z|abc' }), '2026-01-01T00:00:00.000000Z|abc');
  assert.throws(() => auditCursorOf({ cursor: '42' }), AppError);
  assert.throws(() => auditCursorOf({ cursor: '2026-02-30T00:00:00.000000Z|abc' }), AppError);
});

// --- Added regression tests (V3/V5/V7/V9) ---
import { PgBindingStore } from "../../repository-service/pg-stores.js";
import { isDecisionApproverEligible } from "../../repository-service/approval.js";
import { createHostAdminApp, recordHostErrorEvent } from "../../web/host-admin.js";
import { InMemoryHostAdminStore } from "../../repository-service/host-admin.js";
import { InMemoryAuditStore } from "../../common/audit.js";
import Fastify from "fastify";
import { sendError } from "../../web/http.js";

test("V3: undefined eligibility fields are not eligible; mock-pool loadBinding requires fields", async () => {
  const base = { accountId: "a", active: true, roles: [], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 };
  assert.equal(isDecisionApproverEligible(base as never), false);
  const q = (sql: string) => {
    if (sql.includes("FROM accounts")) return { rows: [{ id: "a", active: true, email_verified: true, issuer: "iss", subject: "s", approval_record: "r", suspended_at: null }] };
    return { rows: [] };
  };
  const b = await new PgBindingStore({ query: q } as never).loadBinding("a");
  assert.equal(b.emailVerified, true); assert.equal(b.subject, "s"); assert.equal(b.approvalRecord, "r");
  const bad = { query: (sql: string) => sql.includes("FROM accounts") ? { rows: [{ id: "a", active: true }] } : { rows: [] } };
  await assert.rejects(new PgBindingStore(bad as never).loadBinding("a"), AppError);
});

test("V5: completeResponse rejects request/conversation mismatch and propagates job-settle failure", async () => {
  const store = new InMemoryConversationStore();
  const conv = await store.create("owner", "t");
  const { request, operation } = await store.submitRequest({ conversationId: conv.id, ownerId: "owner", idempotencyKey: "k", text: "hi", correlationId: "c" });
  await assert.rejects(store.completeResponse(operation.id, { id: randomUUID(), requestId: randomUUID(), conversationId: conv.id, text: "a", servingModel: "m", citations: [], degraded: false, createdAt: new Date().toISOString() }), AppError);
  const jobs = new InMemoryJobStore();
  await enqueueJob(jobs, "answer-request", operation.operationKey!, { operationId: operation.id, conversationId: conv.id, requestId: request.id }, "c");
  const claimed = await claimJob(jobs, "w");
  // Sabotage completion: complete() throws, completeResponse must propagate.
  jobs.complete = async () => { throw new Error("settle boom"); };
  await assert.rejects(store.completeResponse(operation.id, { id: randomUUID(), requestId: request.id, conversationId: conv.id, text: "a", servingModel: "m", citations: [], degraded: false, createdAt: new Date().toISOString() }, { attemptToken: claimed!.attemptToken!, jobStore: jobs }), /settle boom/);
});

test("V5: dispatch settles a failed terminal operation job terminally", async () => {
  const store = new InMemoryConversationStore(); const jobs = new InMemoryJobStore();
  const conv = await store.create("owner", "t");
  const { operation } = await store.submitRequest({ conversationId: conv.id, ownerId: "owner", idempotencyKey: "k", text: "hi", correlationId: "c" });
  await enqueueJob(jobs, "answer-request", operation.operationKey!, { operationId: operation.id, conversationId: conv.id, requestId: operation.requestId }, "c");
  const claimed = await claimJob(jobs, "w");
  await store.updateOperation(operation.id, { status: "failed", errorCategory: "x" });
  const res = await dispatchJob(claimed!, { conversations: { store, jobs } as never, jobs });
  assert.equal(res.settled, true); assert.equal(res.terminalStatus, "failed");
  assert.equal((await jobs.findByOperationKey(operation.operationKey!))?.status, "failed");
});

test("V7: SSE multi-chunk multi-byte JSON fallback overflow cancels reader; streaming fallback parses", async () => {
  const enc = new TextEncoder();
  const cancelled = { value: false };
  const bigJson = JSON.stringify({ choices: [{ message: { content: "é".repeat(MAX_JSON_FALLBACK_BYTES) } }] }); // >1MiB bytes, fewer JS chars
  const chunks: string[] = []; for (let i = 0; i < bigJson.length; i += 65536) chunks.push(bigJson.slice(i, i + 65536));
  const stream = new ReadableStream<Uint8Array>({ start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); }, cancel() { cancelled.value = true; } });
  const gw = new HttpGateway({ baseUrl: "http://provider.test", chatModel: "m", embedModel: "e", fetchImpl: (async () => new Response(stream, { headers: { "content-type": "text/event-stream" } })) as typeof fetch });
  await assert.rejects(gw.chat({ messages: [{ role: "user", content: "hi" }], onDelta: () => undefined }), (e: unknown) => e instanceof AppError && /exceeded maximum length/.test(e.message));
  assert.equal(cancelled.value, true);
  // Streaming path actually exercised: JSON fallback via SSE content type.
  const gw2 = new HttpGateway({ baseUrl: "http://provider.test", chatModel: "m", embedModel: "e", fetchImpl: (async () => new Response(JSON.stringify({ model: "m", choices: [{ message: { content: "streamed json" } }] }), { headers: { "content-type": "text/event-stream" } })) as typeof fetch });
  assert.equal((await gw2.chat({ messages: [{ role: "user", content: "hi" }], onDelta: () => undefined })).text, "streamed json");
  // Malformed JSON in streaming fallback surfaces as AppError, not SyntaxError.
  const gw3 = new HttpGateway({ baseUrl: "http://provider.test", chatModel: "m", embedModel: "e", fetchImpl: (async () => new Response("{not json", { headers: { "content-type": "application/json" } })) as typeof fetch });
  await assert.rejects(gw3.chat({ messages: [{ role: "user", content: "hi" }], onDelta: () => undefined }), AppError);
});

test("V9: production-style error handler records host error and host validation returns 400", async () => {
  const store = new InMemoryHostAdminStore({ users: [{ id: "admin-1", googleEmail: "a@x", active: true, createdAt: "2026-01-01", lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [{ id: "g", role: "host_admin", workstream: null, documentType: null, active: true }] }] });
  const deps = { store, audit: new InMemoryAuditStore(), enabled: true, requireAccount: async () => ({ id: "admin-1", session: { csrfToken: "c", createdAt: new Date().toISOString() } }) };
  const app = createHostAdminApp(deps as never);
  const r = await app.inject({ method: "GET", url: "/api/host/users?cursor=bad%7C" });
  assert.equal(r.statusCode, 400);
  assert.equal((await store.listErrorEvents({})).events.length, 1); // recorded by createHostAdminApp handler
  // recordHostErrorEvent is the same recorder main.ts wires; verify directly.
  const req = { id: "corr-1", url: "/api/host/users" } as never;
  await recordHostErrorEvent(deps as never, new Error("boom"), req);
  assert.equal((await store.listErrorEvents({})).events.length, 2);
  await app.close();
});
