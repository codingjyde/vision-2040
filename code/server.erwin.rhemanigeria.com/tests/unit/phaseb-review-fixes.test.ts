import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { PgHostAdminStore, assertNotLastHostAdmin } from '../../repository-service/host-admin.js';
import { PgApprovalStore, decideOnTask, type ApprovalStore, type DecisionDraft } from '../../repository-service/approval.js';
import { PgAuditStore } from '../../common/audit.js';
import { FeatureFlagService, FailClosedFeatureFlagService } from '../../repository-service/feature-flags.js';
import { createConversationApp } from '../../web/conversations.js';
import { createDecisionDraftApp } from '../../web/decision-drafts.js';
import { createTaskApp } from '../../web/tasks.js';
import { registerEventRoutes } from '../../web/events.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryJobStore } from '../../worker/jobs.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { InMemoryEventBus, makeEvent } from '../../common/events.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { canRead } from '../../retrieval/search.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';
import { sendError } from "../../web/http.js";
import { unauthenticated } from "../../common/errors.js";

// Recording fake Pg client/pool.
function makeRecordingPool(handler: (text: string, params?: unknown[]) => { rows: Record<string, unknown>[]; rowCount?: number | null }) {
  const locks: { key: unknown; params: unknown[] }[] = [];
  const calls: { text: string; params: unknown[] }[] = [];
  const query = async (text: string, params: unknown[] = []) => {
    calls.push({ text, params });
    if (text.includes('pg_advisory_xact_lock')) locks.push({ key: params[0], params });
    return handler(text, params);
  };
  const client = { query, release: () => undefined };
  const pool = { query, connect: async () => client, release: () => undefined };
  return { pool: pool as never, client, locks, calls };
}
const hostHandler = (text: string) => {
  if (text.startsWith('SELECT 1 FROM accounts') && text.includes('suspended_at IS NULL')) return { rows: [{ '1': 1 }] }; // actor / target checks
  if (text.includes('COUNT(DISTINCT a.id)')) return { rows: [{ n: 2 }] };
  if (text.startsWith('SELECT * FROM role_grants')) return { rows: [{ id: 'g1', account_id: 'u1', role: 'host_admin', workstream: null, document_type: null, active: true }] };
  if (text.startsWith('UPDATE accounts')) return { rows: [{ id: 'u1', google_email: 'u@x', active: false, created_at: '2026-01-01', last_login_at: null, last_active_at: null, suspended_at: '2026-12-23', suspension_reason: 'r' }] };
  if (text.startsWith('UPDATE role_grants')) return { rows: [{ id: 'g1', account_id: 'u1', role: 'host_admin', workstream: null, document_type: null, active: false }] };
  if (text.startsWith('INSERT INTO role_grant_history')) return { rows: [{ id: 'h1', account_id: 'u1', grant_id: 'g1', role: 'host_admin', workstream: null, document_type: null, action: 'revoked', effective_at: '2026-12-23', changed_by_account_id: 'admin', reason: 'r' }] };
  if (text.startsWith('SELECT id, role')) return { rows: [] };
  return { rows: [] };
};

test('lock order: suspendUser and revokeRole take 904006 before session lock', async () => {
  const a = makeRecordingPool(hostHandler);
  await new PgHostAdminStore(a.pool).suspendUser('u1', 'r', 'admin');
  assert.deepEqual(a.locks.map((l) => l.key), [904006n, 'session:u1']);
  const b = makeRecordingPool(hostHandler);
  await new PgHostAdminStore(b.pool).revokeRole('u1', 'g1', 'r', 'admin');
  assert.deepEqual(b.locks.map((l) => l.key), [904006n, 'session:u1']);
  // All three assertNotLastHostAdmin count/target queries exclude suspended accounts.
  for (const q of [...a.calls, ...b.calls]) if (q.text.includes("role = 'host_admin'") && q.text.includes('COUNT')) assert.match(q.text, /a\.suspended_at IS NULL/);
});

test('assertNotLastHostAdmin: all three queries require suspended_at IS NULL', async () => {
  const seen: string[] = [];
  const fake = { query: async (text: string, params: unknown[] = []) => { seen.push(text); return { rows: text.includes('COUNT') ? [{ n: 2 }] : [{ '1': 1 }] }; } };
  await assertNotLastHostAdmin(fake as never, 'u1', { excludeGrantId: 'g1' });
  await assertNotLastHostAdmin(fake as never, 'u1');
  assert.equal(seen.length, 3);
  assert.ok(seen.every((q) => q.includes('a.suspended_at IS NULL')));
});

const draftRow = { id: 'd1', requester_id: 'req', editor_id: 'ed', conversation_id: 'c1', request_id: 'q1', workstream: 'governance', classification: 'team', document_type: 'decision', target_path: 'x', branch: 'b', revision: 1, revision_hash: 'h', policy_version: '1', chain: 'first_release', state: 'pending_review', source_classes: '[]', mixed_source_flag: false, idempotency_key: 'k', pr_number: null, created_at: '2026-01-01', updated_at: '2026-01-01' };
const taskRow = { id: 't1', kind: 'approval', assignee_id: 'lead1', draft_id: 'd1', draft_revision: 1, step: 'workstream_review', status: 'open', due_at: null, escalated: false, created_at: '2026-01-01', updated_at: '2026-01-01' };
function policy(): AccessPolicy { return { version: '1', status: 'Approved', approval_record: 'r', default_effect: 'deny', workstreams: [], roles: {}, decision_authorities: { first_release_decision_authority: { authority_record: 'auth-rec' } }, access_classes: {}, write_rules: [], workflow: {}, approval_chains: { first_release: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }] } } as any; }
const bind = (id: string): ServerBinding => ({ accountId: id, active: true, roles: [{ role: 'workstream_lead', workstream: 'governance', documentType: null }], workstreams: ['governance'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 });

test('lock order: decideOnTask takes 904004 before session and draft locks', async () => {
  const rec = makeRecordingPool((text) => {
    if (text.startsWith('SELECT * FROM decision_drafts')) return { rows: [draftRow] };
    if (text.startsWith('SELECT * FROM tasks')) return { rows: [taskRow] };
    if (text.startsWith('SELECT * FROM approvals')) return { rows: [] };
    if (text.startsWith('UPDATE')) return { rows: [taskRow], rowCount: 1 };
    return { rows: [] };
  });
  const store = new PgApprovalStore(rec.pool);
  (store as any).bindingStore = { loadBindingOn: async (id: string) => bind(id), listDecisionApproversTx: async () => [] };
  const r = await decideOnTask({ store: store as ApprovalStore, policy: policy(), loadBinding: async (id: string) => bind(id), resolveApprover: async () => 'approver1' }, { taskId: 't1', actorId: 'lead1', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'k1' });
  assert.equal(r.task.id, 't1');
  assert.equal(rec.locks[0]!.key, 904004n);
  assert.deepEqual(rec.locks.map((l) => l.key), [904004n, 'session:lead1', 'draft:d1']);
});

test('audit cursor: SQL uses to_char US format and microsecond cursor passes through unchanged', async () => {
  const captured: { text: string; params: unknown[] }[] = [];
  const pool = { query: async (text: string, params: unknown[] = []) => { captured.push({ text, params }); return { rows: [{ id: 'a1', actor_account_id: null, actor_kind: 'system', action: 'x', subject_type: 't', subject_id: 's', workstream: null, correlation_id: 'c', detail_hash: null, created_at_text: '2026-12-23T12:00:00.123456Z', created_at: new Date() }] }; } };
  const cursor = '2026-12-23T12:00:00.123456Z|prev-id';
  const out = await new PgAuditStore(pool as never).listFiltered({ cursor });
  const selectCall = captured.find((c) => /ORDER BY/i.test(c.text));
  assert.ok(selectCall, 'expected SELECT ORDER BY query');
  assert.match(selectCall!.text, /to_char\(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS\.US"Z"'\)/);
  assert.ok(selectCall!.params.includes('2026-12-23T12:00:00.123456Z'), 'microsecond cursor timestamp passed through unchanged');
  assert.ok(selectCall!.params.includes('prev-id'));
  assert.equal(out.events[0]!.createdAt, '2026-12-23T12:00:00.123456Z');
});

const failingFlags = () => new FeatureFlagService({ getFeatureFlag: async () => { throw new Error('db down'); }, listFeatureFlags: async () => [] });
const req = async (r: any) => { const id = r.headers['x-account-id']; if (typeof id !== 'string' || !id) throw unauthenticated(); return { id }; };

test('HTTP maintenance: failing flag service -> mutations 503, GET reads unaffected', async () => {
  const conv = await createConversationApp({ store: new InMemoryConversationStore(), jobs: new InMemoryJobStore(), policy: approvedFixturePolicy(), canRead, requireAccount: req as never, featureFlags: failingFlags(), production: true } as never);
  assert.equal((await conv.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} })).statusCode, 503);
  assert.equal((await conv.inject({ method: 'GET', url: '/api/conversations', headers: { 'x-account-id': 'alice' } })).statusCode, 200);
  assert.equal((await conv.inject({ method: 'GET', url: '/api/conversations' })).statusCode, 401);
  await conv.close();

  const drafts = createDecisionDraftApp({ store: new InMemoryApprovalStore(), policy: approvedFixturePolicy(), git: {} as never, enabled: true, featureFlags: failingFlags(), production: true, loadBinding: async (id: string) => bind(id), resolveApprover: async () => null, conversationExists: async () => true, requestBelongs: async () => true, requireAccount: req as never } as never);
  assert.equal((await drafts.inject({ method: 'POST', url: '/api/conversations/c1/decision-drafts', headers: { 'x-account-id': 'alice' }, payload: { requestId: 'q', documentType: 'decision', title: 't', content: 'c', idempotencyKey: 'k' } })).statusCode, 503);
  await drafts.close();

  const tasks = createTaskApp({ store: new InMemoryApprovalStore(), conversations: new InMemoryConversationStore(), policy: approvedFixturePolicy(), checker: { canView: async () => true }, loadBinding: async (id: string) => bind(id), resolveApprover: async () => null, requireAccount: req as never, featureFlags: failingFlags(), production: true } as never);
  assert.equal((await tasks.inject({ method: 'POST', url: '/api/tasks/t1/decisions', headers: { 'x-account-id': 'lead' }, payload: { decision: 'recommend', expectedRevision: 1, idempotencyKey: 'k' } })).statusCode, 503);
  assert.equal((await tasks.inject({ method: 'GET', url: '/tasks', headers: { 'x-account-id': 'lead' } })).statusCode, 200);
  assert.equal((await tasks.inject({ method: 'GET', url: '/tasks' })).statusCode, 401);
  await tasks.close();

  // Missing service + production also fails closed (plumbing), FailClosed stub unchanged.
  assert.equal(await new FailClosedFeatureFlagService().isEnabled('maintenance_mode'), true);
  assert.equal(await new FailClosedFeatureFlagService().isEnabled('conversations_enabled'), false);
});

test('SSE per-event recheck: requireAccount failing on second event closes stream', async () => {
  let calls = 0;
  const bus = new InMemoryEventBus();
  const app = Fastify({ logger: false });
  registerEventRoutes(app, { bus, heartbeatMs: 10000, requireAccount: async (r: any) => { calls++; if (calls > 1) throw new Error('revoked'); return { id: 'alice' }; } });
  app.setErrorHandler((err, r, reply) => sendError(err, r as never, reply as never));
  await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${(app.server.address() as any).port}`;
  const res = await fetch(`${base}/api/events`, { headers: { 'x-account-id': 'alice' } });
  assert.equal(res.status, 200);
  const reader = res.body!.getReader(); const dec = new TextDecoder();
  assert.match(dec.decode((await reader.read()).value), /event: connected/);
  bus.publish(makeEvent('model.status', { accountId: 'alice' }));
  const outcome = await Promise.race([reader.read().then((r) => r.done ? 'closed' : 'data'), new Promise<string>((r) => setTimeout(() => r('timeout'), 3000))]);
  assert.equal(outcome, 'closed');
  await app.close();
});
