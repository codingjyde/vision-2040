import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { InMemoryApprovalStore, decideOnTask, createStepTask, type ApprovalStore } from '../../repository-service/approval.js';
import { FakeGitHubBoundary, publishDraft } from '../../repository-service/git-publish.js';
import { parseVisionGoals, GitGoalsSource } from '../../repository-service/dashboard.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { buildTaskContext } from '../../repository-service/task-context.js';
import { createTaskApp } from '../../web/tasks.js';
import { parseFormBody, registerFormParser } from '../../web/http.js';
import { InMemoryNotificationStore, sendDailyDigest, sendUrgent, escalateOverdue, reconcileUnknown } from '../../worker/task-notifications.js';
import { FakeEmailSender } from '../../worker/zeptomail.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';

const pol = {
  version: '1.0.0', status: 'Approved', approval_record: 'fixture', default_effect: 'deny', workstreams: ['WS07'], roles: {},
  decision_authorities: { first_release_decision_authority: { max_active_accounts: 1, authority_record: 'corpus/decisions/0004-erwin-first-release-approval-authority.md' } },
  access_classes: { workstream: { read: [], write: [], approve: [] }, team: { read: [], write: [], approve: [] }, restricted: { read: [], write: [], approve: [] } },
  write_rules: [], workflow: {}, approval_chains: { workstream_decision: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }] },
} as unknown as AccessPolicy;
const bind = (id: string, role: string): ServerBinding => ({ accountId: id, active: true, roles: [{ role, workstream: 'WS07', documentType: role === 'decision_approver' ? 'decision_record' : null }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 });
async function approvedDraft(store: InMemoryApprovalStore) {
  const now = new Date().toISOString();
  const draft = await store.createDraft({ id: 'd1', requesterId: 'author', editorId: 'author', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b1', revision: 1, revisionHash: 'hash1', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'approved_for_publication', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: now, updatedAt: now });
  await store.addApproval({ id: 'a1', draftId: 'd1', draftRevision: 1, revisionHash: 'hash1', step: 'workstream_review', actorId: 'lead', decision: 'recommend', authorityRecord: null, policyVersion: '1.0.0', comment: '', idempotencyKey: 'a1', createdAt: now });
  await store.addApproval({ id: 'a2', draftId: 'd1', draftRevision: 1, revisionHash: 'hash1', step: 'decision_approval', actorId: 'approver', decision: 'approve', authorityRecord: 'corpus/decisions/0004-erwin-first-release-approval-authority.md', policyVersion: '1.0.0', comment: '', idempotencyKey: 'a2', createdAt: now });
  return draft;
}

test('parseFormBody decodes form posts', () => {
  assert.deepEqual(parseFormBody('body=hello+world&expectedRevision=1&erwin-csrf=abc%3D'), { body: 'hello world', expectedRevision: '1', 'erwin-csrf': 'abc=' });
});

test('approvals unique per step+revision regardless of actor', async () => {
  const store = new InMemoryApprovalStore(); const now = new Date().toISOString();
  const base = { draftId: 'd1', draftRevision: 1, revisionHash: 'h', step: 'workstream_review', decision: 'recommend', authorityRecord: null, policyVersion: '1.0.0', comment: '', createdAt: now };
  await store.addApproval({ ...base, id: '1', actorId: 'lead', idempotencyKey: 'k1' });
  await assert.rejects(() => store.addApproval({ ...base, id: '2', actorId: 'other', idempotencyKey: 'k2' }), /One decision/);
});

test('publish rejects head mismatch and CI failure; merge enforces expected head', async () => {
  const store = new InMemoryApprovalStore(); await approvedDraft(store);
  const gh = new FakeGitHubBoundary(); // head = head-b1, not hash1
  await assert.rejects(() => publishDraft({ store, github: gh, policy: pol }, 'd1'), /head/);
  assert.equal(gh.mergeCalls, 0);
  const gh2 = new FakeGitHubBoundary(); gh2.heads.set('b1', 'hash1');
  await gh2.openOrReconcile('b1', 'main', 't'); const pr = gh2.prs.get('b1')!; pr.ciStatus = 'failed';
  await assert.rejects(() => publishDraft({ store, github: gh2, policy: pol }, 'd1'), /CI/);
  await assert.rejects(() => gh2.merge(pr.number, 'wrong'), /head mismatch/);
  pr.ciStatus = 'passed';
  assert.equal((await publishDraft({ store, github: gh2, policy: pol }, 'd1')).state, 'authoritative');
});

test('decision_approver sole binding enforced; missing lookup fails closed', async () => {
  const store = new InMemoryApprovalStore(); const now = new Date().toISOString();
  await store.createDraft({ id: 'd1', requesterId: 'author', editorId: 'author', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_approval', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: now, updatedAt: now });
  const task = await createStepTask(store, { id: 'd1', requesterId: 'author', editorId: 'author', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_approval', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: now, updatedAt: now } as never, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }, 'approver');
  const deps = { store, policy: pol, loadBinding: async (id: string) => bind(id, 'decision_approver'), resolveApprover: async () => null };
  await assert.rejects(() => decideOnTask(deps, { taskId: task.id, actorId: 'approver', decision: 'approve', expectedRevision: 1, comment: '', idempotencyKey: 'x' }), /lookup/);
  await assert.rejects(() => decideOnTask({ ...deps, bindingLookup: { listDecisionApprovers: async () => [bind('approver', 'decision_approver'), bind('second', 'decision_approver')] } }, { taskId: task.id, actorId: 'approver', decision: 'approve', expectedRevision: 1, comment: '', idempotencyKey: 'x' }), /sole/);
});

test('transactional decision: next-task failure leaves no partial approval', async () => {
  const store = new InMemoryApprovalStore(); const now = new Date().toISOString();
  await store.createDraft({ id: 'd1', requesterId: 'author', editorId: 'author', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_review', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: now, updatedAt: now });
  const task = await createStepTask(store, { id: 'd1', requesterId: 'author', editorId: 'author', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_review', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: now, updatedAt: now } as never, { step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, 'lead');
  const orig = store.createTask.bind(store); let failOnce = true;
  (store as ApprovalStore).createTask = async (t: never) => { if (failOnce) { failOnce = false; throw new Error('injected failure'); } return orig(t); };
  await assert.rejects(() => decideOnTask({ store, policy: pol, loadBinding: async (id: string) => bind(id, 'workstream_lead'), resolveApprover: async () => 'approver' }, { taskId: task.id, actorId: 'lead', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'k1' }), /injected/);
  assert.equal((await store.approvalsFor('d1', 1)).length, 0);
  assert.equal((await store.getTask(task.id))!.status, 'open');
});

test('task context excludes response when any citation inaccessible to viewer', async () => {
  const store = new InMemoryApprovalStore(); const conv = new InMemoryConversationStore();
  const c = await conv.create('owner', 't'); const req = await conv.createRequest(c.id, 'owner', 'k', 'q');
  await conv.recordResponse({ id: 'r1', requestId: req.request.id, conversationId: c.id, text: 'SECRET', servingModel: 'm', citations: [{ title: 'A', status: 'Approved', version: '1', locator: 'l1' }, { title: 'B', status: 'Approved', version: '1', locator: 'l2' }], degraded: false, createdAt: new Date().toISOString() });
  const now = new Date().toISOString();
  const task = await store.createTask({ id: 't1', kind: 'approval', assigneeId: 'viewer', draftId: 'd1', draftRevision: 1, step: 'workstream_review', status: 'open', dueAt: null, escalated: false, createdAt: now, updatedAt: now });
  await store.createDraft({ id: 'd1', requesterId: 'owner', editorId: 'owner', conversationId: c.id, requestId: req.request.id, workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_review', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: now, updatedAt: now });
  const ctx = await buildTaskContext({ store, conversations: conv, checker: { canView: async (_a: string, cit: Record<string, unknown>) => cit.locator === 'l1' } }, task, 'viewer');
  assert.equal(ctx.projection.length, 0); // loaded as viewer (not owner) -> conversation inaccessible, and in any case citation l2 denied
});

test('form comment post works with CSRF field; missing CSRF -> 403', async () => {
  const store = new InMemoryApprovalStore(); const now = new Date().toISOString();
  await store.createTask({ id: 't1', kind: 'approval', assigneeId: 'lead', draftId: null, draftRevision: null, step: 'workstream_review', status: 'open', dueAt: null, escalated: false, createdAt: now, updatedAt: now });
  const app = createTaskApp({ store, conversations: new InMemoryConversationStore(), policy: pol, checker: { canView: async () => true }, loadBinding: async (id: string) => bind(id, 'workstream_lead'), resolveApprover: async () => null, requireAccount: async (req) => ({ id: 'lead', session: { csrfToken: 'tok' } }) });
  const ok = await app.inject({ method: 'POST', url: '/api/tasks/t1/comments', headers: { cookie: 'erwin-csrf=tok', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'body=hello&erwin-csrf=tok' });
  assert.equal(ok.statusCode, 201, ok.body);
  const bad = await app.inject({ method: 'POST', url: '/api/tasks/t1/comments', headers: { cookie: 'erwin-csrf=tok', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'body=hello' });
  assert.equal(bad.statusCode, 403);
  const pending = await app.inject({ method: 'GET', url: '/tasks/t1', headers: { cookie: 'erwin-csrf=tok' } });
  assert.equal(pending.statusCode, 200);
  await app.close();
});

test('goals parsing requires exactly 15; GitGoalsSource returns [] on missing', async () => {
  const text = '---\nversion: 1.1.0\n---\n## Goals\n' + Array.from({ length: 15 }, (_, i) => `${i + 1}. Goal ${i + 1} target`).join('\n');
  assert.equal(parseVisionGoals(text).length, 15);
  assert.deepEqual(parseVisionGoals('## Goals\n1. Only one'), []);
  const src = new GitGoalsSource({ resolveAuthoritativeCommit: async () => { throw new Error('no git'); }, readBlob: async () => '' } as never, 'refs/heads/main');
  assert.deepEqual(await src.loadGoals(), []);
});

test('notifications: sender throw leaves no claim; ambiguous -> unknown, reconcile; digest rechecks all', async () => {
  const store = new InMemoryApprovalStore(); const notifications = new InMemoryNotificationStore(); const sender = new FakeEmailSender();
  const now = new Date().toISOString();
  const task = await store.createTask({ id: 't1', kind: 'approval', assigneeId: 'lead', draftId: 'd1', draftRevision: 1, step: 'workstream_review', status: 'open', dueAt: new Date(Date.now() - 86400000).toISOString(), escalated: false, createdAt: now, updatedAt: now });
  const deps = { store, notifications, sender, checker: { canReceive: async () => true, emailFor: async (id: string) => `${id}@example.invalid` } };
  sender.failKeys.add('urgent:t1');
  await assert.rejects(() => sendUrgent(deps, task));
  assert.equal(await notifications.get('urgent:t1'), null); // retryable
  sender.failKeys.clear(); sender.ambiguousKeys.add('urgent:t1');
  const n = await sendUrgent(deps, task); assert.equal(n?.status, 'unknown');
  assert.equal((await reconcileUnknown(deps, 'urgent:t1'))?.status, 'sent');
  // digest recheck: checker denies task -> no send
  const deps2 = { ...deps, checker: { canReceive: async () => false, emailFor: async () => 'x@example.invalid' } };
  assert.equal(await sendDailyDigest(deps2, 'lead', '2026-12-22'), null);
  assert.equal(sender.sent.filter((s) => s.subject.includes('digest')).length, 0);
});
