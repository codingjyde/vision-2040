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
    const fetchFn: FetchMock = vi.fn(async () => jsonResponse(200, { items: [] }));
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

  it('accepts flat {category,message,correlationId} error body', async () => {
    const api = createApiClient({ fetchFn: (async () => jsonResponse(422, { category: 'validation', message: 'reason is required', correlationId: 'flat-1' })) as typeof fetch });
    await expect(api.suspendUser('u1', '')).rejects.toMatchObject({ category: 'validation', status: 422, message: 'reason is required', correlationId: 'flat-1' });
    const noCorr = createApiClient({ fetchFn: (async () => jsonResponse(404, { category: 'not_found', message: 'gone' })) as typeof fetch });
    await expect(noCorr.getUser('x')).rejects.toMatchObject({ category: 'not_found', status: 404, message: 'gone' });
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
    const fetchFn: FetchMock = vi.fn(async () => jsonResponse(200, { items: [] }));
    await createApiClient({ fetchFn: fetchFn as unknown as typeof fetch }).listUsers({ status: 'suspended', search: 'ada', role: 'editor', cursor: '2' });
    expect(fetchFn.mock.calls[0]![0]).toBe('/api/host/users?status=suspended&search=ada&role=editor&cursor=2');
  });

  it('revokeRole sends reason in the JSON body with DELETE; grantRole posts body; both with CSRF', async () => {
    document.cookie = 'erwin-csrf=tok';
    const fetchFn: FetchMock = vi.fn(async () => jsonResponse(200, { id: 'h1' }));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch, baseUrl: '' });
    await api.revokeRole('u 1', 'g/1', 'no longer needed');
    expect(fetchFn.mock.calls[0]![0]).toBe('/api/host/users/u%201/roles/g%2F1');
    expect((fetchFn.mock.calls[0]![1] as RequestInit).method).toBe('DELETE');
    expect(JSON.parse(String((fetchFn.mock.calls[0]![1] as RequestInit).body))).toEqual({ reason: 'no longer needed' });
    expect(new Headers((fetchFn.mock.calls[0]![1] as RequestInit).headers).get('X-CSRF-Token')).toBe('tok');
    await api.grantRole('u1', { role: 'editor', workstream: null, documentType: null, reason: 'trial' });
    expect(fetchFn.mock.calls[1]![0]).toBe('/api/host/users/u1/roles');
    expect(JSON.parse(String((fetchFn.mock.calls[1]![1] as RequestInit).body))).toEqual({ role: 'editor', workstream: null, documentType: null, reason: 'trial' });
  });

  it('rejects a paged list response without an items array', async () => {
    const api = createApiClient({ fetchFn: (async () => jsonResponse(200, { users: [] })) as typeof fetch });
    await expect(api.listUsers()).rejects.toMatchObject({ category: 'unavailable', status: 503 });
    const ok = createApiClient({ fetchFn: (async () => jsonResponse(200, { items: [], nextCursor: '2' })) as typeof fetch });
    await expect(ok.listUsers()).resolves.toEqual({ items: [], nextCursor: '2' });
  });

  it('builds history, point-in-time, errors, audit (fixed actorKind) and feature URLs', async () => {
    const fetchFn: FetchMock = vi.fn(async () => jsonResponse(200, { items: [] }));
    const api = createApiClient({ fetchFn: fetchFn as unknown as typeof fetch, baseUrl: '' });
    await api.getRoleHistory('u1', { from: '2026-01-01T00:00:00Z', limit: 10, cursor: '3' });
    expect(fetchFn.mock.calls[0]![0]).toBe('/api/host/users/u1/permissions/history?from=2026-01-01T00%3A00%3A00Z&limit=10&cursor=3');
    await api.getPermissionsAt('u1', '2026-01-01T00:00:00.000Z');
    expect(fetchFn.mock.calls[1]![0]).toContain('/api/host/users/u1/permissions/at?timestamp=');
    await api.listErrors({ accountId: 'a1', source: 'web', limit: 5 });
    expect(fetchFn.mock.calls[2]![0]).toBe('/api/host/errors?accountId=a1&source=web&limit=5');
    await api.listAudit({ actorId: 'a1' });
    expect(fetchFn.mock.calls[3]![0]).toBe('/api/host/audit?actorKind=host_admin&actorId=a1');
    await api.setFeature('flag_x', false, 'off');
    expect(fetchFn.mock.calls[4]![0]).toBe('/api/host/features/flag_x');
    expect((fetchFn.mock.calls[4]![1] as RequestInit).method).toBe('PATCH');
    expect(JSON.parse(String((fetchFn.mock.calls[4]![1] as RequestInit).body))).toEqual({ enabled: false, reason: 'off' });
  });

  it('deriveUserStatus uses server fields only', () => {
    expect(deriveUserStatus({ active: true, suspendedAt: null, lastLoginAt: '2026-01-01' })).toBe('Active');
    expect(deriveUserStatus({ active: true, suspendedAt: null, lastLoginAt: null })).toBe('Invited / Pending');
    expect(deriveUserStatus({ active: false, suspendedAt: '2026-01-01', lastLoginAt: '2026-01-01' })).toBe('Suspended');
    expect(deriveUserStatus({ active: false, suspendedAt: null, lastLoginAt: null })).toBe('Suspended');
  });
});
