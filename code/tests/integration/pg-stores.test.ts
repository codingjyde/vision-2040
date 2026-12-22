import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../common/database.js';
import { AppError } from '../../common/errors.js';
import { PgIdentityStore } from '../../repository-service/pg-stores.js';
import { provisionAccount } from '../../repository-service/provision-account.js';
import { PgJobStore, enqueueJob, claimJob, completeJob, failJob } from '../../worker/jobs.js';
import { PgOutboxStore, writeOutbox, relayOutbox } from '../../worker/outbox.js';

const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL not set; integration tests skipped' : false;

test('PgIdentityStore: one approver account, nine grants; second approver denied', { skip }, async () => {
  const pool = createPool(url!);
  const store = new PgIdentityStore(pool!);
  const nine = ['WS01','WS02','WS03','WS04','WS05','WS06','WS07','WS08','WS09'].map((ws) => ({ role: 'decision_approver', workstream: ws, documentType: 'decision_record' }));
  const acct = await provisionAccount(store, { issuer: 'https://accounts.google.com', subject: 'pg-approver', googleEmail: 'a@x', workstreams: nine.map((r) => r.workstream!), roles: nine, approvalRecord: '0004', emailVerified: true }, 'admin');
  assert.ok(acct.id);
  await assert.rejects(provisionAccount(store, { issuer: 'https://accounts.google.com', subject: 'pg-second', googleEmail: 'b@x', workstreams: ['WS01'], roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: 'decision_record' }], approvalRecord: '0004' }, 'admin'), (e: unknown) => e instanceof AppError && e.category === 'conflict');
  // Rejected provisioning must leave no partial account behind.
  assert.equal(await store.findByIssuerSubject('https://accounts.google.com', 'pg-second'), null);
  assert.equal(await store.countActiveDecisionApprovers(), 1);
  await pool!.end();
});

test('PgJobStore: lease claim, retry then terminal, expired lease rejected', { skip }, async () => {
  const pool = createPool(url!);
  const store = new PgJobStore(pool!);
  await enqueueJob(store, 'index', 'pg-op-1', {}, 'corr', 2);
  const c = await claimJob(store, 'w1', 1);
  assert.ok(c);
  await new Promise((r) => setTimeout(r, 1100));
  await assert.rejects(completeJob(store, c!.id, c!.attemptToken!));
  // claim again after lease expiry (attempts=1), fail -> retry available; claim third? attempts exhausted on next fail
  const c2 = await claimJob(store, 'w1', 60);
  assert.ok(c2);
  await failJob(store, c2!.id, c2!.attemptToken!);
  const job = await store.findByOperationKey('pg-op-1');
  assert.equal(job?.status, 'failed');
  await pool!.end();
});

test("PgOutboxStore relay: exactly one job, idempotent, row published", { skip }, async () => {
  const pool = createPool(url!);
  const key = "pg-outbox-" + Date.now();
  await writeOutbox(pool!, { operationKey: key, eventType: "index", payload: { x: 1 }, correlationId: "corr" });
  const outbox = new PgOutboxStore(pool!); const jobs = new PgJobStore(pool!);
  assert.equal(await relayOutbox(outbox, jobs), 1);
  assert.equal(await relayOutbox(outbox, jobs), 0);
  const { rows } = await pool!.query("SELECT published_at FROM outbox_events WHERE operation_key = $1", [key]);
  assert.ok(rows[0]?.published_at);
  assert.equal((await jobs.findByOperationKey(key))?.kind, "index");
  // Duplicate enqueue returns existing job rather than throwing.
  const again = await enqueueJob(jobs, "index", key, { x: 1 }, "corr");
  assert.equal(again.operationKey, key);
  await pool!.end();
});
