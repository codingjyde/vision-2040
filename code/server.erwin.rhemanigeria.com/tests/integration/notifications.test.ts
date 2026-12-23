import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { InMemoryNotificationStore, sendUrgent, sendDailyDigest, escalateOverdue } from '../../worker/task-notifications.js';
import { FakeEmailSender } from '../../worker/zeptomail.js';
function deps() {
  const store = new InMemoryApprovalStore(); const notifications = new InMemoryNotificationStore(); const sender = new FakeEmailSender();
  return { store, notifications, sender, checker: { canReceive: async () => true, emailFor: async (id: string) => `${id}@example.invalid` } };
}
async function mkTask(store: InMemoryApprovalStore, assignee = 'lead') {
  const now = new Date().toISOString();
  return store.createTask({ id: 't1', kind: 'approval', assigneeId: assignee, draftId: 'd1', draftRevision: 1, step: 'workstream_review', status: 'open', dueAt: new Date(Date.now() - 86400000).toISOString(), escalated: false, createdAt: now, updatedAt: now });
}
test('urgent sends once per task, digest includes all outstanding, escalation once', async () => {
  const d = deps(); const task = await mkTask(d.store);
  assert.equal((await sendUrgent(d, task))?.status, 'sent');
  assert.equal((await sendUrgent(d, task))?.status, 'sent'); assert.equal(d.sender.sent.length, 1);
  await sendDailyDigest(d, 'lead', '2026-12-22'); assert.equal(d.sender.sent.length, 2); assert.match(d.sender.sent[1]!.body, /t1/);
  assert.equal((await escalateOverdue(d, task, 'owner'))?.kind, 'escalation');
  assert.equal((await escalateOverdue(d, task, 'owner'))?.status, 'sent'); assert.equal(d.sender.sent.filter((s) => s.subject.includes('escalation')).length, 1);
});
test('recipient recheck blocks send', async () => {
  const d = deps(); d.checker.canReceive = async () => false; const task = await mkTask(d.store);
  assert.equal((await sendUrgent(d, task))?.status, 'reconciled'); assert.equal(d.sender.sent.length, 0);
});
