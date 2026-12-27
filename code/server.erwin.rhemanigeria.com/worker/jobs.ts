// Durable jobs (T011): idempotent enqueue by operation key, lease claim with
// attempt token, completion only against an active, unexpired claim, retry
// with backoff on fail() until max attempts, then terminal failed.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { conflict, forbidden } from '../common/errors.js';

export interface Job {
  id: string; operationKey: string; kind: string; payload: Record<string, unknown>;
  status: 'pending' | 'claimed' | 'completed' | 'failed'; attemptToken: string | null;
  claimedBy: string | null; leaseExpiresAt: string | null; attempts: number; maxAttempts: number;
  availableAt: string | null; correlationId: string; createdAt: string; updatedAt: string;
}

export interface JobStore {
  findByOperationKey(key: string): Promise<Job | null>;
  insert(job: Job): Promise<void>;
  claimNext(workerId: string, leaseSeconds: number): Promise<Job | null>;
  complete(jobId: string, attemptToken: string): Promise<void>;
  fail(jobId: string, attemptToken: string): Promise<void>;
  failTerminal?(jobId: string, attemptToken: string, errorCategory?: string): Promise<void>;
  recoverExpired(nowIso: string): Promise<number>;
  claimNextByKey?(workerId: string, leaseSeconds: number, operationKeyPrefix: string): Promise<Job | null>;
}

export const DEFAULT_MAX_ATTEMPTS = 3;
export function retryDelaySeconds(attempts: number): number { return Math.min(60, 2 ** attempts); } // backoff: 2,4,8... capped 60

export async function enqueueJob(store: JobStore, kind: string, operationKey: string, payload: Record<string, unknown>, correlationId: string, maxAttempts = DEFAULT_MAX_ATTEMPTS): Promise<Job> {
  const existing = await store.findByOperationKey(operationKey);
  if (existing) return existing;
  const now = new Date().toISOString();
  const job: Job = { id: randomUUID(), operationKey, kind, payload, status: 'pending', attemptToken: null, claimedBy: null, leaseExpiresAt: null, attempts: 0, maxAttempts, availableAt: null, correlationId, createdAt: now, updatedAt: now };
  try {
    await store.insert(job);
  } catch (e) {
    // Duplicate operation_key (unique constraint / in-memory check): return
    // the existing job instead of throwing.
    if (e instanceof Error && (e as { category?: string }).category === 'conflict') {
      const existing = await store.findByOperationKey(operationKey);
      if (existing) return existing;
    }
    throw e;
  }
  return job;
}

export async function claimJob(store: JobStore, workerId: string, leaseSeconds = 120): Promise<Job | null> {
  const job = await store.claimNext(workerId, leaseSeconds);
  if (job && job.status === 'claimed' && !job.attemptToken) throw conflict('Claim returned without attempt token');
  return job;
}
export async function completeJob(store: JobStore, jobId: string, attemptToken: string): Promise<void> {
  if (!attemptToken) throw forbidden('Attempt token required');
  await store.complete(jobId, attemptToken);
}
export async function failJob(store: JobStore, jobId: string, attemptToken: string): Promise<void> {
  if (!attemptToken) throw forbidden('Attempt token required');
  await store.fail(jobId, attemptToken);
}
export async function recoverExpiredLeases(store: JobStore): Promise<number> { return store.recoverExpired(new Date().toISOString()); }

function assertActiveClaim(job: Job, attemptToken: string, nowIso = new Date().toISOString()): void {
  if (job.status !== 'claimed' || job.attemptToken !== attemptToken) throw conflict('Not the active claim for this job');
  if (!job.leaseExpiresAt || job.leaseExpiresAt <= nowIso) throw conflict('Lease expired');
}

/** In-memory JobStore for tests (and local development without a database). */
export class InMemoryJobStore implements JobStore {
  readonly jobs: Job[] = [];
  async findByOperationKey(key: string) { return this.jobs.find((j) => j.operationKey === key) ?? null; }
  async insert(job: Job) { if (this.jobs.some((j) => j.operationKey === job.operationKey)) throw conflict('Duplicate operation key'); this.jobs.push(job); }
  async claimNext(workerId: string, leaseSeconds: number): Promise<Job | null> {
    const now = Date.now();
    const job = this.jobs.find((j) =>
      ((j.status === 'pending' && (!j.availableAt || new Date(j.availableAt).getTime() <= now)) ||
        (j.status === 'claimed' && j.leaseExpiresAt && new Date(j.leaseExpiresAt).getTime() <= now)) && j.attempts < j.maxAttempts);
    if (!job) return null;
    job.status = 'claimed'; job.claimedBy = workerId; job.attemptToken = randomUUID();
    job.leaseExpiresAt = new Date(now + leaseSeconds * 1000).toISOString();
    job.attempts += 1; job.updatedAt = new Date().toISOString();
    return job;
  }
  async claimNextByKey(workerId: string, leaseSeconds: number, operationKeyPrefix: string): Promise<Job | null> {
    // Filter by prefix BEFORE claiming: a foreign older job must not starve
    // (or be claimed and restored by) a matching job.
    const now = Date.now();
    const job = [...this.jobs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).find((j) =>
      j.operationKey.startsWith(operationKeyPrefix) &&
      ((j.status === 'pending' && (!j.availableAt || new Date(j.availableAt).getTime() <= now)) ||
        (j.status === 'claimed' && j.leaseExpiresAt && new Date(j.leaseExpiresAt).getTime() <= now)) && j.attempts < j.maxAttempts);
    if (!job) return null;
    job.status = 'claimed'; job.claimedBy = workerId; job.attemptToken = randomUUID();
    job.leaseExpiresAt = new Date(now + leaseSeconds * 1000).toISOString();
    job.attempts += 1; job.updatedAt = new Date().toISOString();
    return job;
  }
  private find(jobId: string, attemptToken: string): Job {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) throw conflict('Job not found');
    assertActiveClaim(job, attemptToken);
    return job;
  }
  async complete(jobId: string, attemptToken: string) { const j = this.find(jobId, attemptToken); j.status = 'completed'; j.leaseExpiresAt = null; j.attemptToken = null; j.updatedAt = new Date().toISOString(); }
  async failTerminal(jobId: string, attemptToken: string, _errorCategory?: string) { const j = this.find(jobId, attemptToken); j.status = 'failed'; j.leaseExpiresAt = null; j.attemptToken = null; j.claimedBy = null; j.updatedAt = new Date().toISOString(); }
  async fail(jobId: string, attemptToken: string) {
    const j = this.find(jobId, attemptToken);
    if (j.attempts >= j.maxAttempts) { j.status = 'failed'; }
    else { j.status = 'pending'; j.availableAt = new Date(Date.now() + retryDelaySeconds(j.attempts) * 1000).toISOString(); }
    j.leaseExpiresAt = null; j.attemptToken = null; j.claimedBy = null; j.updatedAt = new Date().toISOString();
  }
  async recoverExpired(nowIso: string): Promise<number> {
    let n = 0;
    for (const j of this.jobs) if (j.status === 'claimed' && j.leaseExpiresAt && j.leaseExpiresAt <= nowIso) { j.status = j.attempts >= j.maxAttempts ? 'failed' : 'pending'; j.attemptToken = null; j.claimedBy = null; j.leaseExpiresAt = null; n++; }
    return n;
  }
}

type Row = Record<string, unknown>;
const toJob = (r: Row): Job => ({ id: r.id as string, operationKey: r.operation_key as string, kind: r.kind as string, payload: (r.payload ?? {}) as Record<string, unknown>, status: r.status as Job['status'], attemptToken: (r.attempt_token as string | null) ?? null, claimedBy: (r.claimed_by as string | null) ?? null, leaseExpiresAt: (r.lease_expires_at as string | null) ?? null, attempts: Number(r.attempts), maxAttempts: Number(r.max_attempts ?? DEFAULT_MAX_ATTEMPTS), availableAt: (r.available_at as string | null) ?? null, correlationId: r.correlation_id as string, createdAt: r.created_at as string, updatedAt: r.updated_at as string });

export class PgJobStore implements JobStore {
  constructor(private readonly pool: pg.Pool) {}
  async findByOperationKey(key: string): Promise<Job | null> {
    const { rows } = await this.pool.query<Row>('SELECT * FROM worker_jobs WHERE operation_key = $1', [key]);
    return rows[0] ? toJob(rows[0]) : null;
  }
  async insert(job: Job): Promise<void> {
    try {
      await this.pool.query('INSERT INTO worker_jobs (id, operation_key, kind, payload, status, attempt_token, claimed_by, lease_expires_at, attempts, max_attempts, available_at, correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [job.id, job.operationKey, job.kind, JSON.stringify(job.payload), job.status, job.attemptToken, job.claimedBy, job.leaseExpiresAt, job.attempts, job.maxAttempts, job.availableAt, job.correlationId]);
    } catch (e: unknown) { if ((e as { code?: string }).code === '23505') throw conflict('Duplicate operation key'); throw e; }
  }
  async claimNext(workerId: string, leaseSeconds: number): Promise<Job | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<Row>(`SELECT * FROM worker_jobs
        WHERE ((status = 'pending' AND (available_at IS NULL OR available_at <= now())) OR (status = 'claimed' AND lease_expires_at <= now()))
          AND attempts < max_attempts ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1`);
      const row = rows[0];
      if (!row) { await client.query('COMMIT'); return null; }
      const token = randomUUID(); const lease = new Date(Date.now() + leaseSeconds * 1000).toISOString();
      const { rows: updated } = await client.query<Row>('UPDATE worker_jobs SET status = $1, claimed_by = $2, attempt_token = $3, lease_expires_at = $4, attempts = attempts + 1, updated_at = now() WHERE id = $5 RETURNING *', ['claimed', workerId, token, lease, row.id]);
      await client.query('COMMIT');
      return updated[0] ? toJob(updated[0]) : null;
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  async claimNextByKey(workerId: string, leaseSeconds: number, operationKeyPrefix: string): Promise<Job | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<Row>(`SELECT * FROM worker_jobs WHERE operation_key LIKE $1 AND ((status = 'pending' AND (available_at IS NULL OR available_at <= now())) OR (status = 'claimed' AND lease_expires_at <= now())) AND attempts < max_attempts ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1`, [`${operationKeyPrefix.replace(/[\\%_]/g, '\\$&')}%`]);
      const row = rows[0];
      if (!row) { await client.query('COMMIT'); return null; }
      const token = randomUUID(); const lease = new Date(Date.now() + leaseSeconds * 1000).toISOString();
      const { rows: updated } = await client.query<Row>('UPDATE worker_jobs SET status = $1, claimed_by = $2, attempt_token = $3, lease_expires_at = $4, attempts = attempts + 1, updated_at = now() WHERE id = $5 RETURNING *', ['claimed', workerId, token, lease, row.id]);
      await client.query('COMMIT');
      return updated[0] ? toJob(updated[0]) : null;
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  private async settle(jobId: string, attemptToken: string, sql: string, params: unknown[]): Promise<void> {
    const { rowCount } = await this.pool.query(sql, [jobId, attemptToken, ...params]);
    if (rowCount !== 1) throw conflict('Not the active claim for this job (stale token or expired lease)');
  }
  async complete(jobId: string, attemptToken: string): Promise<void> {
    await this.settle(jobId, attemptToken, "UPDATE worker_jobs SET status = 'completed', lease_expires_at = NULL, attempt_token = NULL, updated_at = now() WHERE id = $1 AND attempt_token = $2 AND status = 'claimed' AND lease_expires_at > now()", []);
  }
  async fail(jobId: string, attemptToken: string): Promise<void> {
    // Re-queue with backoff while attempts remain; otherwise terminal.
    const { rows } = await this.pool.query<Row>('SELECT attempts, max_attempts FROM worker_jobs WHERE id = $1 AND attempt_token = $2 AND status = \'claimed\' AND lease_expires_at > now()', [jobId, attemptToken]);
    if (!rows[0]) throw conflict('Not the active claim for this job (stale token or expired lease)');
    // Final UPDATE re-checks lease expiry and attempt token in its predicate.
    if (Number(rows[0].attempts) >= Number(rows[0].max_attempts)) {
      const { rowCount } = await this.pool.query("UPDATE worker_jobs SET status = 'failed', lease_expires_at = NULL, attempt_token = NULL, claimed_by = NULL, updated_at = now() WHERE id = $1 AND attempt_token = $2 AND status = 'claimed' AND lease_expires_at > now()", [jobId, attemptToken]);
      if (rowCount !== 1) throw conflict('Not the active claim for this job (stale token or expired lease)');
    } else {
      const availableAt = new Date(Date.now() + retryDelaySeconds(Number(rows[0].attempts)) * 1000).toISOString();
      const { rowCount } = await this.pool.query("UPDATE worker_jobs SET status = 'pending', lease_expires_at = NULL, attempt_token = NULL, claimed_by = NULL, available_at = $3, updated_at = now() WHERE id = $1 AND attempt_token = $2 AND status = 'claimed' AND lease_expires_at > now()", [jobId, attemptToken, availableAt]);
      if (rowCount !== 1) throw conflict('Not the active claim for this job (stale token or expired lease)');
    }
  }
  async failTerminal(jobId: string, attemptToken: string, _errorCategory?: string): Promise<void> {
    const { rowCount } = await this.pool.query("UPDATE worker_jobs SET status = 'failed', lease_expires_at = NULL, attempt_token = NULL, claimed_by = NULL, updated_at = now() WHERE id = $1 AND attempt_token = $2 AND status = 'claimed' AND lease_expires_at > now()", [jobId, attemptToken]);
    if (rowCount !== 1) throw conflict('Not the active claim for this job (stale token or expired lease)');
  }
  async recoverExpired(nowIso: string): Promise<number> {
    const { rowCount } = await this.pool.query("UPDATE worker_jobs SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END, attempt_token = NULL, claimed_by = NULL, lease_expires_at = NULL, updated_at = now() WHERE status = 'claimed' AND lease_expires_at <= $1", [nowIso]);
    return rowCount ?? 0;
  }
}
