import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FeatureFlagService, FailClosedFeatureFlagService } from '../../repository-service/feature-flags.js';
import { assertNotMaintenance, requireDecisionDraftsEnabled } from '../../repository-service/maintenance.js';
import { AppError } from '../../common/errors.js';
import { inviteByEmail } from '../../repository-service/provision-account.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { GitReadBoundary } from '../../repository-service/git-read.js';
import { InMemoryAuditStore } from '../../common/audit.js';
import { PgAuditStore } from '../../common/audit.js';
import { LOCK_ORDER } from '../../common/lock-order.js';

const flags = (map: Record<string, boolean>, fail = false) => new FeatureFlagService({
  getFeatureFlag: async (k: string) => fail ? Promise.reject(new Error('db down')) : (k in map ? { key: k, enabled: map[k]!, description: null, updatedAt: '', updatedByAccountId: null } : null),
  listFeatureFlags: async () => [],
});

test('Phase B R3: decision drafts require config AND strict flag; flag failure fails closed', async () => {
  await assert.rejects(requireDecisionDraftsEnabled({ enabled: true, featureFlags: flags({ decision_drafts: true }, true) }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  await assert.rejects(requireDecisionDraftsEnabled({ enabled: true, featureFlags: flags({ decision_drafts: false }) }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  await assert.rejects(requireDecisionDraftsEnabled({ enabled: false, featureFlags: flags({ decision_drafts: true }) }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  await requireDecisionDraftsEnabled({ enabled: true, featureFlags: flags({ decision_drafts: true }) });
  await assert.rejects(requireDecisionDraftsEnabled({ enabled: true }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
});

test('Phase B R3: maintenance lookup failure / missing service in production fails closed', async () => {
  await assert.rejects(assertNotMaintenance({ featureFlags: flags({ maintenance_mode: false }, true) }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  await assert.rejects(assertNotMaintenance({ featureFlags: flags({ maintenance_mode: true }) }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  await assert.rejects(assertNotMaintenance({ production: true }), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  await assertNotMaintenance({ featureFlags: flags({ maintenance_mode: false }) });
  assert.equal(await new FailClosedFeatureFlagService().isEnabled('maintenance_mode'), true);
});

test('Phase B H6/M1: invite writes history rows and memberships in the same flow', async () => {
  const store = new InMemoryIdentityStore();
  await inviteByEmail(store, { googleEmail: 'new@example.org', workstreams: ['WS01', 'WS02'], roles: [{ role: 'workstream_contributor', workstream: 'WS01' }, { role: 'team_member', workstream: null }], reason: 'pilot', invitedBy: 'admin-1' });
  assert.equal(store.roleGrantHistory.length, 2);
  assert.ok(store.roleGrantHistory.every((h) => h.action === 'granted' && h.changedByAccountId === 'admin-1'));
  assert.deepEqual(store.memberships.map((m) => m.workstream).sort(), ['WS01', 'WS02']);
});

test('Phase B H6/M1: Git read audit failure fails closed in production, logs otherwise', async () => {
  const runner = { run: async () => ({ stdout: 'blob' }) };
  const badAudit = { append: async () => { throw new Error('audit down'); }, list: async () => [] };
  await assert.rejects(new GitReadBoundary(runner, '/repo', badAudit as never, true).readBlob('a'.repeat(40), 'docs/x.md', null, 'c1'), (e: unknown) => e instanceof AppError && e.category === 'unavailable');
  assert.equal(await new GitReadBoundary(runner, '/repo', badAudit as never, false).readBlob('a'.repeat(40), 'docs/x.md', null, 'c1'), 'blob');
});

test('Phase B R9/M7: audit cursor preserves microsecond precision from SQL text', async () => {
  const row = { id: 'a2', actor_account_id: null, actor_kind: 'system', action: 'a', subject_type: 't', subject_id: 's', workstream: null, correlation_id: 'c', detail_hash: null, created_at_text: '2026-01-02T00:00:00.123456Z' };
  const pool = { query: async () => ({ rows: [row, row] }) };
  const store = new PgAuditStore(pool as never);
  const page = await store.listFiltered({ limit: 1 });
  assert.equal(page.nextCursor, '2026-01-02T00:00:00.123456Z|a2');
  assert.equal(page.events[0]!.createdAt, '2026-01-02T00:00:00.123456Z');
});

test('Phase B R4: lock order is global, approver, session, draft', () => {
  assert.deepEqual(LOCK_ORDER, ['host_admin_global', 'approver', 'session', 'draft']);
});
