// Server-Sent Events pub/sub bridge.
//
// Payloads are SMALL and ID-based only: {type, accountId?, conversationId?,
// requestId?, operationId?, taskId?, timestamp, data?}. NEVER put raw
// question text, response text, passages, comments or credentials in an
// event. response.delta carries only metadata ({sequence, chars}) — the
// frontend fetches content through the existing API. Emitters must call
// publishSafe(), never publish() directly, so a broken bus cannot break
// request handling.
import pg from 'pg';

export const EVENT_CHANNEL = 'erwin_events';
export const EVENT_TYPES = ['connected', 'heartbeat', 'request.queued', 'request.thinking', 'response.delta', 'response.completed', 'response.failed', 'task.created', 'task.updated', 'model.status', 'session.revoked'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type ModelStatus = 'available' | 'degraded' | 'down' | 'fallback';

export interface ErwinEvent {
  type: EventType;
  accountId?: string;
  conversationId?: string;
  requestId?: string;
  operationId?: string;
  taskId?: string;
  timestamp: string;
  data?: Record<string, unknown>;
}

export type EventPredicate = (event: ErwinEvent) => boolean;
export type EventHandler = (event: ErwinEvent) => void | Promise<void>;

export interface EventBus {
  publish(event: ErwinEvent): Promise<void> | void;
  subscribe(predicate: EventPredicate, handler: EventHandler): () => void;
  readonly subscriberCount: number;
  close?(): Promise<void>;
}

export function makeEvent(type: EventType, fields: Omit<ErwinEvent, 'type' | 'timestamp'> & { timestamp?: string }): ErwinEvent {
  return { type, timestamp: new Date().toISOString(), ...fields };
}

/** Publish without ever throwing: log and continue. Safe when bus absent. */
export function publishSafe(bus: EventBus | undefined, event: ErwinEvent): void {
  if (!bus) return;
  try {
    const r = bus.publish(event);
    if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch((e: unknown) => console.error('event publish failed:', e instanceof Error ? e.message : e));
  } catch (e) {
    console.error('event publish failed:', e instanceof Error ? e.message : e);
  }
}

export class InMemoryEventBus implements EventBus {
  private subs = new Set<{ predicate: EventPredicate; handler: EventHandler }>();
  get subscriberCount(): number { return this.subs.size; }
  publish(event: ErwinEvent): void {
    for (const s of [...this.subs]) {
      if (!s.predicate(event)) continue;
      try { const r = s.handler(event); if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined); }
      catch { /* one bad subscriber must not affect others */ }
    }
  }
  subscribe(predicate: EventPredicate, handler: EventHandler): () => void {
    const entry = { predicate, handler }; this.subs.add(entry);
    return () => { this.subs.delete(entry); };
  }
  async close(): Promise<void> { this.subs.clear(); }
}

/**
 * PostgreSQL LISTEN/NOTIFY bridge. A dedicated pg.Client (separate from the
 * pool) holds the LISTEN; publish goes through the supplied pool/queryable
 * via pg_notify. On LISTEN drop, reconnects with backoff until close().
 * If no pool is available (demo mode), falls back to local in-memory delivery.
 */
export class PgEventBus implements EventBus {
  private subs = new Set<{ predicate: EventPredicate; handler: EventHandler }>();
  private client: pg.Client | null = null;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private attempt = 0;
  private local: InMemoryEventBus | null = null;
  constructor(private readonly databaseUrl: string | undefined, private readonly publishFn?: { query(text: string, values?: unknown[]): Promise<unknown> }) {
    if (!databaseUrl) this.local = new InMemoryEventBus();
  }
  get subscriberCount(): number { return this.local ? this.local.subscriberCount : this.subs.size; }
  async start(): Promise<void> { if (!this.databaseUrl) return; await this.connect(); }
  private async connect(): Promise<void> {
    if (this.stopped) return;
    let client: pg.Client | null = null;
    try {
      client = new pg.Client({ connectionString: this.databaseUrl });
      await client.connect();
      client.on('notification', (msg) => {
        if (msg.channel !== EVENT_CHANNEL || !msg.payload) return;
        let event: ErwinEvent;
        try { event = JSON.parse(msg.payload) as ErwinEvent; } catch { return; }
        if (!(EVENT_TYPES as readonly string[]).includes(event.type)) return;
        this.deliver(event);
      });
      client.on('error', () => { void this.scheduleReconnect(client); });
      await client.query(`LISTEN ${EVENT_CHANNEL}`);
      this.client = client; this.attempt = 0;
    } catch {
      // Half-open client (e.g. LISTEN failed after connect) must be ended
      // before scheduling reconnect, or it leaks.
      if (client) await client.end().catch(() => undefined);
      this.scheduleReconnect(null);
    }
  }
  private scheduleReconnect(dead: pg.Client | null): void {
    if (this.stopped || this.reconnectTimer) return;
    if (dead) void dead.end().catch(() => undefined);
    if (this.client === dead) this.client = null;
    const delay = Math.min(5000, 250 * 2 ** this.attempt); this.attempt += 1;
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; void this.connect(); }, delay);
    this.reconnectTimer.unref?.();
  }
  private deliver(event: ErwinEvent): void {
    for (const s of [...this.subs]) {
      if (!s.predicate(event)) continue;
      try { const r = s.handler(event); if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined); }
      catch { /* ignore */ }
    }
  }
  async publish(event: ErwinEvent): Promise<void> {
    if (this.local) { this.local.publish(event); return; }
    if (!this.publishFn || !this.databaseUrl) return;
    await this.publishFn.query('SELECT pg_notify($1, $2)', [EVENT_CHANNEL, JSON.stringify(event)]);
  }
  subscribe(predicate: EventPredicate, handler: EventHandler): () => void {
    if (this.local) return this.local.subscribe(predicate, handler);
    const entry = { predicate, handler }; this.subs.add(entry);
    return () => { this.subs.delete(entry); };
  }
  async close(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.client) { const c = this.client; this.client = null; await c.end().catch(() => undefined); }
    this.subs.clear();
    if (this.local) await this.local.close();
  }
}
