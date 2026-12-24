// PG-gated upgrade test for migration 012: duplicate responses are deduped
// keeping the one referenced by a completed operation, and requests.citations
// is synced to the kept response. Runs against a fresh unique schema so the
// shared database is untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { up, down } from '../../migrations/012-response-unique.js';

const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL not set; integration tests skipped' : false;

test('migration 012 preserves operation-referenced response and syncs citations', { skip }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const schema = `mig012_${randomUUID().slice(0, 8)}`;
  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    const q = async (text: string, params?: unknown[]) => client.query(text, params);
    // Minimal 011-era tables (only columns migration 012 touches).
    await q(`CREATE TABLE responses (id text PRIMARY KEY, request_id text NOT NULL, conversation_id text, text text, serving_model text, citations jsonb NOT NULL DEFAULT '[]'::jsonb, degraded boolean DEFAULT false, created_at timestamptz DEFAULT now())`);
    await q(`CREATE TABLE requests (id text PRIMARY KEY, conversation_id text, idempotency_key text, text text, citations jsonb NOT NULL DEFAULT '[]'::jsonb)`);
    await q(`CREATE TABLE operations (id text PRIMARY KEY, request_id text, status text, response_id text)`);
    const reqId = randomUUID(); const early = randomUUID(); const referenced = randomUUID(); const late = randomUUID();
    await q(`INSERT INTO requests (id, citations) VALUES ($1, '[]'::jsonb)`, [reqId]);
    await q(`INSERT INTO responses (id, request_id, citations, created_at) VALUES ($1,$2,'[{"documentId":"doc-early"}]'::jsonb, now() - interval '2 hours'), ($3,$2,'[{"documentId":"doc-kept"}]'::jsonb, now() - interval '1 hour'), ($4,$2,'[{"documentId":"doc-late"}]'::jsonb, now())`, [early, reqId, referenced, late]);
    await q(`INSERT INTO operations (id, request_id, status, response_id) VALUES ($1,$2,'completed',$3)`, [randomUUID(), reqId, referenced]);
    const pgm = {
      async sql(text: string) { await q(text); },
      async addConstraint(table: string, name: string, opts: { unique: string[] }) { await q(`ALTER TABLE "${table}" ADD CONSTRAINT "${name}" UNIQUE (${opts.unique.map((c) => `"${c}"`).join(', ')})`); },
      async dropConstraint(table: string, name: string) { await q(`ALTER TABLE "${table}" DROP CONSTRAINT "${name}"`); },
    };
    await up(pgm as never);
    const kept = await q(`SELECT id FROM responses WHERE request_id = $1`, [reqId]);
    assert.deepEqual(kept.rows.map((r: { id: string }) => r.id), [referenced]);
    const req = await q(`SELECT citations FROM requests WHERE id = $1`, [reqId]);
    assert.deepEqual(req.rows[0].citations, ['doc-kept']);
    const constraint = await q(`SELECT conname FROM pg_constraint WHERE conname = 'responses_request_id_key'`);
    assert.equal(constraint.rows.length, 1);
    await down(pgm as never);
    const afterDown = await q(`SELECT conname FROM pg_constraint WHERE conname = 'responses_request_id_key'`);
    assert.equal(afterDown.rows.length, 0);
  } finally {
    client.release();
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await pool.end();
  }
});
