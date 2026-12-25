// Append-only audit recording with redaction (T012, ARCH-008).
// Never record credentials, prompts, or document passages.
import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';

export interface AuditEvent {
  id: string; actorAccountId: string | null; actorKind: 'user' | 'agent' | 'system' | 'host_admin';
  action: string; subjectType: string; subjectId: string;
  workstream: string | null; correlationId: string; createdAt: string;
  detailHash: string | null; // hash of redacted detail only, never raw content
}

export interface AuditStore {
  append(event: Omit<AuditEvent, 'id' | 'createdAt'>): Promise<AuditEvent>;
  list(): Promise<AuditEvent[]>;
}

const REDACTED_KEYS = new Set(['password', 'clientsecret', 'accesstoken', 'idtoken', 'refreshtoken', 'prompt', 'passage', 'content', 'secret', 'token', 'apikey']);
export function normaliseKey(k: string): string { return k.replace(/[^a-z0-9]/gi, '').toLowerCase(); }
export function isRedactedKey(k: string): boolean {
  const n = normaliseKey(k);
  return REDACTED_KEYS.has(n) || n.includes('secret') || n.includes('password') || n.startsWith('token') || n.endsWith('token') || n === 'tokens';
}
export function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = isRedactedKey(k) ? '[redacted]' : redactValue(v);
    }
    return out;
  }
  return value;
}

export function redactDetail(detail: unknown): Record<string, unknown> {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return {};
  return redactValue(detail) as Record<string, unknown>;
}

export function hashDetail(detail: unknown): string {
  return createHash('sha256').update(JSON.stringify(redactDetail(detail))).digest('hex');
}

export class InMemoryAuditStore implements AuditStore {
  private events: AuditEvent[] = [];
  private seq = 0;
  async append(e: Omit<AuditEvent, 'id' | 'createdAt'>): Promise<AuditEvent> {
    const ev: AuditEvent = { ...e, id: `audit-${++this.seq}`, createdAt: new Date().toISOString() };
    this.events.push(ev); return ev;
  }
  async list(): Promise<AuditEvent[]> { return [...this.events]; }
}

export async function recordAudit(store: AuditStore, event: Omit<AuditEvent, 'id' | 'createdAt' | 'detailHash'>, detail?: unknown): Promise<AuditEvent> {
  return store.append({ ...event, detailHash: detail === undefined ? null : hashDetail(detail) });
}

export interface PgAuditStoreFilters { actorKind?: string; actorId?: string; action?: string; subjectId?: string; from?: string; to?: string; limit?: number; cursor?: string; }
export class PgAuditStore implements AuditStore {
  constructor(private readonly pool: pg.Pool) {}
  private toEvent(r: Record<string, unknown>): AuditEvent {
    const createdAt = typeof r.created_at_text === 'string' ? r.created_at_text : r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);
    return { id: r.id as string, actorAccountId: (r.actor_account_id as string | null) ?? null, actorKind: r.actor_kind as AuditEvent['actorKind'], action: r.action as string, subjectType: r.subject_type as string, subjectId: r.subject_id as string, workstream: (r.workstream as string | null) ?? null, correlationId: r.correlation_id as string, createdAt, detailHash: (r.detail_hash as string | null) ?? null };
  }
  async append(e: Omit<AuditEvent, 'id' | 'createdAt'>): Promise<AuditEvent> {
    const { rows } = await this.pool.query<Record<string, unknown>>('INSERT INTO audit_events (id, actor_account_id, actor_kind, action, subject_type, subject_id, workstream, correlation_id, detail_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *', [randomUUID(), e.actorAccountId, e.actorKind, e.action, e.subjectType, e.subjectId, e.workstream, e.correlationId, e.detailHash]);
    return this.toEvent(rows[0]!);
  }
  /** Bounded: defaults to 200 rows (param optional, clamped 1..200). */
  async list(limit = 200): Promise<AuditEvent[]> {
    const clamped = Math.min(Math.max(limit, 1), 200);
    const { rows } = await this.pool.query<Record<string, unknown>>('SELECT * FROM audit_events ORDER BY created_at, id LIMIT $1', [clamped]);
    return rows.map((r) => this.toEvent(r));
  }
  /**
   * Keyset-paginated. Returns { events, nextCursor } where nextCursor is the
   * opaque string `${created_at ISO}|${id}` of the last returned row (present
   * only when more rows may exist). Pass it back as `cursor` to resume after
   * that (created_at, id) pair, ordered by created_at, id.
   */
  async listFiltered(filters: PgAuditStoreFilters = {}): Promise<{ events: AuditEvent[]; nextCursor?: string; total: number }> {
    const params: unknown[] = []; const where: string[] = [];
    const add = (clause: string, v: unknown) => { params.push(v); where.push(clause.replace('?', '$' + params.length)); };
    if (filters.actorKind) add('actor_kind = ?', filters.actorKind);
    if (filters.actorId) add('actor_account_id = ?', filters.actorId);
    if (filters.action) add('action = ?', filters.action);
    if (filters.subjectId) add('subject_id = ?', filters.subjectId);
    if (filters.from) add('created_at >= ?', filters.from);
    if (filters.to) add('created_at <= ?', filters.to);
    const countWhere = where.length ? 'WHERE ' + where.join(' AND ') + ' ' : '';
    const countParams = [...params];
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    if (filters.cursor) {
      const sep = filters.cursor.lastIndexOf('|');
      const cursorCreatedAt = sep >= 0 ? filters.cursor.slice(0, sep) : filters.cursor;
      const cursorId = sep >= 0 ? filters.cursor.slice(sep + 1) : '';
      params.push(cursorCreatedAt, cursorId);
      where.push(`(created_at, id) > ($${params.length - 1}, $${params.length})`);
    }
    const { rows: countRows } = await this.pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM audit_events ${countWhere}`, countParams);
    const total = Number(countRows[0]?.total ?? 0);
    const { rows } = await this.pool.query<Record<string, unknown>>('SELECT *, to_char(created_at AT TIME ZONE \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') AS created_at_text FROM audit_events ' + (where.length ? 'WHERE ' + where.join(' AND ') + ' ' : '') + 'ORDER BY created_at, id LIMIT $' + (params.length + 1), [...params, limit + 1]);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const events = page.map((r) => this.toEvent(r));
    const last = page[page.length - 1];
    return hasMore && last ? { events, nextCursor: `${typeof last.created_at_text === 'string' ? last.created_at_text : last.created_at instanceof Date ? (last.created_at as Date).toISOString() : String(last.created_at)}|${last.id as string}`, total } : { events, total };
  }
}
