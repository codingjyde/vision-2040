import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { resolveSessionAccount } from '../../repository-service/identity.js';
import { InMemoryHostAdminStore, type HostUser } from '../../repository-service/host-admin.js';
import { filterResponsesForAccount } from '../../web/response-filter.js';
import { decideOnTask, InMemoryApprovalStore, type DecisionDraft } from '../../repository-service/approval.js';
import { loadConfig } from '../../common/config.js';
import { recheckEvent } from '../../web/events.js';
import type { AccessPolicy, ServerBinding } from '../../repository-service/authorisation.js';

function acct(id: string, over: Partial<HostUser> = {}): HostUser { return { id, googleEmail: `${id}@x.test`, active: true, createdAt: '2026-01-01', lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [], ...over }; }
const adminGrant = (id: string) => [{ id, role: 'host_admin', workstream: null, documentType: null, active: true }];

test('H1: suspended account with live session is rejected', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set('a1', { id: 'a1', issuer: 'g', subject: 's1', googleEmail: 'a@x.test', emailVerified: true, active: true, approvalRecord: 'rec' });
  const s = await store.createSession('a1', 600);
  store.accounts.set('a1', { ...store.accounts.get('a1')!, active: false });
  await assert.rejects(() => resolveSessionAccount(store, s.id), (e: any) => e.category === 'unauthenticated');
});

test('H3: suspending or revoking the last host_admin is rejected; with two admins allowed', async () => {
  const one = new InMemoryHostAdminStore({ users: [acct('a1', { roles: adminGrant('g1') }), acct('u1')] });
  await assert.rejects(() => one.suspendUser('a1', 'r', 'a1'), (e: any) => e.category === 'conflict');
  await assert.rejects(() => one.revokeRole('a1', 'g1', 'r', 'a1'), (e: any) => e.category === 'conflict');
  const two = new InMemoryHostAdminStore({ users: [acct('a1', { roles: adminGrant('g1') }), acct('a2', { roles: adminGrant('g2') })] });
  await two.suspendUser('a2', 'r', 'a1');
  assert.equal(two.users.get('a2')!.active, false);
});

test('H2: response with unreadable citation is withheld (metadata only)', async () => {
  const generation = { documents: new Map([['d1', { id: 'd1', title: 'T', classification: 'team', workstream: null, version: '1', status: 'Approved', path: 'p' }]]) } as any;
  const binding: ServerBinding = { accountId: 'a1', active: true, roles: [], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 };
  const out = await filterResponsesForAccount({ policy: {} as AccessPolicy, getGeneration: () => generation, canRead: () => false }, binding, generation, [{ id: 'r1', requestId: 'q1', conversationId: 'c1', text: 'SECRET', servingModel: 'm', citations: [{ documentId: 'd1' }], degraded: false, createdAt: '2026-01-01' }], async () => true);
  assert.equal((out[0] as any).text, null); assert.equal((out[0] as any).withheld, true);
  const out2 = await filterResponsesForAccount({ policy: {} as AccessPolicy, getGeneration: () => generation, canRead: () => true }, binding, generation, [{ id: 'r1', requestId: 'q1', conversationId: 'c1', text: 'OK', servingModel: 'm', citations: [{ documentId: 'd1' }], degraded: false, createdAt: '2026-01-01' }], async () => false);
  assert.equal(out2.length, 0); // uncommitted responses dropped
});

function draft(): DecisionDraft { return { id: 'd1', requesterId: 'req', editorId: 'ed', conversationId: 'c1', requestId: 'q1', workstream: 'governance', classification: 'team', documentType: 'decision', targetPath: 'x', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1', chain: 'first_release', state: 'pending_review', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: 'k', prNumber: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' }; }
function policy(): AccessPolicy { return { version: '1', status: 'Approved', approval_record: 'r', default_effect: 'deny', workstreams: [], roles: {}, decision_authorities: { first_release_decision_authority: { authority_record: 'auth-rec' } }, access_classes: {}, write_rules: [], workflow: {}, approval_chains: { first_release: [{ step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' }, { step: 'decision_approval', role: 'decision_approver', decision: 'approve' }] } } as any; }
const bindingFor = (id: string, role: string): ServerBinding => ({ accountId: id, active: true, roles: [{ role, workstream: 'governance', documentType: null }], workstreams: ['governance'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 });

test('H4: wrong role, stale revision and document-type mismatch are rejected atomically', async () => {
  const store = new InMemoryApprovalStore(); const d = draft(); await store.createDraft(d);
  await store.createTask({ id: 't1', kind: 'approval', assigneeId: 'lead1', draftId: 'd1', draftRevision: 1, step: 'workstream_review', status: 'open', dueAt: null, escalated: false, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
  const base = { store, policy: policy(), loadBinding: async (id: string) => bindingFor(id, 'editor'), resolveApprover: async () => 'approver1', bindingLookup: { listDecisionApprovers: async () => [bindingFor('approver1', 'decision_approver')] } };
  await assert.rejects(() => decideOnTask(base, { taskId: 't1', actorId: 'lead1', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'k1' }), (e: any) => e.category === 'forbidden');
  await assert.rejects(() => decideOnTask(base, { taskId: 't1', actorId: 'lead1', decision: 'recommend', expectedRevision: 99, comment: '', idempotencyKey: 'k2' }), (e: any) => e.category === 'stale_revision');
  const ok = { ...base, loadBinding: async (id: string) => bindingFor(id, 'workstream_lead') };
  await assert.rejects(() => decideOnTask(ok, { taskId: 't1', actorId: 'lead1', decision: 'recommend', expectedRevision: 1, comment: '', idempotencyKey: 'k3', documentType: 'other' }), (e: any) => e.category === 'validation');
  assert.equal(store.approvals.length, 0);
});

test('H7: host_admin config is explicit-only and TTL must be shorter than session TTL', () => {
  assert.equal(loadConfig({ MODE: 'web' }).hostAdminEnabled, false);
  assert.equal(loadConfig({ MODE: 'web', HOST_ADMIN_ENABLED: 'yes' }).hostAdminEnabled, false);
  assert.equal(loadConfig({ MODE: 'web', HOST_ADMIN_ENABLED: 'true' }).hostAdminSessionTtlSeconds, 900);
  assert.throws(() => loadConfig({ MODE: 'web', HOST_ADMIN_SESSION_TTL_SECONDS: '43200' }), (e: any) => e.category === 'validation');
});

test('H1: session.revoked is never forwarded as a normal event', async () => {
  assert.equal(await recheckEvent({ requireAccount: async () => ({ id: 'a1' }) } as any, 'a1', { type: 'session.revoked', accountId: 'a1', timestamp: '2026-01-01' } as any), false);
});
