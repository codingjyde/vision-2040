// Mock-pool PgHostAdminStore tests (no live DB required).
// FOLLOW-UP: a real-DB migration 009 round-trip is not included because
// no established node-pg-migrate harness exists in this repo; these tests
// assert SQL shape and transactionality instead of a live database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgHostAdminStore } from '../../repository-service/host-admin.js';

function mockPool(handler: (sql: string, params?: unknown[]) => { rows: unknown[] }) {
  const calls: { sql: string; params?: unknown[] | undefined }[] = [];
  const client = { release() {}, query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params); } };
  return { calls, pool: { query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return handler(sql, params); }, connect: async () => client } as never };
}

test('Pg revokeRole takes advisory lock and writes no history on miss', async () => {
  const { pool, calls } = mockPool(() => ({ rows: [] }));
  await assert.rejects(() => new PgHostAdminStore(pool).revokeRole('u1', 'g1', 'r', 'a'));
  assert.ok(calls.some((c) => c.sql.includes('pg_advisory_xact_lock')));
  assert.ok(!calls.some((c) => c.sql.includes('INSERT INTO role_grant_history')));
  assert.ok(calls.some((c) => c.sql === 'ROLLBACK'));
});

test('Pg grantRole maps unknown account to notFound inside transaction', async () => {
  const { pool } = mockPool((sql) => sql.includes('suspended_at IS NULL') ? { rows: [{ x: 1 }] } : { rows: [] });
  await assert.rejects(() => new PgHostAdminStore(pool).grantRole({ accountId: 'ghost', role: 'editor', reason: 'r', actorId: 'a' }), (e: unknown) => (e as { category?: string }).category === 'not_found');
});
