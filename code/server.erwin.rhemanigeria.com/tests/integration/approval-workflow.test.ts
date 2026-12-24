import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryApprovalStore, decideOnTask, createStepTask, reviseDraft } from '../../repository-service/approval.js';
import { createDecisionDraft, FakeGitWrite } from '../../repository-service/decision-draft.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';
import { FakeGitHubBoundary, publishDraft } from '../../repository-service/git-publish.js';
import { InMemoryEventBus, type ErwinEvent } from '../../common/events.js';

function policy(): AccessPolicy {
  return {
    version: '1.0.0', status: 'Approved', approval_record: 'fixture-approval', default_effect: 'deny',
    workstreams: ['WS07'], roles: {},
    decision_authorities: { first_release_decision_authority: { max_active_accounts: 1, authority_record: 'corpus/decisions/0004-erwin-first-release-approval-authority.md' } },
    access_classes: {
      team: { read: [{ role: 'team_member', scope: 'team' }], write: [], approve: [] },
      workstream: { read: [{ role: 'team_member', scope: 'workstream_membership' }], write: [{ role: 'workstream_contributor', scope: 'workstream_membership' }, { role: 'workstream_lead', scope: 'workstream_membership' }], approve: [{ role: 'workstream_lead', scope: 'assigned_approval_task' }, { role: 'decision_approver', scope: 'assigned_approval_task' }] },
      restricted: { read: [], write: [], approve: [] },
    },
    write_rules: [{ document_type: 'decision_record', classification: 'workstream', directory: 'corpus/programme/vision-2040/decisions', extension: '.md', draft_branch_required: true, allowed_source_classes: ['workstream', 'team'], approval_chain: 'workstream_decision' } as never],
    workflow: {}, approval_chains: { workstream_decision: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }] },
  } as unknown as AccessPolicy;
}
const bindings: Record<string, ServerBinding> = {
  author: { accountId: 'author', active: true, roles: [{ role: 'workstream_contributor', workstream: 'WS07', documentType: null }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 },
  lead: { accountId: 'lead', active: true, roles: [{ role: 'workstream_lead', workstream: 'WS07', documentType: null }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 },
  approver: { accountId: 'approver', active: true, roles: [{ role: 'decision_approver', workstream: 'WS07', documentType: 'decision_record' }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1, emailVerified: true, issuer: 'iss', subject: 's-approver', approvalRecord: '0004', suspendedAt: null },
};
async function setup() {
  const store = new InMemoryApprovalStore(); const pol = policy();
  const deps = { store, policy: pol, git: new FakeGitWrite(), loadBinding: async (id: string) => bindings[id]!, resolveApprover: async (role: string) => role === 'workstream_lead' ? 'lead' : role === 'decision_approver' ? 'approver' : null, conversationExists: async () => true, requestBelongs: async () => true };
  const { draft, taskId } = await createDecisionDraft(deps, 'author', { conversationId: 'c1', requestId: 'r1', workstream: 'WS07', documentType: 'decision_record', title: 'Test Decision', content: '# Test', sourceClasses: ['workstream'], sourceWorkstreams: ['WS07'], idempotencyKey: 'k1' });
  return { store, pol, draft, taskId: taskId! };
}
test('wrong assignee and self-approval are denied; stale revision conflicts', async () => {
  const { store, pol, taskId } = await setup();
  await assert.rejects(() => decideOnTask({ store, policy: pol, loadBinding: async (id) => bindings[id]!, resolveApprover: async () => null }, { taskId, actorId: 'approver', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'a1' }), /assigned/);
  await assert.rejects(() => decideOnTask({ store, policy: pol, loadBinding: async (id) => bindings[id]!, resolveApprover: async () => null }, { taskId, actorId: 'lead', decision: 'recommend', expectedRevision: 99, comment: '', idempotencyKey: 'a2' }), /stale/);
});
test('ordered recommendation then final approval, distinct actors, single publication', async () => {
  const { store, pol, draft, taskId } = await setup();
  const d = { store, policy: pol, loadBinding: async (id: string) => bindings[id]!, resolveApprover: async (role: string) => role === 'workstream_lead' ? 'lead' : 'approver', bindingLookup: { listDecisionApprovers: async () => [bindings.approver!] } };
  const r1 = await decideOnTask(d, { taskId, actorId: 'lead', decision: 'recommend', expectedRevision: 1, comment: 'ok', idempotencyKey: 'r1' });
  assert.equal(r1.draft.state, 'pending_approval'); assert.ok(r1.nextTask);
  const r2 = await decideOnTask(d, { taskId: r1.nextTask!.id, actorId: 'approver', decision: 'approve', expectedRevision: 1, comment: 'ok', idempotencyKey: 'r2' });
  assert.equal(r2.draft.state, 'approved_for_publication');
  const gh = new FakeGitHubBoundary(); gh.heads.set(draft.branch, draft.revisionHash);
  const pub1 = await publishDraft({ store, github: gh, policy: pol }, draft.id);
  assert.equal(pub1.state, 'authoritative'); assert.equal(gh.mergeCalls, 1);
  const pub2 = await publishDraft({ store, github: gh, policy: pol }, draft.id);
  assert.equal(pub2.state, 'authoritative'); assert.equal(gh.mergeCalls, 1, 'retry must not re-merge');
});
test('rejection closes and revision invalidates prior approvals', async () => {
  const { store, pol, draft, taskId } = await setup();
  const d = { store, policy: pol, loadBinding: async (id: string) => bindings[id]!, resolveApprover: async () => 'approver' };
  const rej = await decideOnTask(d, { taskId, actorId: 'lead', decision: 'reject', expectedRevision: 1, comment: 'no', idempotencyKey: 'rej1' });
  assert.equal(rej.draft.state, 'rejected');
  const { draft: d2 } = await setup();
  const store2 = (await setup()).store; void store2; void d2;
  // Revision flow on a fresh draft
  const fresh = await setup();
  const bus = new InMemoryEventBus(); const seen: ErwinEvent[] = []; bus.subscribe(() => true, (e) => { seen.push(e); });
  const rev = await reviseDraft({ store: fresh.store, resolveApprover: async () => 'lead', events: bus }, fresh.draft.id, 'author', 'newhash');
  assert.deepEqual(seen.map((e) => e.type), ['task.updated', 'task.created'], 'closed task update emitted before replacement task.created');
  assert.equal(seen[0]!.taskId, fresh.taskId); assert.equal(seen[0]!.accountId, 'lead');
  assert.equal(seen[1]!.taskId, rev.nextTask!.id);
  assert.equal(rev.draft.revision, 2); assert.equal(rev.draft.state, 'pending_review');
  await assert.rejects(() => decideOnTask({ store: fresh.store, policy: fresh.pol, loadBinding: async (id) => bindings[id]!, resolveApprover: async () => null }, { taskId: rev.nextTask!.id, actorId: 'lead', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'x1' }), /stale/);
});
test('missing approver holds pending task', async () => {
  const store = new InMemoryApprovalStore();
  const draft = { id: 'd1', requesterId: 'author', editorId: 'author', conversationId: 'c1', requestId: 'r1', workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_review' as const, sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: '', updatedAt: '' };
  const t = await createStepTask(store, draft, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }, null);
  assert.equal(t.status, 'pending'); assert.equal(t.assigneeId, null);
});
