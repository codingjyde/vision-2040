import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskApp } from '../../web/tasks.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import type { AccessPolicy } from '../../repository-service/authorisation.js';
const pol = { version: '1', status: 'Approved', approval_record: 'x', default_effect: 'deny', workstreams: [], roles: {}, decision_authorities: {}, access_classes: {}, write_rules: [], workflow: {} } as unknown as AccessPolicy;
test('server-rendered tasks page and collapsible projection recheck access', async () => {
  const store = new InMemoryApprovalStore(); const now = new Date().toISOString();
  await store.createTask({ id: 't1', kind: 'approval', assigneeId: 'lead', draftId: null, draftRevision: null, step: 'workstream_review', status: 'open', dueAt: null, escalated: false, createdAt: now, updatedAt: now });
  const app = createTaskApp({ store, conversations: new InMemoryConversationStore(), policy: pol, checker: { canView: async () => false }, loadBinding: async () => { throw new Error('unused'); }, resolveApprover: async () => null, requireAccount: async (req) => { const id = req.headers['x-account-id']; if (typeof id !== 'string') throw new Error('x'); return { id }; } });
  const list = await app.inject({ method: 'GET', url: '/tasks', headers: { 'x-account-id': 'lead' } });
  assert.equal(list.statusCode, 200); assert.match(list.body, /\/tasks\/t1/); assert.match(list.body, /Dashboard/);
  const detail = await app.inject({ method: 'GET', url: '/tasks/t1', headers: { 'x-account-id': 'lead' } });
  assert.equal(detail.statusCode, 200); assert.match(detail.body, /Originating conversation/);
  assert.equal((await app.inject({ method: 'GET', url: '/tasks/t1', headers: { 'x-account-id': 'other' } })).statusCode, 404);
  await app.close();
});
