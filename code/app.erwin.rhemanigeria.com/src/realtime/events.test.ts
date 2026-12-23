import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeAllConnections, connectEvents, parseEvent } from './events';

class MockEventSource {
  static instances: MockEventSource[] = [];
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
  url: string; readyState = 1; onopen: (() => void) | null = null;
  onerror: (() => void) | null = null; onmessage: ((m: MessageEvent) => void) | null = null;
  listeners = new Map<string, ((m: MessageEvent) => void)[]>();
  closed = false;
  constructor(url: string) { this.url = url; MockEventSource.instances.push(this); }
  addEventListener(type: string, fn: (m: MessageEvent) => void) {
    const list = this.listeners.get(type) ?? []; list.push(fn); this.listeners.set(type, list);
  }
  close() { this.closed = true; this.readyState = 2; }
  emit(type: string, payload: unknown) {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const fn of this.listeners.get(type) ?? []) fn({ data } as MessageEvent);
  }
  fireOpen() { this.onopen?.(); }
  fireError(state = 2) { this.readyState = state; this.onerror?.(); }
}

afterEach(() => { closeAllConnections(); MockEventSource.instances = []; vi.useRealTimers(); });

describe('parseEvent', () => {
  it('parses known types and rejects unknown or malformed data', () => {
    expect(parseEvent(JSON.stringify({ type: 'model.status', data: { status: 'degraded' } }))?.type).toBe('model.status');
    expect(parseEvent(JSON.stringify({ type: 'nope' }))).toBeNull();
    expect(parseEvent('not json')).toBeNull();
    expect(parseEvent('')).toBeNull();
  });
});

describe('connectEvents', () => {
  it('dispatches typed events and reports availability', () => {
    const onEvent = vi.fn(); const onAvailable = vi.fn();
    connectEvents('/api/events', { onEvent, onAvailableChange: onAvailable }, MockEventSource as never);
    const source = MockEventSource.instances[0];
    source.fireOpen();
    expect(onAvailable).toHaveBeenCalledWith(true);
    source.emit('model.status', { type: 'model.status', data: { status: 'down' } });
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'model.status' }));
  });

  it('is a singleton per URL and closes only when the last consumer leaves', () => {
    const a = connectEvents('/api/events', {}, MockEventSource as never);
    const b = connectEvents('/api/events', {}, MockEventSource as never);
    expect(MockEventSource.instances).toHaveLength(1);
    a.close();
    expect(MockEventSource.instances[0].closed).toBe(false);
    b.close();
    expect(MockEventSource.instances[0].closed).toBe(true);
  });

  it('marks unavailable on error and schedules a manual reconnect on CLOSED', () => {
    vi.useFakeTimers();
    const onAvailable = vi.fn();
    connectEvents('/api/events', { onAvailableChange: onAvailable }, MockEventSource as never);
    const source = MockEventSource.instances[0];
    source.fireOpen();
    source.fireError(2);
    expect(onAvailable).toHaveBeenCalledWith(false);
    vi.advanceTimersByTime(500);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('/api/events');
  });

  it('stays unavailable when EventSource is missing', () => {
    const onAvailable = vi.fn();
    connectEvents('/api/events', { onAvailableChange: onAvailable }, undefined as never);
    expect(onAvailable).not.toHaveBeenCalledWith(true);
  });
});

describe('401 probe', () => {
  it('stops reconnecting when the probe returns 401', async () => {
    vi.useFakeTimers();
    const onUnauthenticated = vi.fn();
    const fetchFn = vi.fn(async () => new Response('no', { status: 401 }));
    connectEvents('/api/events', { onUnauthenticated }, MockEventSource as never, { fetchFn: fetchFn as never });
    const source = MockEventSource.instances[0];
    source.fireOpen();
    source.fireError(2);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await Promise.resolve();
    expect(onUnauthenticated).toHaveBeenCalled();
    vi.advanceTimersByTime(10000);
    expect(MockEventSource.instances).toHaveLength(1);
  });
});
