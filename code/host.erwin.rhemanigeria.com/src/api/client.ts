// Erwin Host API client. Same-origin by default (VITE_API_BASE_URL
// empty); credentials are always included. Mutations use the server
// double-submit CSRF scheme: cookie `erwin-csrf`, header `X-CSRF-Token`
// (see server web/http.ts requireCsrf and web/host-admin.ts).
// Error envelope: { error: { category, message, correlationId } }.

export type ErrorCategory =
  | 'unauthenticated' | 'forbidden' | 'not_found' | 'validation' | 'conflict'
  | 'rate_limited' | 'provider_unavailable' | 'unavailable' | 'stale_revision' | 'internal';

const STATUS_TO_CATEGORY: Record<number, ErrorCategory> = {
  401: 'unauthenticated', 403: 'forbidden', 404: 'not_found', 422: 'validation',
  409: 'conflict', 429: 'rate_limited', 502: 'provider_unavailable', 503: 'unavailable', 500: 'internal',
};

const CATEGORIES: readonly ErrorCategory[] = [
  'unauthenticated', 'forbidden', 'not_found', 'validation', 'conflict',
  'rate_limited', 'provider_unavailable', 'unavailable', 'stale_revision', 'internal',
];

export class ApiError extends Error {
  readonly category: ErrorCategory;
  readonly status: number;
  readonly correlationId?: string;
  constructor(category: ErrorCategory, message: string, status: number, correlationId?: string) {
    super(message);
    this.name = 'ApiError';
    this.category = category;
    this.status = status;
    this.correlationId = correlationId;
  }
}

export interface HostRoleGrant {
  id: string; role: string; workstream: string | null; documentType: string | null; active: boolean;
  grantedBy?: string | null; grantedByLabel?: string | null; grantedAt?: string | null;
}
export interface HostUser {
  id: string; googleEmail: string; displayName?: string | null; avatarUrl?: string | null; active: boolean; createdAt: string;
  lastLoginAt: string | null; lastActiveAt: string | null;
  suspendedAt: string | null; suspensionReason: string | null;
  roles: HostRoleGrant[];
}
export interface HostUserDetail extends HostUser {
  memberships: { workstream: string; active: boolean }[];
  documentReadGrants: { id: string; documentPath: string; active: boolean }[];
  sessionCount: number;
}
export interface Me { id: string; email: string; displayName: string | null; avatarUrl?: string | null; roles: string[]; workstreams: string[]; active: boolean; }
export interface ListUsersQuery { status?: 'active' | 'invited' | 'suspended'; search?: string; role?: string; limit?: number; cursor?: string; }
export interface UserCounts { total: number; active: number; invited: number; suspended: number; }
export interface PagedResponse<T> { items: T[]; nextCursor?: string; total?: number; }
export type ListUsersResponse = PagedResponse<HostUser> & { counts?: UserCounts };
export interface InviteRoleInput { role: string; workstream?: string | null; documentType?: string | null; }
export interface InviteInput { googleEmail: string; displayName?: string | null; workstreams: string[]; roles: InviteRoleInput[]; reason: string; }
export interface InvitedUser { id: string; googleEmail: string; displayName: string | null; active: boolean; subject: null; emailVerified: boolean; roles: InviteRoleInput[]; workstreams: string[]; }
export interface RoleGrantHistoryEntry {
  id: string; accountId: string; grantId: string | null; role: string;
  workstream: string | null; documentType: string | null;
  action: 'granted' | 'revoked'; effectiveAt: string;
  changedByAccountId: string | null; reason: string | null;
}
export interface HistoryQuery { from?: string; to?: string; limit?: number; cursor?: string; }
export type HistoryResponse = PagedResponse<RoleGrantHistoryEntry>;
export interface Reconstruction {
  roles: { id: string | null; role: string; workstream: string | null; documentType: string | null; active: boolean }[];
  workstreamGrants: string[]; documentReadGrants: string[];
}
export interface GrantRoleInput { role: string; workstream?: string | null; documentType?: string | null; reason: string; }
export interface PreviewBase { userId: string; roles: HostRoleGrant[]; workstreams: string[]; }
export interface PreviewDashboard extends PreviewBase { openTaskCount: number; tasks: unknown[]; conversations: unknown[]; }
export interface PreviewTasks extends PreviewBase { tasks: unknown[]; }
export interface PreviewConversations extends PreviewBase { conversations: unknown[]; }
export interface ErrorEvent {
  id: string; accountId: string | null; correlationId: string; source: 'server' | 'web';
  route: string | null; category: string | null; message: string;
  statusCode: number | null; occurredAt: string;
}
export interface ErrorEventDetail extends ErrorEvent { accountEmail?: string; }
export interface ErrorsQuery { accountId?: string; category?: string; source?: 'server' | 'web'; severity?: '5xx' | '4xx'; from?: string; to?: string; limit?: number; cursor?: string; }
export interface ErrorCounts { all: number; critical: number; warning: number; affectedUsers: number; }
export type ErrorsResponse = PagedResponse<ErrorEvent> & { counts?: ErrorCounts };
export interface FeatureFlag { key: string; enabled: boolean; description: string | null; updatedAt: string; updatedByAccountId: string | null; }
export interface AuditEvent {
  id: string; actorAccountId: string | null; actorKind: string; action: string;
  subjectType: string; subjectId: string; workstream: string | null;
  correlationId: string; createdAt: string; detailHash: string | null;
}
export interface AuditQuery { actorId?: string; action?: string; subjectId?: string; from?: string; to?: string; limit?: number; cursor?: string; }
export type AuditResponse = PagedResponse<AuditEvent> & { total?: number };

export function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  for (const part of document.cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try { return decodeURIComponent(part.slice(eq + 1).trim()); } catch { return part.slice(eq + 1).trim(); }
    }
  }
  return undefined;
}

// Display status derived from server fields only. The API has no subject
// field, so "invited" cannot be distinguished from "not yet logged in"
// beyond lastLoginAt: a non-suspended user who has never logged in is
// shown as "Invited / Pending"; once lastLoginAt is set they are Active.
export function deriveUserStatus(user: Pick<HostUser, 'active' | 'suspendedAt' | 'lastLoginAt'>): 'Active' | 'Invited / Pending' | 'Suspended' {
  if (!user.active || user.suspendedAt !== null) return 'Suspended';
  if (user.lastLoginAt === null) return 'Invited / Pending';
  return 'Active';
}

const ROLE_LABELS: Record<string, string> = {
  contributor: 'Contributor',
  decision_approver: 'Decision Approver',
  host_admin: 'Host Admin',
  team_member: 'Team Member',
  workstream_contributor: 'Workstream Contributor',
  workstream_lead: 'Workstream Lead',
};

export function formatRoleLabel(role: string): string {
  const known = ROLE_LABELS[role];
  if (known) return known;
  return role
    .split('_')
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(d.getDate());
  const month = d.toLocaleString('en-GB', { month: 'short' });
  const year = d.getFullYear();
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return `${day} ${month} ${year} ${time}`;
}

interface ApiClientOptions { baseUrl?: string; fetchFn?: typeof fetch; }

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = options.baseUrl ?? import.meta.env.VITE_API_BASE_URL ?? '';
  const fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    const isMutation = method === 'POST' || method === 'PATCH' || method === 'DELETE';
    const headers = new Headers(init.headers);
    if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (isMutation) {
      const csrf = readCookie('erwin-csrf');
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }
    const response = await fetchFn(`${baseUrl}${path}`, { ...init, method, headers, credentials: 'include' });
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    let data: unknown;
    let parsed = false;
    if (text) {
      try { data = JSON.parse(text) as unknown; parsed = true; } catch { parsed = false; }
    }
    if (!response.ok) {
      if (!parsed) {
        throw new ApiError(STATUS_TO_CATEGORY[response.status] ?? 'internal', 'Unexpected server response', response.status);
      }
      const body = (data ?? {}) as { error?: { category?: unknown; message?: unknown; correlationId?: unknown }; category?: unknown; message?: unknown; correlationId?: unknown };
      const envelope = body.error;
      const pick = (v: unknown): v is string => typeof v === 'string';
      const rawCategory = pick(envelope?.category) ? envelope.category : body.category;
      const category = pick(rawCategory) && (CATEGORIES as string[]).includes(rawCategory)
        ? (rawCategory as ErrorCategory)
        : (STATUS_TO_CATEGORY[response.status] ?? 'internal');
      const correlationId = pick(envelope?.correlationId) ? envelope.correlationId : pick(body.correlationId) ? body.correlationId : undefined;
      throw new ApiError(
        category,
        pick(envelope?.message) ? envelope.message : pick(body.message) ? body.message : `Request failed (${response.status})`,
        response.status,
        correlationId,
      );
    }
    return data as T;
  }

  // Runtime shape check for paged lists: never let pages render undefined.
  async function requestPaged<T>(path: string): Promise<PagedResponse<T>> {
    const data: unknown = await request<unknown>(path);
    if (!data || typeof data !== 'object' || !Array.isArray((data as { items?: unknown }).items)) {
      throw new ApiError('unavailable', 'Unexpected list response shape', 503);
    }
    const nextCursor = (data as { nextCursor?: unknown }).nextCursor;
    if (nextCursor !== undefined && typeof nextCursor !== 'string') {
      throw new ApiError('unavailable', 'Unexpected list response shape', 503);
    }
    return data as PagedResponse<T>;
  }

  return {
    getMe: () => request<Me>('/api/me'),
    listUsers: (query: ListUsersQuery = {}) => {
      const params = new URLSearchParams();
      if (query.status) params.set('status', query.status);
      if (query.search) params.set('search', query.search);
      if (query.role) params.set('role', query.role);
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.cursor) params.set('cursor', query.cursor);
      const qs = params.toString();
      return requestPaged<HostUser>(`/api/host/users${qs ? `?${qs}` : ''}`) as Promise<ListUsersResponse>;
    },
    getUser: (id: string) => request<HostUserDetail>(`/api/host/users/${encodeURIComponent(id)}`),
    inviteUser: (input: InviteInput) => request<InvitedUser>('/api/host/users/invite', { method: 'POST', body: JSON.stringify(input) }),
    suspendUser: (id: string, reason: string) => request<HostUser>(`/api/host/users/${encodeURIComponent(id)}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) }),
    reinstateUser: (id: string, reason: string) => request<HostUser>(`/api/host/users/${encodeURIComponent(id)}/reinstate`, { method: 'POST', body: JSON.stringify({ reason }) }),
    getRoleHistory: (id: string, query: HistoryQuery = {}) => {
      const params = new URLSearchParams();
      if (query.from) params.set('from', query.from);
      if (query.to) params.set('to', query.to);
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.cursor) params.set('cursor', query.cursor);
      const qs = params.toString();
      return requestPaged<RoleGrantHistoryEntry>(`/api/host/users/${encodeURIComponent(id)}/permissions/history${qs ? `?${qs}` : ''}`);
    },
    getPermissionsAt: (id: string, timestamp: string) =>
      request<Reconstruction>(`/api/host/users/${encodeURIComponent(id)}/permissions/at?timestamp=${encodeURIComponent(timestamp)}`),
    grantRole: (id: string, input: GrantRoleInput) =>
      request<RoleGrantHistoryEntry>(`/api/host/users/${encodeURIComponent(id)}/roles`, { method: 'POST', body: JSON.stringify(input) }),
    revokeRole: (id: string, grantId: string, reason: string) =>
      request<RoleGrantHistoryEntry>(`/api/host/users/${encodeURIComponent(id)}/roles/${encodeURIComponent(grantId)}`, { method: 'DELETE', body: JSON.stringify({ reason }) }),
    previewDashboard: (userId: string) => request<PreviewDashboard>(`/api/host/preview/${encodeURIComponent(userId)}/dashboard`),
    previewTasks: (userId: string) => request<PreviewTasks>(`/api/host/preview/${encodeURIComponent(userId)}/tasks`),
    previewConversations: (userId: string) => request<PreviewConversations>(`/api/host/preview/${encodeURIComponent(userId)}/conversations`),
    listErrors: (query: ErrorsQuery = {}) => {
      const params = new URLSearchParams();
      if (query.accountId) params.set('accountId', query.accountId);
      if (query.category) params.set('category', query.category);
      if (query.source) params.set('source', query.source);
      if (query.severity) params.set('severity', query.severity);
      if (query.from) params.set('from', query.from);
      if (query.to) params.set('to', query.to);
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.cursor) params.set('cursor', query.cursor);
      const qs = params.toString();
      return requestPaged<ErrorEvent>(`/api/host/errors${qs ? `?${qs}` : ''}`) as Promise<ErrorsResponse>;
    },
    getError: (id: string) => request<ErrorEventDetail>(`/api/host/errors/${encodeURIComponent(id)}`),
    listAudit: (query: AuditQuery = {}) => {
      const params = new URLSearchParams();
      params.set('actorKind', 'host_admin');
      if (query.actorId) params.set('actorId', query.actorId);
      if (query.action) params.set('action', query.action);
      if (query.subjectId) params.set('subjectId', query.subjectId);
      if (query.from) params.set('from', query.from);
      if (query.to) params.set('to', query.to);
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.cursor) params.set('cursor', query.cursor);
      return requestPaged<AuditEvent>(`/api/host/audit?${params.toString()}`);
    },
    listFeatures: () => request<FeatureFlag[]>('/api/host/features'),
    setFeature: (key: string, enabled: boolean, reason: string) =>
      request<FeatureFlag>(`/api/host/features/${encodeURIComponent(key)}`, { method: 'PATCH', body: JSON.stringify({ enabled, reason }) }),
    logout: () => request<void>('/auth/logout', { method: 'POST' }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
