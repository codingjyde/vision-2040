import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardApp } from '../../web/dashboard.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { InMemoryDashboardStore, FixtureGoalsSource } from '../../repository-service/dashboard.js';
test('dashboard shows pending decisions first, fifteen unmeasured goals and model status', async () => {
  const store = new InMemoryApprovalStore(); const now = new Date().toISOString();
  await store.createTask({ id: 't1', kind: 'approval', assigneeId: 'lead', draftId: 'd1', draftRevision: 1, step: 'workstream_review', status: 'open', dueAt: null, escalated: false, createdAt: now, updatedAt: now });
  const app = createDashboardApp({ store, programme: new InMemoryDashboardStore(), goals: new FixtureGoalsSource(), getModelStatus: () => ({ status: 'available', endpoint: 'fixture://local', model: 'fixture-chat-1' }), requireAccount: async (req) => { const id = req.headers['x-account-id']; if (typeof id !== 'string') throw new Error('x'); return { id }; } });
  const res = await app.inject({ method: 'GET', url: '/dashboard', headers: { 'x-account-id': 'lead' } });
  assert.equal(res.statusCode, 200); assert.ok(res.body.indexOf('Pending decisions') < res.body.indexOf('Goals'));
  assert.equal((res.body.match(/Unmeasured/g) ?? []).length, 15); assert.match(res.body, /fixture-chat-1/);
  assert.equal((await app.inject({ method: 'GET', url: '/dashboard' })).statusCode, 401);
  await app.close();
});
