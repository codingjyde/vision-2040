// PostgreSQL pool factory and query helper (T005). Repositories are written
// against interfaces with in-memory implementations for tests; this module
// is the only place that opens a real pg Pool.
import pg from 'pg';
import { unavailable } from './errors.js';

export interface Queryable {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
}

export function createPool(databaseUrl: string | undefined): pg.Pool | null {
  if (!databaseUrl) return null;
  return new pg.Pool({ connectionString: databaseUrl });
}

export async function queryOr503(pool: pg.Pool | null, text: string, values?: unknown[]): Promise<pg.QueryResult> {
  if (!pool) throw unavailable('Database not configured');
  return pool.query(text, values as pg.QueryArrayConfig['values']);
}

export async function pingDatabase(pool: pg.Pool | null): Promise<boolean> {
  if (!pool) return false;
  try { await pool.query('SELECT 1'); return true; } catch { return false; }
}
