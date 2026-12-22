// Integration tests gated on TEST_DATABASE_URL. Skipped with a clear
// message when unset (no Postgres locally).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, pingDatabase } from '../../common/database.js';

const url = process.env.TEST_DATABASE_URL;
test('database connectivity (TEST_DATABASE_URL)', { skip: !url ? 'TEST_DATABASE_URL not set; integration tests skipped' : false }, async () => {
  const pool = createPool(url);
  assert.ok(pool);
  assert.equal(await pingDatabase(pool), true);
  await pool!.end();
});
