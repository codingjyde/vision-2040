import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createApiClient, deriveUserStatus } from './client';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}
type FetchMock = ReturnType<typeof vi.fn<(input: string, init?: RequestInit) => Promise<Response>>>;
const envelope = (status: number, category: string, message: string) =>
  jsonResponse(status, { error: { category, message, correlationId: 'corr-1' } });

beforeEach(() => { document.cookie = 'erwin-csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT'; });

describe('API client', () => {
  it('sends X-CSRF-Token from the erwin-csrf cookie on mutations only', async () => {
    document.cookie = 'erwin-csrf=test-token';
    const fetchFn: FetchMock = vi.fn(async () => jsonResponse(200, { users: [] }));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch, baseUrl: '' });
    await api.listUsers();
    const getHeaders = new Headers((fetchFn.mock.calls[0]![1] as RequestInit).headers);
    expect(getHeaders.has('X-CSRF-Token')).toBe(false);
    await api.suspendUser('u1', 'reason');
    const postHeaders = new Headers((fetchFn.mock.calls[1]![1] as RequestInit).headers);
    expect(postHeaders.get('X-CSRF-Token')).toBe('test-token');
    expect((fetchFn.mock.calls[1]![1] as RequestInit).credentials).toBe('include');
  });

  it('maps the error envelope to a typed ApiError with correlation id', async () => {
    const api = createApiClient({ fetchFn: (async () => envelope(422, 'validation', 'reason is required')) as typeof fetch });
    await expect(api.suspendUser('u1', '')).rejects.toMatchObject({ category: 'validation', status: 422, message: 'reason is required', correlationId: 'corr-1' });
  });

  it('distinguishes 401 unauthenticated from 403 forbidden', async () => {
    const unauth = createApiClient({ fetchFn: (async () => envelope(401, 'unauthenticated', 'Authentication required')) as typeof fetch });
    await expect(unauth.getMe()).rejects.toMatchObject({ category: 'unauthenticated', status: 401 });
    const forbidden = createApiClient({ fetchFn: (async () => envelope(403, 'forbidden', 'Host admin required')) as typeof fetch });
    await expect(forbidden.listUsers()).rejects.toMatchObject({ category: 'forbidden', status: 403 });
  });

  it('falls back to the status category for non-JSON error bodies', async () => {
    const api = createApiClient({ fetchFn: (async () => new Response('not json', { status: 500 })) as typeof fetch });
    await expect(api.getMe()).rejects.toMatchObject({ category: 'internal', status: 500 });
  });

  it('builds listUsers query params', async () => {
    const fetchFn: FetchMock = vi.fn(async () => jsonResponse(200, { users: [] }));
    await createApiClient({ fetchFn: fetchFn as unknown as typeof fetch }).listUsers({ status: 'suspended', search: 'ada', role: 'editor', cursor: '2' });
    expect(fetchFn.mock.calls[0]![0]).toBe('/api/host/users?status=suspended&search=ada&role=editor&cursor=2');
  });

  it('deriveUserStatus uses server fields only', () => {
    expect(deriveUserStatus({ active: true, suspendedAt: null, lastLoginAt: '2026-01-01' })).toBe('Active');
    expect(deriveUserStatus({ active: true, suspendedAt: null, lastLoginAt: null })).toBe('Invited / Pending');
    expect(deriveUserStatus({ active: false, suspendedAt: '2026-01-01', lastLoginAt: '2026-01-01' })).toBe('Suspended');
    expect(deriveUserStatus({ active: false, suspendedAt: null, lastLoginAt: null })).toBe('Suspended');
  });
});
