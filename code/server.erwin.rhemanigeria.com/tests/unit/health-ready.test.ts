import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import Fastify from 'fastify';
import type pg from 'pg';
import { registerHealthRoutes } from '../../web/health.js';

const migrationsDir = new URL('../../migrations/', import.meta.url).pathname;
const highestMigration = readdirSync(migrationsDir).filter((f) => /^\d+-[a-z0-9-]+\.(ts|js)$/i.test(f)).sort().at(-1)!;

function mockPool(latest: string | null, failPing = false): pg.Pool {
  return {
    query: async (text: string) => {
      if (failPing && text === 'SELECT 1') throw new Error('down');
      if (text === 'SELECT 1') return { rows: [{ '?column?': 1 }] };
      if (text.includes('pgmigrations')) return { rows: latest ? [{ name: latest.replace(/\.(ts|js)$/i, '') }] : [] };
      throw new Error(`unexpected query: ${text}`);
    },
  } as unknown as pg.Pool;
}

async function ready(pool: pg.Pool | null, options: { nodeEnv?: string; policyPath?: string; installError?: () => boolean } = {}) {
  const app = Fastify();
  registerHealthRoutes(app, pool, { migrationsDir, ...options });
  const res = await app.inject({ method: 'GET', url: '/health/ready' });
  await app.close();
  return res;
}

test('health/ready: no pool -> 503', async () => {
  assert.equal((await ready(null)).statusCode, 503);
});

test('health/ready: pool ping failure -> 503', async () => {
  assert.equal((await ready(mockPool(highestMigration, true))).statusCode, 503);
});

test('health/ready: migration not current -> 503', async () => {
  assert.equal((await ready(mockPool('001-identity.ts'))).statusCode, 503);
});

test('health/ready: current migration -> 200', async () => {
  const res = await ready(mockPool(highestMigration));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: 'ready' });
});

test('health/ready: production with missing policy -> 503', async () => {
  const res = await ready(mockPool(highestMigration), {
    nodeEnv: 'production', policyPath: '/definitely/missing/erwin-access-policy.json',
  });
  assert.equal(res.statusCode, 503);
});

test('health/ready: installError -> 503', async () => {
  const res = await ready(mockPool(highestMigration), { installError: () => true });
  assert.equal(res.statusCode, 503);
});

test('health/ready: production with Proposed policy -> 503; development Proposed -> 200', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'erwin-policy-'));
  const policyPath = join(dir, 'policy.json');
  writeFileSync(policyPath, JSON.stringify({ status: 'Proposed' }));
  assert.equal((await ready(mockPool(highestMigration), { nodeEnv: 'production', policyPath })).statusCode, 503);
  assert.equal((await ready(mockPool(highestMigration), { nodeEnv: 'development', policyPath })).statusCode, 200);
});

test('health/ready: missing policy in development -> 503', async () => {
  const res = await ready(mockPool(highestMigration), {
    nodeEnv: 'development', policyPath: '/definitely/missing/erwin-access-policy.json',
  });
  assert.equal(res.statusCode, 503);
});
