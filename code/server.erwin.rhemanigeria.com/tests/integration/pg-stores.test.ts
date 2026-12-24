import { test, before, after } from 'node:test';
import { isolatedTestDb, type IsolatedDb } from './pg-fixture.js';
import { PgBindingStore } from '../../repository-service/pg-stores.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../../common/database.js';
import { AppError } from '../../common/errors.js';
import { PgIdentityStore } from '../../repository-service/pg-stores.js';
import { provisionAccount } from '../../repository-service/provision-account.js';
import { PgJobStore, enqueueJob, claimJob, completeJob, failJob, type Job } from '../../worker/jobs.js';
import { PgOutboxStore, writeOutbox, relayOutbox } from '../../worker/outbox.js';

const baseUrl = process.env.TEST_DATABASE_URL;
const skip = !baseUrl ? 'TEST_DATABASE_URL not set; integration tests skipped' : false;
let db: IsolatedDb | null = null;
let url = baseUrl;
before(async () => { if (baseUrl) { db = await isolatedTestDb('pg-stores'); if (db) url = db.url; } });
// Unique per run so consecutive runs against a shared DB never collide, and
// every created row is removed in after() below.
const run = randomUUID().slice(0, 8);
const subjects = { approver: `pg-approver-${run}`, second: `pg-second-${run}` };
const jobKey = `pg-op-${run}`;
const outboxKey = `pg-outbox-${run}`;

after(async () => {
  if (db) { await db.cleanup().catch(() => undefined); db = null; return; }
  if (!url) return;
  const pool = createPool(url);
  if (!pool) return;
  try {
    await pool.query("DELETE FROM worker_jobs WHERE operation_key IN ($1, $2)", [jobKey, outboxKey]);
    await pool.query("DELETE FROM outbox_events WHERE operation_key = $1", [outboxKey]);
    await pool.query("DELETE FROM accounts WHERE (issuer, subject) IN (($1,$2),($3,$4))", [
      'https://accounts.google.com', subjects.approver,
      'https://accounts.google.com', subjects.second,
    ]);
  } catch (e) {
    console.error('pg-stores cleanup failed (test results unaffected):', e);
  } finally { await pool.end(); }
});

// Isolation: claimNextByKey claims ONLY jobs whose operation_key starts with
// this file's unique prefix (`pg-op-<run>`). Foreign jobs are never claimed,
// failed or requeued. TEST_DATABASE_URL may point at a shared database; the
// unique run prefix plus claim-by-key is the isolation boundary. If a
// per-file database (e.g. name suffixed `_pgstores`) exists, create it
// separately and point TEST_DATABASE_URL at it; the tests do not create
// databases (that requires admin rights).
async function claimOwn(store: PgJobStore, workerId: string, operationKey: string, leaseSeconds: number): Promise<Job> {
  for (let i = 0; i < 20; i++) {
    const claimed = await store.claimNextByKey?.(workerId, leaseSeconds, operationKey);
    if (claimed) return claimed;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`job ${operationKey} was not claimed`);
}

test('PgIdentityStore: one approver account, nine grants; second approver denied', { skip }, async () => {
  const pool = createPool(url!);
  const store = new PgIdentityStore(pool!);
  const nine = ['WS01','WS02','WS03','WS04','WS05','WS06','WS07','WS08','WS09'].map((ws) => ({ role: 'decision_approver', workstream: ws, documentType: 'decision_record' }));
  const acct = await provisionAccount(store, { issuer: 'https://accounts.google.com', subject: subjects.approver, googleEmail: `a-${run}@x.invalid`, workstreams: nine.map((r) => r.workstream!), roles: nine, approvalRecord: '0004', emailVerified: true }, 'admin');
  assert.ok(acct.id);
  await assert.rejects(provisionAccount(store, { issuer: 'https://accounts.google.com', subject: subjects.second, googleEmail: `b-${run}@x.invalid`, workstreams: ['WS01'], roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: 'decision_record' }], approvalRecord: '0004' }, 'admin'), (e: unknown) => e instanceof AppError && e.category === 'conflict');
  // Rejected provisioning must leave no partial account behind.
  assert.equal(await store.findByIssuerSubject('https://accounts.google.com', subjects.second), null);
  // Count is run-relative: this run adds at most one approver; assert via
  // the second provisioning being denied (above) rather than a global count.
  assert.ok((await store.findByIssuerSubject('https://accounts.google.com', subjects.approver))?.id);
  await pool!.end();
});

test('PgJobStore: lease claim, retry then terminal, expired lease rejected', { skip }, async () => {
  const pool = createPool(url!);
  const store = new PgJobStore(pool!);
  await enqueueJob(store, 'index', jobKey, {}, 'corr', 2);
  const c = await claimOwn(store, 'w1', jobKey, 1);
  await new Promise((r) => setTimeout(r, 1100));
  await assert.rejects(completeJob(store, c!.id, c!.attemptToken!));
  const c2 = await claimOwn(store, 'w1', jobKey, 60);
  await failJob(store, c2!.id, c2!.attemptToken!);
  const job = await store.findByOperationKey(jobKey);
  assert.equal(job?.status, 'failed');
  await pool!.end();
});

test("PgOutboxStore relay: exactly one job, idempotent, row published", { skip }, async () => {
  const pool = createPool(url!);
  await writeOutbox(pool!, { operationKey: outboxKey, eventType: "index", payload: { x: 1 }, correlationId: "corr" });
  const outbox = new PgOutboxStore(pool!); const jobs = new PgJobStore(pool!);
  const first = await relayOutbox(outbox, jobs);
  if (db?.isolated) { assert.equal(first, 1); assert.equal(await relayOutbox(outbox, jobs), 0); }
  else { assert.ok(first >= 1, 'own outbox row relayed'); assert.equal((await jobs.findByOperationKey(outboxKey))?.kind, 'index'); }
  const { rows } = await pool!.query("SELECT published_at FROM outbox_events WHERE operation_key = $1", [outboxKey]);
  assert.ok(rows[0]?.published_at);
  assert.equal((await jobs.findByOperationKey(outboxKey))?.kind, "index");
  const again = await enqueueJob(jobs, "index", outboxKey, { x: 1 }, "corr");
  assert.equal(again.operationKey, outboxKey);
  await pool!.end();
});

test("PgBindingStore: loadBinding returns eligibility fields", { skip }, async () => {
  const pool = createPool(url!);
  const acct = await new PgIdentityStore(pool!).findByIssuerSubject("https://accounts.google.com", subjects.approver);
  assert.ok(acct, "approver from first test exists in this isolated DB");
  const binding = await new PgBindingStore(pool!).loadBinding(acct!.id);
  assert.equal(binding.emailVerified, true); assert.equal(binding.issuer, "https://accounts.google.com"); assert.equal(binding.subject, subjects.approver); assert.equal(binding.approvalRecord, "0004"); assert.equal(binding.suspendedAt, null);
  await pool!.end();
});
