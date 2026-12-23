// Health endpoints (T012). /health/live never touches the database.
// /health/ready checks, when configured: route installation succeeded, DB ping,
// migration currency (latest pgmigrations row, extension-stripped, equals the
// highest migration file), and that the access policy file is present and
// parseable in every environment (in production it must also be Approved).
// Minimal disclosure: no versions, hosts, or error details.
import type { FastifyInstance } from 'fastify';
import { readFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { pingDatabase } from '../common/database.js';
import type pg from 'pg';
import { privateHeaders } from './http.js';

export interface ReadinessOptions {
  nodeEnv?: string;
  policyPath?: string;
  migrationsDir?: string;
  installError?: () => boolean;
}

function highestMigrationFile(dir: string): string | null {
  const files = readdirSync(dir).filter((f) => /^\d+-[a-z0-9-]+\.(ts|js)$/i.test(f)).sort();
  return files.at(-1) ?? null;
}

export async function checkReadiness(pool: pg.Pool | null, options: ReadinessOptions = {}): Promise<boolean> {
  if (!pool) return false;
  if (!(await pingDatabase(pool))) return false;
  if (options.migrationsDir) {
    try {
      const expected = highestMigrationFile(options.migrationsDir);
      if (!expected) return false;
      const { rows } = await pool.query<{ name: string }>(
        'SELECT name FROM pgmigrations ORDER BY id DESC LIMIT 1');
      if (!rows[0] || rows[0].name.replace(/\.(ts|js)$/i, '') !== expected.replace(/\.(ts|js)$/i, '')) return false;
    } catch { return false; }
  }
  if (options.installError?.()) return false;
  if (options.policyPath) {
    try {
      const parsed = JSON.parse(await readFile(options.policyPath, 'utf8')) as { status?: unknown };
      if (options.nodeEnv === 'production' && parsed.status !== 'Approved') return false;
    } catch { return false; }
  }
  return true;
}

export function registerHealthRoutes(app: FastifyInstance, pool: pg.Pool | null, options: ReadinessOptions = {}): void {
  app.get('/health/live', async (req, reply) => { privateHeaders(req, reply); return { status: 'ok' }; });
  app.get('/health/ready', async (req, reply) => {
    privateHeaders(req, reply);
    if (await checkReadiness(pool, options)) return { status: 'ready' };
    return reply.code(503).send({ status: 'unavailable', category: 'unavailable' });
  });
}
