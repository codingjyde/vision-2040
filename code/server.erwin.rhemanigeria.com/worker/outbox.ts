// Transactional outbox (T011). writeOutbox inserts in the caller's
// transaction/client; relayOutbox enqueues unpublished rows as jobs and
// marks them published only after enqueue succeeds.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { JobStore } from './jobs.js';
import { enqueueJob } from './jobs.js';

export interface OutboxEvent { id: string; operationKey: string; eventType: string; payload: Record<string, unknown>; correlationId: string; publishedAt: string | null; createdAt: string }
export interface OutboxStore {
  listUnpublished(): Promise<OutboxEvent[]>;
  markPublished(id: string): Promise<void>;
}

export async function writeOutbox(client: pg.Pool | pg.PoolClient, event: { operationKey: string; eventType: string; payload: Record<string, unknown>; correlationId: string }): Promise<OutboxEvent> {
  const { rows } = await client.query<Record<string, unknown>>(
    'INSERT INTO outbox_events (id, operation_key, event_type, payload, correlation_id) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [randomUUID(), event.operationKey, event.eventType, JSON.stringify(event.payload), event.correlationId]);
  const r = rows[0]!;
  return { id: r.id as string, operationKey: r.operation_key as string, eventType: r.event_type as string, payload: (r.payload ?? {}) as Record<string, unknown>, correlationId: (r.correlation_id as string) ?? '', publishedAt: null, createdAt: r.created_at as string };
}

export class PgOutboxStore implements OutboxStore {
  constructor(private readonly pool: pg.Pool) {}
  async listUnpublished(): Promise<OutboxEvent[]> {
    const { rows } = await this.pool.query<Record<string, unknown>>('SELECT * FROM outbox_events WHERE published_at IS NULL ORDER BY created_at');
    return rows.map((r) => ({ id: r.id as string, operationKey: r.operation_key as string, eventType: r.event_type as string, payload: (r.payload ?? {}) as Record<string, unknown>, correlationId: (r.correlation_id as string) ?? '', publishedAt: null, createdAt: r.created_at as string }));
  }
  async markPublished(id: string): Promise<void> { await this.pool.query('UPDATE outbox_events SET published_at = now() WHERE id = $1', [id]); }
}

export class InMemoryOutboxStore implements OutboxStore {
  readonly events: OutboxEvent[] = [];
  add(e: Omit<OutboxEvent, 'id' | 'publishedAt' | 'createdAt'>): OutboxEvent {
    const ev = { ...e, id: randomUUID(), publishedAt: null, createdAt: new Date().toISOString() };
    this.events.push(ev); return ev;
  }
  async listUnpublished() { return this.events.filter((e) => !e.publishedAt); }
  async markPublished(id: string) { const e = this.events.find((x) => x.id === id); if (e) e.publishedAt = new Date().toISOString(); }
}

export async function relayOutbox(outbox: OutboxStore, jobs: JobStore): Promise<number> {
  let n = 0;
  for (const event of await outbox.listUnpublished()) {
    await enqueueJob(jobs, event.eventType, event.operationKey, event.payload, event.correlationId);
    await outbox.markPublished(event.id);
    n++;
  }
  return n;
}
