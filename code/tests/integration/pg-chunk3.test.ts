import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../common/database.js';
import { PgApprovalStore } from '../../repository-service/approval.js';
import { PgNotificationStore } from '../../worker/task-notifications.js';
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL not set; integration tests skipped' : false;
test('PgApprovalStore + PgNotificationStore round-trip with timestamptz', { skip }, async () => {
  const pool = createPool(url!);
  const stamp = Date.now();
  try {
    // Seed real parents: decision_drafts FKs to accounts (requester/editor),
    // conversations and requests; notifications FK to accounts (recipient).
    const requesterId = `pg-chunk3-requester-${stamp}`;
    const editorId = `pg-chunk3-editor-${stamp}`;
    await pool!.query("INSERT INTO accounts (id, issuer, subject, google_email, email_verified, active) VALUES ($1, 'https://accounts.google.com', $2, $3, true, true), ($4, 'https://accounts.google.com', $5, $6, true, true)", [requesterId, `pg-chunk3-requester-${stamp}`, `requester-${stamp}@example.invalid`, editorId, `pg-chunk3-editor-${stamp}`, `editor-${stamp}@example.invalid`]);
    const conversationId = `pg-chunk3-conv-${stamp}`;
    await pool!.query('INSERT INTO conversations (id, owner_id, title) VALUES ($1, $2, $3)', [conversationId, requesterId, 'pg-chunk3']);
    const requestId = `pg-chunk3-request-${stamp}`;
    await pool!.query('INSERT INTO requests (id, conversation_id, idempotency_key, text) VALUES ($1, $2, $3, $4)', [requestId, conversationId, `idem-${stamp}`, 'pg-chunk3']);
    const store = new PgApprovalStore(pool!);
    const now = new Date().toISOString();
    const draft = await store.createDraft({ id: `pgd-${stamp}`, requesterId, editorId, conversationId, requestId, workstream: 'WS07', classification: 'workstream', documentType: 'decision_record', targetPath: 'x.md', branch: 'b', revision: 1, revisionHash: 'h', policyVersion: '1.0.0', chain: 'workstream_decision', state: 'pending_review', sourceClasses: [], mixedSourceFlag: false, idempotencyKey: `k-${stamp}`, prNumber: null, createdAt: now, updatedAt: now });
    assert.ok(draft.id);
    assert.equal(draft.requesterId, requesterId);
    assert.equal(draft.conversationId, conversationId);
    const ns = new PgNotificationStore(pool!);
    const n = await ns.claim(`pg-test-${stamp}`, { id: `n-${stamp}`, uniqueKey: `pg-test-${stamp}`, kind: 'test', recipientId: requesterId, taskId: null, status: 'sent', receipt: 'r1', payload: {}, createdAt: now, updatedAt: now });
    assert.equal(n.status, 'sent');
    assert.equal(n.recipientId, requesterId);
  } finally { await pool!.end(); }
});
