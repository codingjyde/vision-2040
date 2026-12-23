import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { PgEventBus, makeEvent } from '../../common/events.js';

test('PgEventBus publish reaches LISTEN subscriber', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const bus = new PgEventBus(process.env.TEST_DATABASE_URL, pool);
  await bus.start();
  const received = await new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for notification')), 5000);
    bus.subscribe((e) => e.type === 'model.status', (e) => { clearTimeout(timer); resolve(e); });
    void bus.publish(makeEvent('model.status', { data: { status: 'degraded' } })).catch(reject);
  });
  assert.equal((received as { type: string }).type, 'model.status');
  await bus.close(); await pool.end();
});
