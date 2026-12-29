// Erwin API client. Same-origin by default (VITE_API_BASE_URL empty);
// credentials are always included. Mutations use the server double-submit
// CSRF scheme: cookie `erwin-csrf`, header `X-CSRF-Token`
// (see server web/http.ts requireCsrf and web/conversations.ts).

export type ErrorCategory =
  | 'unauthenticated' | 'forbidden' | 'not_found' | 'validation' | 'conflict'
  | 'rate_limited' | 'provider_unavailable' | 'unavailable' | 'stale_revision' | 'cancelled' | 'internal';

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

export interface Citation {
  documentId: string;
  title: string;
  status: string | null;
  version: string | null;
  locator: string | null;
}

export interface SourcePreview {
  documentId: string;
  title: string;
  status: string | null;
  version: string | null;
  path: string;
  locator: string | null;
  historical?: boolean;
}

export interface ConversationGroup {
  id: string;
  ownerId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  groupId?: string | null;
  parentConversationId?: string | null;
  branchedFromRequestId?: string | null;
  archivedAt?: string | null;
  createdAt: string;
}

export interface RequestRecord {
  id: string;
  conversationId: string;
  idempotencyKey: string;
  text: string;
  createdAt: string;
  status?: 'queued' | 'running' | 'completed' | 'failed';
  errorCategory?: string | null;
}

export interface WebSource {
  title: string;
  url: string;
  snippet?: string;
}

export interface ResponseRecord {
  id: string;
  requestId: string;
  conversationId: string;
  text: string | null;
  servingModel: string;
  citations: Citation[];
  webSources?: WebSource[];
  degraded: boolean;
  withheld?: boolean;
  createdAt: string;
}

export interface FeatureFlag { key: string; enabled: boolean }
export interface ConversationCompaction {
  id: string;
  conversationId: string;
  throughRequestId: string;
  summaryText: string;
  servingModel: string;
  sourceDocumentIds: string[];
  createdAt: string;
}

export interface ContextUsage {
  usedChars: number;
  maxChars: number;
  ratio: number;
  turnCount: number;
}

export interface ConversationAttachmentMeta {
  id: string;
  conversationId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  classification: 'team' | 'workstream';
  createdAt: string;
}

export interface Me { id: string; email: string; displayName: string | null; avatarUrl?: string | null; roles: string[]; workstreams: string[]; active: boolean; chatModel?: string | null; }

export function formatModelLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'none') return null;
  return trimmed.startsWith('private/') ? trimmed.slice('private/'.length) : trimmed;
}

export interface Operation {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  errorCategory?: ErrorCategory;
  response?: ResponseRecord;
}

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

export function sourceUrl(citation: Citation): string {
  const params = new URLSearchParams();
  if (citation.version) params.set('version', citation.version);
  if (citation.locator) params.set('locator', citation.locator);
  const query = params.toString();
  return `/api/sources/${encodeURIComponent(citation.documentId)}${query ? `?${query}` : ''}`;
}

interface ApiClientOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  onUnauthenticated?: () => void;
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = options.baseUrl ?? import.meta.env.VITE_API_BASE_URL ?? '';
  const fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
  const onUnauthenticated = options.onUnauthenticated ?? (() => {
    if (typeof window !== 'undefined') window.location.assign('/');
  });

  async function request<T>(path: string, init: RequestInit = {}, opts: { suppressUnauthenticatedRedirect?: boolean } = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    const headers = new Headers(init.headers);
    if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (isMutation) {
      const csrf = readCookie('erwin-csrf');
      if (csrf) headers.set('X-CSRF-Token', csrf);
      if (method === 'POST' && !headers.has('Idempotency-Key')) {
        headers.set('Idempotency-Key', crypto.randomUUID());
      }
    }
    const response = await fetchFn(`${baseUrl}${path}`, { ...init, method, headers, credentials: 'include' });
    if (response.status === 401) {
      if (!opts.suppressUnauthenticatedRedirect) onUnauthenticated();
      throw new ApiError('unauthenticated', 'Authentication required', 401);
    }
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
      // Prefer the standard envelope { error: { category, message, correlationId } };
      // fall back to the legacy flat { category, message } shape.
      const body = (data ?? {}) as { error?: { category?: unknown; message?: unknown; correlationId?: unknown }; category?: unknown; message?: unknown };
      const envelope = body.error;
      const pick = (v: unknown): v is string => typeof v === 'string';
      const rawCategory = pick(envelope?.category) ? envelope.category : body.category;
      const category = pick(rawCategory) && (CATEGORIES as string[]).includes(rawCategory)
        ? (rawCategory as ErrorCategory)
        : (STATUS_TO_CATEGORY[response.status] ?? 'internal');
      const message = pick(envelope?.message) ? envelope.message : pick(body.message) ? body.message : `Request failed (${response.status})`;
      throw new ApiError(category, message, response.status, pick(envelope?.correlationId) ? envelope.correlationId : undefined);
    }
    return data as T;
  }

  return {
    getMe: () => request<Me>('/api/me'),
    listConversations: () => request<{ conversations: Conversation[] }>('/api/conversations'),
    getConversation: (id: string) => request<{ conversation: Conversation; requests?: RequestRecord[]; responses: ResponseRecord[]; compaction?: ConversationCompaction | null; contextUsage?: ContextUsage | null; attachments?: ConversationAttachmentMeta[] }>(`/api/conversations/${encodeURIComponent(id)}`),
    compactConversation: (id: string) => request<{ compaction: ConversationCompaction; contextUsage: ContextUsage }>(`/api/conversations/${encodeURIComponent(id)}/compact`, { method: 'POST' }),
    regenerateRequest: (conversationId: string, requestId: string) =>
      request<{ status: string; operationId: string | null; requestId: string }>(
        `/api/conversations/${encodeURIComponent(conversationId)}/requests/${encodeURIComponent(requestId)}/regenerate`,
        { method: 'POST' },
      ),
    branchConversation: (id: string, payload: { fromRequestId: string; mode?: 'inclusive' | 'before'; title?: string }) =>
      request<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(id)}/branch`, { method: 'POST', body: JSON.stringify(payload) }),
    uploadAttachment: (id: string, payload: { filename: string; mimeType?: string; content: string; classification: 'team' | 'workstream' }) =>
      request<ConversationAttachmentMeta>(`/api/conversations/${encodeURIComponent(id)}/attachments`, { method: 'POST', body: JSON.stringify(payload) }),
    deleteAttachment: (id: string, attachmentId: string) =>
      request<void>(`/api/conversations/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`, { method: 'DELETE' }),
    getSource: (citation: Citation) => request<SourcePreview>(sourceUrl(citation)),
    createDecisionDraft: (
      conversationId: string,
      payload: { requestId: string; workstream: string; documentType: string; title: string; content: string; idempotencyKey: string },
    ) => request<{ draft: { id: string; state: string }; taskId: string | null; status: string; excludedFromRetrieval: boolean }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/decision-drafts`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
    createConversation: (title = '') => request<Conversation>('/api/conversations', {
      method: 'POST', body: JSON.stringify({ title }),
    }),
    updateConversation: (id: string, patch: { groupId?: string | null; title?: string; archived?: boolean }) => request<Conversation>(
      `/api/conversations/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),
    listConversationGroups: () => request<{ groups: ConversationGroup[] }>('/api/conversation-groups'),
    createConversationGroup: (name: string) => request<ConversationGroup>('/api/conversation-groups', {
      method: 'POST', body: JSON.stringify({ name }),
    }),
    renameConversationGroup: (id: string, name: string) => request<ConversationGroup>(
      `/api/conversation-groups/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
    ),
    deleteConversationGroup: (id: string) => request<void>(
      `/api/conversation-groups/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
    sendRequest: (conversationId: string, text: string, idempotencyKey?: string, opts?: { webSearch?: boolean }) => {
      const key = idempotencyKey ?? crypto.randomUUID();
      return request<{ status: string; operationId: string | null; requestId: string; replay?: boolean }>(
        `/api/conversations/${encodeURIComponent(conversationId)}/requests`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': key },
          body: JSON.stringify({ text, idempotencyKey: key, ...(opts?.webSearch ? { webSearch: true } : {}) }),
        },
      );
    },
    getOperation: (id: string) => request<Operation>(`/api/operations/${encodeURIComponent(id)}`),
    cancelOperation: (id: string) => request<{ id: string; status: 'failed'; errorCategory: 'cancelled' }>(`/api/operations/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    exportConversation: (id: string) => request<{ conversation: Conversation; responses: ResponseRecord[] }>(`/api/conversations/${encodeURIComponent(id)}/export`),
    deleteConversation: (id: string) => request<void>(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    getFeatures: () => request<{ features: FeatureFlag[] }>('/api/features'),
    logout: () => request<void>('/auth/logout', { method: 'POST' }, { suppressUnauthenticatedRedirect: true }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
