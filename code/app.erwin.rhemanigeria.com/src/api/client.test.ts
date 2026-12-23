import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './client';

function mockResponse(status: number, body?: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as unknown as Response;
}

describe('API client', () => {
  it('sends credentials, CSRF header and idempotency key on mutations', async () => {
    const fetchFn = vi.fn(async () => mockResponse(201, { id: 'c1', ownerId: 'a', title: '', createdAt: 'now' }));
    document.cookie = 'erwin-csrf=test-token';
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch });
    await api.createConversation('Hello');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/conversations');
    expect(init.credentials).toBe('include');
    expect((init.headers as Headers).get('X-CSRF-Token')).toBe('test-token');
    expect((init.headers as Headers).get('Idempotency-Key')).toBeTruthy();
  });

  it('sends an idempotency key in both header and body for requests', async () => {
    const fetchFn = vi.fn(async () => mockResponse(202, { status: 'queued', operationId: 'op1', requestId: 'r1' }));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch });
    await api.sendRequest('c1', 'What is Vision 2040?');
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as { idempotencyKey: string };
    expect((init.headers as Headers).get('Idempotency-Key')).toBe(body.idempotencyKey);
  });

  it('maps {category, message} errors and falls back to status mapping', async () => {
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) =>
      init.method === 'GET' ? mockResponse(429, { category: 'rate_limited', message: 'Slow down' }) : mockResponse(404, {}));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch });
    await expect(api.listConversations()).rejects.toMatchObject({ category: 'rate_limited', status: 429 });
    await expect(api.deleteConversation('missing')).rejects.toBeInstanceOf(ApiError);
    await expect(api.deleteConversation('missing')).rejects.toMatchObject({ category: 'not_found', status: 404 });
  });

  it('sends CSRF header on delete, sendRequest and logout', async () => {
    const fetchFn = vi.fn(async () => mockResponse(204));
    document.cookie = 'erwin-csrf=test-token';
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch });
    await api.deleteConversation('c1');
    await api.sendRequest('c1', 'hi');
    await api.logout();
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    for (const call of calls) {
      expect((call[1].headers as Headers).get('X-CSRF-Token')).toBe('test-token');
    }
    expect(calls[0][0]).toBe('/api/conversations/c1');
    expect(calls[2][0]).toBe('/auth/logout');
  });

  it('maps 401, 403 and 500 categories and non-JSON errors', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('403')) return mockResponse(403, {});
      if (url.includes('500')) return mockResponse(500, {});
      return { status: 503, ok: false, text: async () => 'not json' } as unknown as Response;
    });
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch, onUnauthenticated: () => undefined });
    await expect(api.getConversation('/403')).rejects.toMatchObject({ category: 'forbidden', status: 403 });
    await expect(api.getConversation('/500')).rejects.toMatchObject({ category: 'internal', status: 500 });
    await expect(api.listConversations()).rejects.toMatchObject({ category: 'unavailable', status: 503, message: 'Unexpected server response' });
  });

  it('logout 401 does not call onUnauthenticated', async () => {
    const onUnauthenticated = vi.fn();
    const fetchFn = vi.fn(async () => mockResponse(401, { category: 'unauthenticated', message: 'Authentication required' }));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch, onUnauthenticated });
    await expect(api.logout()).rejects.toMatchObject({ category: 'unauthenticated', status: 401 });
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it('redirects on 401 via onUnauthenticated', async () => {
    const onUnauthenticated = vi.fn();
    const fetchFn = vi.fn(async () => mockResponse(401, { category: 'unauthenticated', message: 'Authentication required' }));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch, onUnauthenticated });
    await expect(api.listConversations()).rejects.toMatchObject({ category: 'unauthenticated' });
    expect(onUnauthenticated).toHaveBeenCalledOnce();
  });
});
