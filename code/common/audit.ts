// Append-only audit recording with redaction (T012, ARCH-008).
// Never record credentials, prompts, or document passages.
import { createHash } from 'node:crypto';

export interface AuditEvent {
  id: string; actorAccountId: string | null; actorKind: 'user' | 'agent' | 'system';
  action: string; subjectType: string; subjectId: string;
  workstream: string | null; correlationId: string; createdAt: string;
  detailHash: string | null; // hash of redacted detail only, never raw content
}

export interface AuditStore {
  append(event: Omit<AuditEvent, 'id' | 'createdAt'>): Promise<AuditEvent>;
  list(): Promise<AuditEvent[]>;
}

const REDACTED_KEYS = new Set(['password', 'client_secret', 'access_token', 'id_token', 'refresh_token', 'prompt', 'passage', 'content', 'secret', 'token']);

export function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACTED_KEYS.has(k.toLowerCase()) ? '[redacted]' : redactValue(v);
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
