// SSE client for the server event streams.
//
// Same-origin EventSource: the browser sends the session cookie automatically
// through the dev proxy / production reverse proxy, so no auth header is
// needed or possible. Server payloads are ID-only (see server
// common/events.ts); response.delta carries metadata only ({sequence, chars})
// and must never be rendered as partial text.
//
// EventSource retries transient drops natively. This wrapper adds:
//  - an `sseAvailable` signal so callers can fall back to polling,
//  - manual reconnect with backoff after native retries give up / the
//    connection closes, capped so a dead stream stays down instead of
//    spinning forever,
//  - one connection per URL (singleton registry): repeated connect calls
//    merge handlers into the existing connection instead of opening
//    duplicates, and the connection closes when the last consumer leaves.

export type EventType =
  | 'connected' | 'heartbeat' | 'request.queued' | 'request.thinking'
  | 'response.delta' | 'response.completed' | 'response.failed'
  | 'task.created' | 'task.updated' | 'model.status';

export const EVENT_TYPES: readonly EventType[] = [
  'connected', 'heartbeat', 'request.queued', 'request.thinking',
  'response.delta', 'response.completed', 'response.failed',
  'task.created', 'task.updated', 'model.status',
];

export interface ErwinEvent {
  type: EventType;
  accountId?: string;
  conversationId?: string;
  requestId?: string;
  operationId?: string;
  taskId?: string;
  timestamp?: string;
  data?: Record<string, unknown>;
}

export type ModelStatusValue = 'available' | 'degraded' | 'down' | 'fallback' | 'unavailable';

export const MODEL_STATUS_VALUES: readonly ModelStatusValue[] = ['available', 'degraded', 'down', 'fallback', 'unavailable'];

export function isModelStatusValue(value: unknown): value is ModelStatusValue {
  return typeof value === 'string' && (MODEL_STATUS_VALUES as readonly string[]).includes(value);
}

export type ConnectionState = 'connecting' | 'open' | 'closed';

export interface EventHandlers {
  onEvent?: (event: ErwinEvent) => void;
  onAvailableChange?: (available: boolean) => void;
  onConnectionState?: (state: ConnectionState) => void;
  onUnauthenticated?: () => void;
}

export interface ConnectOptions {
  fetchFn?: typeof fetch;
}

export interface RealtimeConnection {
  close(): void;
  isAvailable(): boolean;
}

export const APP_EVENTS_URL = '/api/events';
export const conversationEventsUrl = (id: string): string =>
  `/api/conversations/${encodeURIComponent(id)}/events`;

const MAX_MANUAL_RECONNECTS = 5;
const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 8000;

type EventSourceCtor = typeof EventSource;

interface Subscription {
  handlers: EventHandlers;
  ref: () => void;
}

class Connection implements RealtimeConnection {
  private source: EventSource | null = null;
  private available = false;
  private closed = false;
  private stopped = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private subs = new Set<Subscription>();

  constructor(private readonly url: string, private readonly ctor: EventSourceCtor, private readonly options: ConnectOptions = {}) {}

  subscribe(handlers: EventHandlers): RealtimeConnection {
    const sub: Subscription = { handlers, ref: () => undefined };
    sub.ref = () => {
      this.subs.delete(sub);
      if (this.subs.size === 0) this.close();
    };
    this.subs.add(sub);
    if (!this.source) this.open();
    return { close: sub.ref, isAvailable: () => this.available };
  }

  isAvailable(): boolean { return this.available; }

  private setAvailable(value: boolean): void {
    if (this.available === value) return;
    this.available = value;
    for (const sub of this.subs) sub.handlers.onAvailableChange?.(value);
  }

  private setConnectionState(state: ConnectionState): void {
    for (const sub of this.subs) sub.handlers.onConnectionState?.(state);
  }

  private async handleClosedError(): Promise<void> {
    this.setConnectionState('closed');
    // A 401 from the probe means the session is gone: stop reconnecting
    // rather than spinning against an unauthenticated stream.
    if (this.options.fetchFn) {
      try {
        const probe = await this.options.fetchFn('/api/conversations', { credentials: 'include' });
        if (probe.status === 401) { this.stopUnauthenticated(); return; }
      } catch { /* probe failure is transient: fall through to reconnect */ }
    }
    if (this.stopped || this.closed) return;
    this.scheduleReconnect();
  }

  private stopUnauthenticated(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.source) { this.source.onopen = null; this.source.onerror = null; this.source.onmessage = null; this.source.close(); this.source = null; }
    this.setAvailable(false);
    this.setConnectionState('closed');
    const handlers = [...this.subs];
    this.subs.clear();
    registry.delete(this.url);
    for (const sub of handlers) { try { sub.handlers.onUnauthenticated?.(); } catch { /* ignore */ } }
    closeAllConnections();
  }

  private open(): void {
    if (this.closed || this.stopped || this.source) return;
    if (typeof this.ctor !== 'function') { this.setAvailable(false); this.setConnectionState('closed'); return; }
    const source = new this.ctor(this.url);
    this.source = source;
    this.setConnectionState('connecting');
    source.onopen = () => {
      this.reconnectAttempts = 0;
      this.setAvailable(true);
      this.setConnectionState('open');
    };
    source.onerror = () => {
      this.setAvailable(false);
      if (source.readyState === this.ctor.CLOSED) {
        this.source = null;
        void this.handleClosedError();
      } else {
        // Native retry in progress: not definitively down.
        this.setConnectionState('connecting');
      }
    };
    source.onmessage = (message: MessageEvent) => {
      const parsed = parseEvent(message.data);
      if (parsed) this.dispatch(parsed);
    };
    for (const type of EVENT_TYPES) {
      source.addEventListener(type, (message: MessageEvent) => {
        const parsed = parseEvent(message.data);
        if (parsed && parsed.type === type) this.dispatch(parsed);
      });
    }
  }

  private dispatch(event: ErwinEvent): void {
    for (const sub of [...this.subs]) {
      try { sub.handlers.onEvent?.(event); } catch { /* one bad handler must not break others */ }
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.stopped || this.subs.size === 0 || this.reconnectTimer) return;
    if (this.reconnectAttempts >= MAX_MANUAL_RECONNECTS) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed && this.subs.size > 0) this.open();
    }, delay);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.subs.clear();
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.source) {
      // Detach handlers before closing so close-triggered errors do not
      // schedule a reconnect.
      this.source.onopen = null;
      this.source.onerror = null;
      this.source.onmessage = null;
      this.source.close();
      this.source = null;
    }
    this.setAvailable(false);
    registry.delete(this.url);
  }
}

const registry = new Map<string, Connection>();

export function parseEvent(data: unknown): ErwinEvent | null {
  if (typeof data !== 'string' || !data) return null;
  try {
    const parsed = JSON.parse(data) as Partial<ErwinEvent>;
    if (typeof parsed.type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(parsed.type)) return null;
    return parsed as ErwinEvent;
  } catch {
    return null;
  }
}

export function connectEvents(
  url: string,
  handlers: EventHandlers,
  ctor: EventSourceCtor = globalThis.EventSource,
  options: ConnectOptions = {},
): RealtimeConnection {
  let connection = registry.get(url);
  if (!connection) {
    connection = new Connection(url, ctor, options);
    registry.set(url, connection);
  }
  return connection.subscribe(handlers);
}

/** Close every open SSE connection (used on logout). */
export function closeAllConnections(): void {
  for (const connection of [...registry.values()]) connection.close();
  registry.clear();
}
