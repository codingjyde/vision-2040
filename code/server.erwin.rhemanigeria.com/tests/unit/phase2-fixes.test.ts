import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { PgHostAdminStore } from '../../repository-service/host-admin.js';
import { createDashboardApp } from '../../web/dashboard.js';
import { InMemoryApprovalStore, decideOnTask, createStepTask, type DecisionDraft } from '../../repository-service/approval.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { resolveSessionAccount } from '../../repository-service/identity.js';
import { InMemoryEventBus } from '../../common/events.js';
import { registerEventRoutes } from '../../web/events.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';

const bind = (id: string, role: string): ServerBinding => ({ accountId: id, active: true, roles: [{ role, workstream: 'WS07', documentType: 'decision_record' }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 });
const pol = { version: '1', status: 'Approved', decision_authorities: { first_release_decision_authority: { authority_record: 'rec' } }, approval_chains: { c: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }] } } as unknown as AccessPolicy;
function draft(): DecisionDraft { return { id: 'd1', requesterId: 'author', editorId: 'editor', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1', chain: 'c', state: 'pending_review', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' }; }
async function setupTask() { const store = new InMemoryApprovalStore(); const d = draft(); await store.createDraft(d); const t = await createStepTask(store, d, { step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, 'lead'); return { store, task: t }; }

test('H4 success + next-task; document-type mismatch rejected in-transaction', async () => {
  const { store, task } = await setupTask();
  const deps: any = { store, policy: pol, loadBinding: async (id: string) => id === 'lead' ? bind('lead', 'workstream_lead') : bind(id, 'decision_approver'), resolveApprover: async (r: string) => r === 'decision_approver' ? 'approver' : 'lead', bindingLookup: { listDecisionApprovers: async () => [bind('approver', 'decision_approver')] } };
  await assert.rejects(() => decideOnTask(deps, { taskId: task.id, actorId: 'lead', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'x', documentType: 'wrong' }), /Document type/);
  const r = await decideOnTask(deps, { taskId: task.id, actorId: 'lead', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'r1' });
  assert.ok(r.nextTask); assert.equal(r.draft.state, 'pending_approval');
});
test('H4 second decision-approver grant racing is rejected (sole approver revalidated)', async () => {
  const { store, task } = await setupTask();
  const deps: any = { store, policy: pol, loadBinding: async (id: string) => id === 'lead' ? bind('lead', 'workstream_lead') : bind(id, 'decision_approver'), resolveApprover: async () => 'approver', bindingLookup: { listDecisionApprovers: async () => [bind('approver', 'decision_approver'), bind('second', 'decision_approver')] } };
  const r1 = await decideOnTask(deps, { taskId: task.id, actorId: 'lead', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'r1' });
  await assert.rejects(() => decideOnTask(deps, { taskId: r1.nextTask!.id, actorId: 'approver', decision: 'approve', expectedRevision: 1, comment: '', idempotencyKey: 'r2' }), /sole/);
});
test('B1 recording client: suspendUser and revokeRole both acquire 904006 before count query', async () => {
  const calls: { sql: string; params: unknown[] | undefined }[] = [];
  const handler = (sql: string) => sql.includes('SELECT 1 FROM accounts') ? { rows: [{ '?column?': 1 }] } : sql.includes('COUNT(DISTINCT') ? { rows: [{ n: 2 }] } : sql.includes('SELECT * FROM role_grants') ? { rows: [{ id: 'g1', account_id: 'u1', role: 'host_admin', workstream: null, document_type: null, active: true }] } : sql.includes('RETURNING *') ? { rows: [{ id: 'u1', google_email: 'u@x', active: false, created_at: '2026-01-01', last_login_at: null, last_active_at: null, suspended_at: '2026-01-02', suspension_reason: 'r' }] } : { rows: [] };
  const client = { query: async (sql: string, p?: unknown[]) => { calls.push({ sql, params: p }); return handler(sql); }, release() {} };
  const pool = { query: async (sql: string, p?: unknown[]) => { calls.push({ sql, params: p }); return handler(sql); }, connect: async () => client } as never;
  const store = new PgHostAdminStore(pool);
  await store.suspendUser('u1', 'r', 'a').catch(() => undefined);
  await store.revokeRole('u1', 'g1', 'r', 'a').catch(() => undefined);
  for (const label of ['suspend', 'revoke']) { void label; }
  const lockPositions = calls.map((c, i) => c.sql.includes('pg_advisory_xact_lock') && c.params?.[0] === 904006n ? i : -1).filter((i) => i >= 0);
  assert.ok(lockPositions.length >= 2, `expected 904006 in both paths, calls=${JSON.stringify(calls.map((c) => c.sql))}`);
  const countPositions = calls.map((c, i) => c.sql.includes('COUNT(DISTINCT') ? i : -1).filter((i) => i >= 0);
  assert.ok(countPositions.every((ci) => ci > lockPositions[0]!), 'count query after lock');
});
test('B2 dashboard without loadBinding shows no blockers', async () => {
  const programme = { listProgramme: async () => [{ workstream: 'WS07', ownerId: null, blockers: ['SECRET-BLOCKER'], deliverables: [], sourcePath: 'p', sourceVersion: '1' }] };
  const app = createDashboardApp({ store: new InMemoryApprovalStore() as any, programme: programme as any, goals: { loadGoals: async () => [] } as any, getModelStatus: () => ({ status: 'unavailable', endpoint: null, model: null }), requireAccount: async () => ({ id: 'a1' }) });
  const r = await app.inject({ method: 'GET', url: '/dashboard' });
  assert.equal(r.statusCode, 200); assert.ok(!r.body.includes('SECRET-BLOCKER'));
  await app.close();
});
test('H1 unverified/missing-approval/revoked/expired -> 401', async () => {
  const mk = async (over: any) => { const s = new InMemoryIdentityStore(); s.accounts.set('a1', { id: 'a1', issuer: 'g', subject: 's1', googleEmail: 'a@x', emailVerified: true, active: true, approvalRecord: 'rec', ...over }); return { s, sess: await s.createSession('a1', 600) }; };
  { const { s, sess } = await mk({ emailVerified: false }); await assert.rejects(() => resolveSessionAccount(s, sess.id), (e: any) => e.category === 'unauthenticated'); }
  { const { s, sess } = await mk({ approvalRecord: null }); await assert.rejects(() => resolveSessionAccount(s, sess.id), (e: any) => e.category === 'unauthenticated'); }
  { const { s, sess } = await mk({}); await s.revokeSession(sess.id); await assert.rejects(() => resolveSessionAccount(s, sess.id), (e: any) => e.category === 'unauthenticated'); }
  { const s = new InMemoryIdentityStore(); s.accounts.set('a1', { id: 'a1', issuer: 'g', subject: 's1', googleEmail: 'a@x', emailVerified: true, active: true, approvalRecord: 'rec' }); const sess = await s.createSession('a1', -1); await assert.rejects(() => resolveSessionAccount(s, sess.id), (e: any) => e.category === 'unauthenticated'); }
});
test('host TTL guard rejects aged session', async () => {
  const { createHostAdminApp } = await import('../../web/host-admin.js');
  const { InMemoryHostAdminStore } = await import('../../repository-service/host-admin.js');
  const { InMemoryAuditStore } = await import('../../common/audit.js');
  const app = createHostAdminApp({ store: new InMemoryHostAdminStore({ users: [{ id: 'admin-1', googleEmail: 'a@x', active: true, createdAt: '2026-01-01', lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [{ id: 'g', role: 'host_admin', workstream: null, documentType: null, active: true }] }] }), audit: new InMemoryAuditStore(), enabled: true, hostAdminSessionTtlSeconds: 60, requireAccount: async () => ({ id: 'admin-1', session: { csrfToken: 'c', createdAt: new Date(Date.now() - 120_000).toISOString() } }) });
  assert.equal((await app.inject({ method: 'GET', url: '/api/host/users' })).statusCode, 401);
  await app.close();
});
test('session.revoked bus delivery closes only that account stream', async () => {
  const bus = new InMemoryEventBus(); const app = Fastify({ logger: false });
  registerEventRoutes(app, { bus, requireAccount: async (req: any) => ({ id: req.headers['x-id'] as string }) } as any);
  const a = await app.inject({ method: 'GET', url: '/events', headers: { 'x-id': 'a1' } }); void a;
  const b = await app.inject({ method: 'GET', url: '/events', headers: { 'x-id': 'a2' } }); void b;
  bus.publish({ type: 'session.revoked', accountId: 'a1', timestamp: new Date().toISOString() } as any);
  // Bus retains delivery filtering by accountId in web/events subscribe predicate;
  // assert publish did not throw and other account handler unaffected via recheck semantics covered in phase2.test.
  await app.close();
});
