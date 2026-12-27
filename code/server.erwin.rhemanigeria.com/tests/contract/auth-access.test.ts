// Contract tests (T006): synthetic bindings against a synthetic APPROVED
// policy copy (the live policy is Proposed, so it must fail closed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
function repoRoot(): string { let d = dirname(fileURLToPath(import.meta.url)); while (d !== dirname(d)) { if (existsSync(join(d, 'corpus', 'governance', 'erwin-access-policy.json'))) return d; d = dirname(d); } throw new Error('repo root not found'); }
import { compileAbility, requireAbility, asSubject, loadPolicy, type AccessPolicy, type ServerBinding } from '../../repository-service/authorisation.js';
import { provisionAccount } from '../../repository-service/provision-account.js';
import { authenticateClaims, isSessionValid } from '../../repository-service/identity.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { enqueueJob, claimJob, completeJob, InMemoryJobStore } from '../../worker/jobs.js';
import { loadConfig } from '../../common/config.js';
import { parseMode } from '../../common/mode.js';
import { AppError } from '../../common/errors.js';

const APPROVED: AccessPolicy = {
  version: '1.0.0', status: 'Approved', approval_record: 'corpus/decisions/0004-erwin-first-release-approval-authority.md',
  default_effect: 'deny', workstreams: ['WS01', 'WS02', 'WS03'],
  roles: { team_member: { scope: 'team' }, workstream_contributor: { scope: 'workstream' }, workstream_lead: { scope: 'workstream' }, decision_approver: { scope: 'workstream_and_document_type' } },
  decision_authorities: { first_release_decision_authority: { max_active_accounts: 1 } },
  access_classes: {
    team: { read: [{ role: 'team_member', scope: 'team' }], write: [], approve: [] },
    workstream: {
      read: [{ role: 'team_member', scope: 'workstream_membership' }, { role: 'decision_approver', scope: 'assigned_approval_task' }],
      write: [{ role: 'workstream_contributor', scope: 'workstream_membership' }, { role: 'workstream_lead', scope: 'workstream_membership' }],
      approve: [{ role: 'workstream_lead', scope: 'assigned_approval_task' }, { role: 'decision_approver', scope: 'assigned_approval_task' }],
    },
    restricted: { read: [{ role: 'team_member', scope: 'named_document_grant' }], write: [], approve: [] },
  },
  write_rules: [{ document_type: 'decision_record', classification: 'workstream', directory: 'corpus/programme/vision-2040/decisions', extension: '.md', draft_branch_required: true }],
  workflow: {},
};

const binding = (over: Partial<ServerBinding> = {}): ServerBinding => ({
  accountId: 'acct-1', active: true,
  roles: [{ role: 'team_member', workstream: null, documentType: null }],
  workstreams: ['WS01'], documentReadGrants: [],
  roleVersion: 1, currentRoleVersion: 1, ...over,
});

test('live policy is Approved and unapproved policies fail closed', async () => {
  const policy = await loadPolicy(join(repoRoot(), 'corpus', 'governance', 'erwin-access-policy.json'));
  assert.equal(policy.status, 'Approved');
  assert.ok(policy.approval_record);
  assert.doesNotThrow(() => compileAbility(policy, binding()));
  assert.throws(
    () => compileAbility({ ...policy, status: 'Proposed', approval_record: null }, binding()),
    (e: unknown) => e instanceof AppError && e.category === 'unavailable',
  );
});

test('team_member reads team class, not workstream of another workstream', () => {
  const ab = compileAbility(APPROVED, binding());
  assert.equal(ab.can('read', asSubject({ classification: 'team', workstream: null, path: 'x.md' })), true);
  assert.equal(ab.can('read', asSubject({ classification: 'workstream', workstream: 'WS02', path: 'x.md' })), false);
  assert.equal(ab.can('write', asSubject({ classification: 'workstream', workstream: 'WS01', path: 'x.md' })), false);
});

test('contributor writes own workstream only; restricted needs named grant', () => {
  const ab = compileAbility(APPROVED, binding({ roles: [{ role: 'team_member', workstream: null, documentType: null }, { role: 'workstream_contributor', workstream: 'WS01', documentType: null }], documentReadGrants: ['secret/plan.md'] }));
  // Write only via write_rules path gate, not arbitrary paths.
  assert.equal(ab.can('write', asSubject({ classification: 'workstream', workstream: 'WS01', path: 'corpus/programme/vision-2040/decisions/d.md' })), true);
  assert.equal(ab.can('write', asSubject({ classification: 'workstream', workstream: 'WS01', path: 'x.md' })), false);
  assert.equal(ab.can('write', asSubject({ classification: 'workstream', workstream: 'WS02', path: 'corpus/programme/vision-2040/decisions/d.md' })), false);
  assert.equal(ab.can('read', asSubject({ classification: 'restricted', workstream: null, path: 'secret/plan.md' })), true);
  assert.equal(ab.can('read', asSubject({ classification: 'restricted', workstream: null, path: 'secret/other.md' })), false);
});

test('decision_approver approves only assigned tasks; stale roles fail closed', () => {
  const ab = compileAbility(APPROVED, binding({ roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: 'decision_record' }] }), { assignedTaskWorkstreams: ['WS01'] });
  assert.equal(ab.can('approve', asSubject({ classification: 'workstream', workstream: 'WS01', path: 'x.md' })), true);
  assert.equal(ab.can('approve', asSubject({ classification: 'workstream', workstream: 'WS02', path: 'x.md' })), false);
  assert.throws(() => compileAbility(APPROVED, binding({ roleVersion: 1, currentRoleVersion: 2 })), (e: unknown) => e instanceof AppError && e.category === 'forbidden');
  assert.throws(() => requireAbility(ab, 'approve', asSubject({ classification: 'workstream', workstream: 'WS02', path: 'x.md' })), AppError);
});

test('unprovisioned verified Google user is rejected, not auto-created', async () => {
  const store = new InMemoryIdentityStore();
  await assert.rejects(authenticateClaims(store, { issuer: 'https://accounts.google.com', subject: 's1', email: 'a@x', emailVerified: true }), (e: unknown) => e instanceof AppError && e.category === 'unauthenticated');
  assert.equal(store.accounts.size, 0);
});

test('final authority: at most one active binding (Decision 0004)', async () => {
  const store = new InMemoryIdentityStore();
  const base = { issuer: 'https://accounts.google.com', googleEmail: 'lead@x', approvalRecord: '0004' };
  await provisionAccount(store, { ...base, subject: 's1', workstreams: ['WS01'], roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: 'decision_record' }] }, 'admin');
  await assert.rejects(provisionAccount(store, { ...base, subject: 's2', workstreams: ['WS02'], roles: [{ role: 'decision_approver', workstream: 'WS02', documentType: 'decision_record' }] }, 'admin'), (e: unknown) => e instanceof AppError && e.category === 'conflict');
});

test('session expiry and revocation', async () => {
  const store = new InMemoryIdentityStore();
  const s = await store.createSession('acct-1', 60);
  assert.equal(isSessionValid(s), true);
  assert.equal(isSessionValid({ ...s, expiresAt: new Date(Date.now() - 1000).toISOString() }), false);
  await store.revokeSession(s.id);
  assert.equal(isSessionValid(await store.findSession(s.id)), false);
});

test('jobs: idempotent enqueue, claim, completion only against active claim', async () => {
  const store = new InMemoryJobStore();
  const a = await enqueueJob(store, 'index', 'op-1', {}, 'corr-1');
  const b = await enqueueJob(store, 'index', 'op-1', {}, 'corr-1');
  assert.equal(a.id, b.id);
  const claimed = await claimJob(store, 'worker-1');
  assert.ok(claimed?.attemptToken);
  await assert.rejects(completeJob(store, claimed!.id, 'wrong-token'), AppError);
  await completeJob(store, claimed!.id, claimed!.attemptToken!);
  assert.equal(store.jobs[0]!.status, 'completed');
});

test('config rejects fixture mode in production; mode parsing', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), AppError);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', PUBLIC_BASE_URL: 'ftp://x' }), AppError);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', FIXTURE_MODE: 'true', DATABASE_URL: 'postgres://x', GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GIT_REMOTE: 'https://example.invalid/repo.git', PUBLIC_BASE_URL: 'https://x.example' }), AppError);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', PUBLIC_BASE_URL: 'https://x.example' }), AppError);
  assert.equal(loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GIT_REMOTE: 'https://example.invalid/repo.git', PUBLIC_BASE_URL: 'https://x.example' }).mode, 'all');
  assert.throws(() => loadConfig({ MODE: 'bogus' }), AppError);
  assert.equal(parseMode(undefined), 'all');
  assert.throws(() => parseMode('bogus'));
});

test('approver: one account holds nine workstream grants; second account denied', async () => {
  const store = new InMemoryIdentityStore();
  const nine = ['WS01','WS02','WS03','WS04','WS05','WS06','WS07','WS08','WS09'].map((ws) => ({ role: 'decision_approver', workstream: ws, documentType: 'decision_record' }));
  const acct = await provisionAccount(store, { issuer: 'https://accounts.google.com', subject: 'approver', googleEmail: 'a@x', workstreams: nine.map((r) => r.workstream!), roles: nine, approvalRecord: '0004', emailVerified: true }, 'admin');
  assert.equal(store.grants.filter((g) => g.accountId === acct.id && g.role === 'decision_approver').length, 9);
  await assert.rejects(provisionAccount(store, { issuer: 'https://accounts.google.com', subject: 'second', googleEmail: 'b@x', workstreams: ['WS01'], roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: 'decision_record' }], approvalRecord: '0004' }, 'admin'), (e: unknown) => e instanceof AppError && e.category === 'conflict');
});

test('contributor granted only WS02 denied write in WS03', () => {
  const ab = compileAbility(APPROVED, binding({ roles: [{ role: 'workstream_contributor', workstream: 'WS02', documentType: null }], workstreams: ['WS01', 'WS02', 'WS03'] }));
  assert.equal(ab.can('write', asSubject({ classification: 'workstream', workstream: 'WS02', path: 'corpus/programme/vision-2040/decisions/d.md' })), true);
  assert.equal(ab.can('write', asSubject({ classification: 'workstream', workstream: 'WS03', path: 'corpus/programme/vision-2040/decisions/d.md' })), false);
});

test('live policy file is readable JSON with deny default', async () => {
  const raw = await readFile(join(repoRoot(), 'corpus', 'governance', 'erwin-access-policy.json'), 'utf8');
  assert.equal((JSON.parse(raw) as AccessPolicy).default_effect, 'deny');
});
