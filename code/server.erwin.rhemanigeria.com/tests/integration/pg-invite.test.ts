import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../common/database.js';
import { PgIdentityStore } from '../../repository-service/pg-stores.js';
import { inviteByEmail } from '../../repository-service/provision-account.js';
import { authenticateClaims } from '../../repository-service/identity.js';
import { AppError } from '../../common/errors.js';
import { PgAuditStore } from '../../common/audit.js';

const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL not set; integration tests skipped' : false;

test('PG invite + first-login binding', { skip }, async () => {
  const pool = createPool(url!); const store = new PgIdentityStore(pool!);
  const stamp = Date.now(); const email = `pg-invite-${stamp}@example.invalid`;
  const a = await inviteByEmail(store, { googleEmail: email, workstreams: ['WS01'], roles: [{ role: 'team_member', workstream: null }], reason: 'pg invite test', invitedBy: 'admin' });
  assert.equal(a.subject, null);
  await assert.rejects(inviteByEmail(store, { googleEmail: email, workstreams: [], roles: [{ role: 'team_member', workstream: null }], reason: 'dup', invitedBy: 'admin' }), (e: unknown) => e instanceof AppError && e.category === 'conflict');
  const bound = await authenticateClaims(store, { issuer: 'https://accounts.google.com', subject: `pg-sub-${stamp}`, email, emailVerified: true });
  assert.equal(bound.id, a.id); assert.equal(bound.subject, `pg-sub-${stamp}`);
  await pool!.end();
});

const countBoundAudit = async (pool: import('pg').Pool, accountId: string) =>
  Number((await pool.query('SELECT count(*) AS n FROM audit_events WHERE action = $1 AND subject_id = $2', ['account.subject_bound', accountId])).rows[0].n);

test('PG bind+audit atomic: audit failure rolls back bind, retry succeeds, exactly one audit', { skip }, async () => {
  const pool = createPool(url!); const store = new PgIdentityStore(pool!); const audit = new PgAuditStore(pool!);
  const stamp = Date.now(); const email = `pg-atomic-${stamp}@example.invalid`;
  const a = await inviteByEmail(store, { googleEmail: email, workstreams: ['WS01'], roles: [{ role: 'team_member', workstream: null }], reason: 'pg atomic test', invitedBy: 'admin' });
  const claims = { issuer: 'https://accounts.google.com', subject: `pg-atomic-sub-${stamp}`, email, emailVerified: true };
  store.auditInsertHook = async () => { throw new Error('forced audit failure'); };
  await assert.rejects(authenticateClaims(store, claims, { audit, correlationId: 'atomic-1' }), /forced audit failure/);
  assert.equal((await store.findAccountById(a.id))?.subject, null, 'bind must roll back when audit fails');
  assert.equal(await countBoundAudit(pool!, a.id), 0);
  delete store.auditInsertHook;
  const bound = await authenticateClaims(store, claims, { audit, correlationId: 'atomic-2' });
  assert.equal(bound.subject, claims.subject);
  assert.equal(await countBoundAudit(pool!, a.id), 1);
  await pool!.end();
});

test('PG concurrent first logins: exactly one success, one rejection, one audit', { skip }, async () => {
  const pool = createPool(url!); const store = new PgIdentityStore(pool!); const audit = new PgAuditStore(pool!);
  const stamp = Date.now(); const email = `pg-conc-${stamp}@example.invalid`;
  const a = await inviteByEmail(store, { googleEmail: email, workstreams: ['WS01'], roles: [{ role: 'team_member', workstream: null }], reason: 'pg concurrent test', invitedBy: 'admin' });
  const mk = (sub: string) => ({ issuer: 'https://accounts.google.com', subject: sub, email, emailVerified: true });
  const results = await Promise.allSettled([
    authenticateClaims(store, mk(`pg-conc-a-${stamp}`), { audit, correlationId: 'conc-a' }),
    authenticateClaims(store, mk(`pg-conc-b-${stamp}`), { audit, correlationId: 'conc-b' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  const final = await store.findAccountById(a.id);
  assert.ok(final?.subject && final?.issuer);
  assert.equal(await countBoundAudit(pool!, a.id), 1);
  await pool!.end();
});
