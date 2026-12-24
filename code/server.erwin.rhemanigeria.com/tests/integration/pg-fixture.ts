// Per-file PG isolation helper (V10). Tries to create a disposable database
// `erwin_test_<slug>_<random>` via a maintenance connection and run all
// migrations into it; on any failure (no admin rights, maintenance DB
// unreachable) it falls back to the shared TEST_DATABASE_URL and logs a
// warning, relying on per-run unique keys + claimNextByKey for isolation.
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('package.json not found walking up from ' + import.meta.url);
    dir = parent;
  }
}

export interface IsolatedDb { url: string; isolated: boolean; cleanup: () => Promise<void>; }

function maintenanceUrl(base: string): string {
  const u = new URL(base);
  u.pathname = '/postgres';
  return u.toString();
}
function withDb(base: string, db: string): string {
  const u = new URL(base);
  u.pathname = `/${db}`;
  return u.toString();
}

export async function isolatedTestDb(slug: string): Promise<IsolatedDb | null> {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) return null;
  const db = `erwin_test_${slug.replace(/[^a-z0-9]/gi, '_')}_${randomUUID().slice(0, 8)}`;
  const url = withDb(base, db);
  try {
    const maint = new pg.Pool({ connectionString: maintenanceUrl(base) });
    try { await maint.query(`CREATE DATABASE "${db}"`); } finally { await maint.end(); }
    execFileSync(process.execPath, ['node_modules/node-pg-migrate/bin/node-pg-migrate', 'up', '--migrations-dir', './dist/migrations', '--database-url-var', 'DATABASE_URL'], {
      cwd: packageRoot(),
      env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe', timeout: 120_000,
    });
    return { url, isolated: true, cleanup: async () => {
      const maint = new pg.Pool({ connectionString: maintenanceUrl(base) });
      try { await maint.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`); } catch { /* best-effort */ } finally { await maint.end(); }
    } };
  } catch (e) {
    console.warn(`pg-fixture: isolated DB for ${slug} unavailable (${e instanceof Error ? e.message : e}); falling back to shared TEST_DATABASE_URL with unique keys`);
    return { url: base, isolated: false, cleanup: async () => undefined };
  }
}
