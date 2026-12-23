import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecisionDraftApp } from '../../web/decision-drafts.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { FakeGitWrite } from '../../repository-service/decision-draft.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';
import { FeatureFlagService } from '../../repository-service/feature-flags.js';
const pol = {
  version: '1.0.0', status: 'Approved', approval_record: 'fixture-approval', default_effect: 'deny', workstreams: ['WS07'], roles: {},
  decision_authorities: { first_release_decision_authority: { max_active_accounts: 1, authority_record: 'corpus/decisions/0004-erwin-first-release-approval-authority.md' } },
  access_classes: { team: { read: [{ role: 'team_member', scope: 'team' }], write: [], approve: [] }, workstream: { read: [{ role: 'team_member', scope: 'workstream_membership' }], write: [{ role: 'workstream_contributor', scope: 'workstream_membership' }], approve: [] }, restricted: { read: [], write: [], approve: [] } },
  write_rules: [{ document_type: 'decision_record', classification: 'workstream', directory: 'corpus/programme/vision-2040/decisions', extension: '.md', draft_branch_required: true, allowed_source_classes: ['workstream', 'team'], approval_chain: 'workstream_decision' }],
  workflow: {}, approval_chains: { workstream_decision: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }] },
} as unknown as AccessPolicy;
const binding: ServerBinding = { accountId: 'author', active: true, roles: [{ role: 'workstream_contributor', workstream: 'WS07', documentType: null }], workstreams: ['WS07'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 };
function makeApp(enabled = true) {
  const store = new InMemoryApprovalStore(); const git = new FakeGitWrite();
  const featureFlags = new FeatureFlagService({ getFeatureFlag: async (k) => ({ key: k, enabled: k === 'decision_drafts', description: null, updatedAt: '', updatedByAccountId: null }), listFeatureFlags: async () => [] });
  const app = createDecisionDraftApp({ store, policy: pol, git, enabled, featureFlags, loadBinding: async () => binding, resolveApprover: async () => 'lead', conversationExists: async () => true, requestBelongs: async () => true, requireAccount: async (req) => { const id = req.headers['x-account-id']; if (typeof id !== 'string') throw new Error('x'); return { id }; } });
  return { app, store, git };
}
const payload = { requestId: 'r1', workstream: 'WS07', documentType: 'decision_record', title: 'Denied Then Allowed', content: '# D', sourceClasses: ['workstream'], sourceWorkstreams: ['WS07'], idempotencyKey: 'k1' };
test('draft creation is disabled by default flag and derives path/branch server-side', async () => {
  const off = makeApp(false);
  assert.equal((await off.app.inject({ method: 'POST', url: '/api/conversations/c1/decision-drafts', headers: { 'x-account-id': 'author' }, payload })).statusCode, 503);
  const { app, git } = makeApp(true);
  const res = await app.inject({ method: 'POST', url: '/api/conversations/c1/decision-drafts', headers: { 'x-account-id': 'author' }, payload });
  assert.equal(res.statusCode, 201);
  assert.equal(res.json().draft.targetPath, 'corpus/programme/vision-2040/decisions/denied-then-allowed.md');
  assert.equal(res.json().excludedFromRetrieval, true); assert.equal(git.branches.length, 1);
  const replay = await app.inject({ method: 'POST', url: '/api/conversations/c1/decision-drafts', headers: { 'x-account-id': 'author' }, payload });
  assert.equal(replay.json().draft.id, res.json().draft.id);
  await app.close();
});
test('disallowed source class is held with forbidden', async () => {
  const { app } = makeApp(true);
  const res = await app.inject({ method: 'POST', url: '/api/conversations/c1/decision-drafts', headers: { 'x-account-id': 'author' }, payload: { ...payload, sourceClasses: ['restricted'] } });
  assert.equal(res.statusCode, 403); await app.close();
});
