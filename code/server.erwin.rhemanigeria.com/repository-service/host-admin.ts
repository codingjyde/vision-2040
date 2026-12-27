// Host DevOps admin data access (Chunk 1, stores only; routes are Chunk 2).
// Spec: specs/001-system-architecture/contracts/host-admin-api.md
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { conflict, forbidden, notFound, validationError } from '../common/errors.js';
import { takeHostAdminLock, takeApproverLock, takeSessionLock } from '../common/lock-order.js';
import type { AuditEvent } from '../common/audit.js';
export type HostAuditEvent = Omit<AuditEvent, 'id' | 'createdAt'>;
export interface HostQueryLike { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>; }
/** Throws 409 if removing the target (or the excluded grant) would leave no usable host_admin. */
export async function assertNotLastHostAdmin(client: HostQueryLike, accountId: string, opts: { excludeGrantId?: string } = {}): Promise<void> {
  if (opts.excludeGrantId) {
    const { rows } = await client.query<Record<string, unknown>>("SELECT COUNT(DISTINCT a.id) AS n FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = 'host_admin' AND g.id <> $1 WHERE a.active AND a.email_verified AND a.subject IS NOT NULL AND a.issuer IS NOT NULL AND a.approval_record IS NOT NULL AND a.suspended_at IS NULL", [opts.excludeGrantId]);
    if (Number(rows[0]?.n ?? 0) === 0) throw conflict('Cannot remove last active host_admin');
    return;
  }
  const { rows: target } = await client.query<Record<string, unknown>>("SELECT 1 FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = 'host_admin' WHERE a.id = $1 AND a.active AND a.email_verified AND a.subject IS NOT NULL AND a.issuer IS NOT NULL AND a.approval_record IS NOT NULL AND a.suspended_at IS NULL LIMIT 1", [accountId]);
  if (!target[0]) return;
  const { rows } = await client.query<Record<string, unknown>>("SELECT COUNT(DISTINCT a.id) AS n FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = 'host_admin' WHERE a.active AND a.email_verified AND a.subject IS NOT NULL AND a.issuer IS NOT NULL AND a.approval_record IS NOT NULL AND a.suspended_at IS NULL", []);
  if (Number(rows[0]?.n ?? 0) <= 1) throw conflict('Cannot remove last active host_admin');
}
export function scrubErrorMessage(message: string): string {
  let out = message.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  out = out.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[redacted]');
  out = out.replace(/("(?:token|api[_-]?key|apikey|password|passwd|secret|access[_-]?token|refresh[_-]?token|id[_-]?token)"\s*:\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1"[redacted]"');
  out = out.replace(/('(?:token|api[_-]?key|apikey|password|passwd|secret|access[_-]?token|refresh[_-]?token|id[_-]?token)'\s*:\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1'[redacted]'");
  out = out.replace(/\b(token|api[_-]?key|apikey|password|passwd|secret|access[_-]?token|refresh[_-]?token|id[_-]?token)\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/gi, '$1=[redacted]');
  out = out.replace(/\b[0-9a-fA-F]{32,}\b/g, '[redacted]');
  out = out.replace(/\b[A-Za-z0-9+/]{40,}={0,2}\b/g, '[redacted]');
  return out;
}
function cleanErrorInput(input: Omit<ErrorEvent, 'id' | 'occurredAt'>): Record<string, unknown> {
  const redacted = redactHostPayload(input) as Record<string, unknown>;
  // Discard any caller-supplied context after redaction; only scrubbed message is stored.
  if (redacted.context !== undefined) void redactHostPayload(redacted.context);
  redacted.message = scrubErrorMessage(String(redacted.message ?? ''));
  return redacted;
}
import { redactHostPayload } from '../web/host-redact.js';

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
export interface RoleGrantHistoryEntry {
  id: string; accountId: string; grantId: string | null; role: string;
  workstream: string | null; documentType: string | null;
  action: 'granted' | 'revoked'; effectiveAt: string;
  changedByAccountId: string | null; reason: string | null;
}
export interface ErrorEvent {
  id: string; accountId: string | null; correlationId: string; source: 'server' | 'web';
  route: string | null; category: string | null; message: string;
  statusCode: number | null; occurredAt: string;
}
export interface FeatureFlag { key: string; enabled: boolean; description: string | null; updatedAt: string; updatedByAccountId: string | null; }
export interface Reconstruction {
  roles: { id: string | null; role: string; workstream: string | null; documentType: string | null; active: boolean }[];
  // workstreamGrants: distinct workstreams of active grants (non-null only).
  // documentReadGrants: distinct documentType values of active grants (non-null only).
  workstreamGrants: string[]; documentReadGrants: string[];
}
export interface ListUsersOptions { status?: 'active' | 'invited' | 'suspended'; search?: string; role?: string; limit?: number; cursor?: string; }
export interface UserCounts { total: number; active: number; invited: number; suspended: number; }
export interface HistoryOptions { from?: string; to?: string; limit?: number; cursor?: string; }
export interface ErrorListOptions { accountId?: string; category?: string; source?: string; severity?: '5xx' | '4xx'; from?: string; to?: string; limit?: number; cursor?: string; }
export interface ErrorCounts { all: number; critical: number; warning: number; affectedUsers: number; }
export interface GrantRoleInput { accountId: string; grantId?: string; role: string; workstream?: string | null; documentType?: string | null; reason: string; actorId: string; }

export const DEFAULT_FEATURE_FLAGS: FeatureFlag[] = [
  { key: 'conversations_enabled', enabled: true, description: 'Allow submitting new Requests; existing history remains readable when off.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'sse_realtime', enabled: true, description: 'Enable SSE live updates; clients fall back to polling when off.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'streaming_responses', enabled: true, description: 'Enable stream: true in HttpGateway when supported by the provider.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'decision_drafts', enabled: false, description: 'Gate decision draft creation and approval submission until the retrieval gate passes.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'tasks_approvals', enabled: true, description: 'Allow approve, reject and comment actions on assigned Tasks.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'knowledge_capture', enabled: false, description: 'Enable conversation-to-draft capture suggestion cards (FR-043).', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'byom', enabled: false, description: 'Enable Bring Your Own Model gateway access (FR-028).', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'web_search', enabled: false, description: 'Enable opt-in controlled internet access (web_search and fetch_url tools).', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'notifications_email', enabled: false, description: 'Enable outbound ZeptoMail urgent, digest and escalation emails.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'pdf_ocr', enabled: true, description: 'Enable local OCR fallback during background PDF indexing.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
  { key: 'maintenance_mode', enabled: false, description: 'Show a read-only banner in the main app and block mutations.', updatedAt: new Date(0).toISOString(), updatedByAccountId: null },
];

export interface HostAdminStore {
  listUsers(opts: ListUsersOptions): Promise<{ users: HostUser[]; nextCursor?: string; total?: number; counts?: UserCounts }>;
  getUser(id: string): Promise<HostUserDetail | null>;
  suspendUser(id: string, reason: string, actorId: string): Promise<HostUser>;
  reinstateUser(id: string, reason: string, actorId: string): Promise<HostUser>;
  listRoleHistory(accountId: string, opts?: HistoryOptions): Promise<{ entries: RoleGrantHistoryEntry[]; nextCursor?: string }>;
  reconstructAt(accountId: string, timestamp: string): Promise<Reconstruction>;
  grantRole(input: GrantRoleInput): Promise<RoleGrantHistoryEntry>;
  revokeRole(accountId: string, grantId: string, reason: string, actorId: string): Promise<RoleGrantHistoryEntry>;
  hasActiveHostAdmin(accountId: string): Promise<boolean>;
  countActiveHostAdmins(): Promise<number>;
  listErrorEvents(opts?: ErrorListOptions): Promise<{ events: ErrorEvent[]; nextCursor?: string; total?: number; counts?: ErrorCounts }>;
  getErrorEvent(id: string): Promise<ErrorEvent | null>;
  recordErrorEvent(input: Omit<ErrorEvent, 'id' | 'occurredAt'>): Promise<ErrorEvent>;
  listFeatureFlags(): Promise<FeatureFlag[]>;
  getFeatureFlag(key: string): Promise<FeatureFlag | null>;
  setFeatureFlag(key: string, enabled: boolean, actorId: string, auditEvent?: HostAuditEvent): Promise<FeatureFlag>;
  previewDashboard(userId: string): Promise<Record<string, unknown>>;
  previewTasks(userId: string): Promise<Record<string, unknown>>;
  previewConversations(userId: string): Promise<Record<string, unknown>>;
  touchLastLogin(accountId: string): Promise<void>;
  touchLastActive(accountId: string, now?: Date): Promise<void>;
  revokeAllSessions(accountId: string): Promise<void>;
}

function paginate<T>(items: T[], limit = 50, cursor?: string): { items: T[]; nextCursor?: string } {
  const clamped = Math.min(Math.max(limit, 1), 200);
  const offset = cursor ? Number(cursor) || 0 : 0;
  const slice = items.slice(offset, offset + clamped);
  const next = offset + clamped < items.length ? String(offset + clamped) : undefined;
  return next ? { items: slice, nextCursor: next } : { items: slice };
}

export function reconstructFromHistory(entries: RoleGrantHistoryEntry[], timestamp: string): Reconstruction {
  const upto = entries.filter((e) => e.effectiveAt <= timestamp)
    .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));
  const byKey = new Map<string, RoleGrantHistoryEntry>();
  for (const e of upto) byKey.set(e.grantId ?? `${e.role}|${e.workstream ?? ''}|${e.documentType ?? ''}`, e);
  const roles = [...byKey.values()].filter((e) => e.action === 'granted')
    .map((e) => ({ id: e.grantId, role: e.role, workstream: e.workstream, documentType: e.documentType, active: true }));
  return {
    roles,
    workstreamGrants: [...new Set(roles.map((r) => r.workstream).filter((v): v is string => !!v))],
    documentReadGrants: [...new Set(roles.map((r) => r.documentType).filter((v): v is string => !!v))],
  };
}

export interface InMemoryHostAdminSeed {
  users?: HostUser[]; history?: RoleGrantHistoryEntry[]; errorEvents?: ErrorEvent[];
  flags?: FeatureFlag[]; grants?: HostRoleGrant[];
  memberships?: { accountId: string; workstream: string; active: boolean }[];
  documentReadGrants?: { accountId: string; id: string; documentPath: string; active: boolean }[];
  /** Seedable open-task counts (statuses 'open' or 'pending') per user id, for previewDashboard parity with Pg. */
  taskCounts?: Record<string, number>;
}

export class InMemoryHostAdminStore implements HostAdminStore {
  users = new Map<string, HostUser>();
  history: RoleGrantHistoryEntry[] = [];
  errorEvents: ErrorEvent[] = [];
  flags = new Map<string, FeatureFlag>();
  // accountId -> set of live session ids (test helper via addSession).
  private sessions = new Map<string, Set<string>>();
  private memberships = new Map<string, { workstream: string; active: boolean }[]>();
  private docReadGrants = new Map<string, { id: string; documentPath: string; active: boolean }[]>();
  private taskCounts: Record<string, number> = {};

  constructor(seed: InMemoryHostAdminSeed = {}) {
    for (const u of seed.users ?? []) this.users.set(u.id, structuredClone(u));
    this.history = structuredClone(seed.history ?? []);
    this.errorEvents = structuredClone(seed.errorEvents ?? []);
    for (const f of seed.flags ?? DEFAULT_FEATURE_FLAGS) this.flags.set(f.key, structuredClone(f));
    // Seed grants have no account id, so they can only be attached when a
    // single user is seeded; with multiple users, callers set user.roles.
    if (seed.grants?.length && this.users.size === 1) {
      const only = [...this.users.values()][0]!;
      only.roles.push(...structuredClone(seed.grants));
    }
    for (const m of seed.memberships ?? []) {
      const arr = this.memberships.get(m.accountId) ?? []; arr.push({ workstream: m.workstream, active: m.active }); this.memberships.set(m.accountId, arr);
    }
    for (const g of seed.documentReadGrants ?? []) {
      const arr = this.docReadGrants.get(g.accountId) ?? []; arr.push({ id: g.id, documentPath: g.documentPath, active: g.active }); this.docReadGrants.set(g.accountId, arr);
    }
    this.taskCounts = { ...(seed.taskCounts ?? {}) };
  }

  addSession(accountId: string, sessionId: string): void {
    let set = this.sessions.get(accountId); if (!set) { set = new Set(); this.sessions.set(accountId, set); }
    set.add(sessionId);
  }
  sessionIds(accountId: string): string[] { return [...(this.sessions.get(accountId) ?? [])]; }

  private mustGet(id: string): HostUser {
    const u = this.users.get(id); if (!u) throw notFound('Account not found'); return u;
  }

  async listUsers(opts: ListUsersOptions) {
    const all = [...this.users.values()];
    const counts: UserCounts = {
      total: all.length,
      active: all.filter((u) => u.active && u.lastLoginAt !== null).length,
      invited: all.filter((u) => u.active && u.lastLoginAt === null).length,
      suspended: all.filter((u) => !u.active).length,
    };
    let items = all;
    if (opts.status === 'active') items = items.filter((u) => u.active && u.lastLoginAt !== null);
    if (opts.status === 'invited') items = items.filter((u) => u.active && u.lastLoginAt === null);
    if (opts.status === 'suspended') items = items.filter((u) => !u.active);
    if (opts.search) { const q = opts.search.toLowerCase(); items = items.filter((u) => u.id.toLowerCase().includes(q) || u.googleEmail.toLowerCase().includes(q)); }
    if (opts.role) items = items.filter((u) => u.roles.some((r) => r.active && r.role === opts.role));
    items.sort((a, b) => a.googleEmail.localeCompare(b.googleEmail) || a.id.localeCompare(b.id));
    const total = items.length;
    const { items: page, nextCursor } = paginate(structuredClone(items), opts.limit, opts.cursor);
    for (const u of page) u.roles = u.roles.filter((r) => r.active);
    return { ...(nextCursor ? { users: page, nextCursor } : { users: page }), total, counts };
  }
  async getUser(id: string): Promise<HostUserDetail | null> {
    const u = this.users.get(id); if (!u) return null;
    const clone = structuredClone(u); clone.roles = clone.roles.filter((r) => r.active);
    return { ...clone,
      memberships: structuredClone((this.memberships.get(id) ?? []).filter((m) => m.active)),
      documentReadGrants: structuredClone((this.docReadGrants.get(id) ?? []).filter((g) => g.active)),
      sessionCount: this.sessions.get(id)?.size ?? 0 };
  }
  async suspendUser(id: string, reason: string, actorId: string): Promise<HostUser> {
    const u = this.mustGet(id);
    if (u.active && u.roles.some((r) => r.active && r.role === 'host_admin')) {
      const remaining = [...this.users.values()].filter((o) => o.id !== id && o.active && o.roles.some((r) => r.active && r.role === 'host_admin')).length;
      if (remaining === 0) throw conflict('Cannot suspend last active host_admin');
    }
    const now = new Date().toISOString();
    u.active = false; u.suspendedAt = now; u.suspensionReason = reason;
    await this.revokeAllSessions(id);
    const out = structuredClone(u); out.roles = out.roles.filter((r) => r.active); return out;
  }
  async reinstateUser(id: string, reason: string, actorId: string): Promise<HostUser> {
    const u = this.mustGet(id); u.active = true; u.suspendedAt = null; u.suspensionReason = null;
    const out = structuredClone(u); out.roles = out.roles.filter((r) => r.active); return out;
  }
  async listRoleHistory(accountId: string, opts: HistoryOptions = {}) {
    let items = this.history.filter((e) => e.accountId === accountId)
      .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));
    if (opts.from) items = items.filter((e) => e.effectiveAt >= opts.from!);
    if (opts.to) items = items.filter((e) => e.effectiveAt <= opts.to!);
    const { items: page, nextCursor } = paginate(structuredClone(items), opts.limit, opts.cursor);
    return nextCursor ? { entries: page, nextCursor } : { entries: page };
  }
  async reconstructAt(accountId: string, timestamp: string) {
    return reconstructFromHistory(this.history.filter((e) => e.accountId === accountId), timestamp);
  }
  async grantRole(input: GrantRoleInput): Promise<RoleGrantHistoryEntry> {
    const u = this.mustGet(input.accountId);
    const ws = input.workstream ?? null, dt = input.documentType ?? null;
    if (u.roles.some((r) => r.active && r.role === input.role && r.workstream === ws && r.documentType === dt)) throw conflict('Role grant already active for this scope');
    if (input.role === 'decision_approver') {
      const other = [...this.users.values()].some((o) => o.id !== input.accountId && o.roles.some((r) => r.active && r.role === 'decision_approver'));
      if (other) throw conflict('A decision_approver is already bound (Decision 0004)');
    }
    // Re-grant after revoke: reactivate the inactive grant for this scope
    // (the Pg unique index is non-partial), preserving its id.
    const inactive = u.roles.find((r) => !r.active && r.role === input.role && r.workstream === ws && r.documentType === dt);
    const grantId = inactive ? inactive.id : (input.grantId ?? randomUUID());
    if (inactive) inactive.active = true;
    else u.roles.push({ id: grantId, role: input.role, workstream: ws, documentType: dt, active: true });
    const entry: RoleGrantHistoryEntry = { id: randomUUID(), accountId: input.accountId, grantId, role: input.role, workstream: ws, documentType: dt, action: 'granted', effectiveAt: new Date().toISOString(), changedByAccountId: input.actorId, reason: input.reason };
    this.history.push(entry); return structuredClone(entry);
  }
  async revokeRole(accountId: string, grantId: string, reason: string, actorId: string): Promise<RoleGrantHistoryEntry> {
    const u = this.mustGet(accountId);
    const grant = u.roles.find((r) => r.id === grantId); if (!grant || !grant.active) throw notFound('Role grant not found');
    if (grant.role === 'host_admin') {
      const remaining = [...this.users.values()].filter((o) => o.active && o.roles.some((r) => r.active && r.role === 'host_admin' && r.id !== grantId)).length;
      if (remaining === 0) throw conflict('Cannot revoke last active host_admin');
    }
    grant.active = false;
    const entry: RoleGrantHistoryEntry = { id: randomUUID(), accountId, grantId, role: grant.role, workstream: grant.workstream, documentType: grant.documentType, action: 'revoked', effectiveAt: new Date().toISOString(), changedByAccountId: actorId, reason };
    this.history.push(entry); return structuredClone(entry);
  }
  async hasActiveHostAdmin(accountId: string) {
    const u = this.users.get(accountId); return !!u?.active && u.roles.some((r) => r.active && r.role === 'host_admin');
  }
  async countActiveHostAdmins() {
    return [...this.users.values()].filter((u) => u.active && u.roles.some((r) => r.active && r.role === 'host_admin')).length;
  }
  async listErrorEvents(opts: ErrorListOptions = {}) {
    let items = [...this.errorEvents].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    if (opts.accountId) items = items.filter((e) => e.accountId === opts.accountId);
    if (opts.category) items = items.filter((e) => e.category === opts.category);
    if (opts.source) items = items.filter((e) => e.source === opts.source);
    if (opts.from) items = items.filter((e) => e.occurredAt >= opts.from!);
    if (opts.to) items = items.filter((e) => e.occurredAt <= opts.to!);
    const counts: ErrorCounts = {
      all: items.length,
      critical: items.filter((e) => e.statusCode !== null && e.statusCode >= 500).length,
      warning: items.filter((e) => e.statusCode !== null && e.statusCode >= 400 && e.statusCode < 500).length,
      affectedUsers: new Set(items.map((e) => e.accountId ?? '').filter(Boolean)).size,
    };
    if (opts.severity === '5xx') items = items.filter((e) => e.statusCode !== null && e.statusCode >= 500);
    if (opts.severity === '4xx') items = items.filter((e) => e.statusCode !== null && e.statusCode >= 400 && e.statusCode < 500);
    const total = items.length;
    const { items: page, nextCursor } = paginate(structuredClone(items).map((e) => ({ ...e, message: scrubErrorMessage(e.message) })), opts.limit, opts.cursor);
    return nextCursor ? { events: page, nextCursor, total, counts } : { events: page, total, counts };
  }
  async getErrorEvent(id: string) { const e = this.errorEvents.find((x) => x.id === id); return e ? { ...structuredClone(e), message: scrubErrorMessage(e.message) } : null; }
  async recordErrorEvent(input: Omit<ErrorEvent, 'id' | 'occurredAt'>): Promise<ErrorEvent> {
    const redacted = cleanErrorInput(input);
    const event: ErrorEvent = {
      id: randomUUID(), accountId: (redacted.accountId as string | null) ?? null,
      correlationId: String(redacted.correlationId), source: (redacted.source as 'server' | 'web') ?? 'server',
      route: (redacted.route as string | null) ?? null, category: (redacted.category as string | null) ?? null,
      message: String(redacted.message ?? ''), statusCode: (redacted.statusCode as number | null) ?? null,
      occurredAt: new Date().toISOString(),
    };
    this.errorEvents.push(event); return structuredClone(event);
  }
  async listFeatureFlags() { return structuredClone([...this.flags.values()]); }
  async getFeatureFlag(key: string) { const f = this.flags.get(key); return f ? structuredClone(f) : null; }
  async setFeatureFlag(key: string, enabled: boolean, actorId: string) {
    const f = this.flags.get(key); if (!f) throw validationError(`Unknown feature flag: ${key}`);
    f.enabled = enabled; f.updatedAt = new Date().toISOString(); f.updatedByAccountId = actorId; return structuredClone(f);
  }
  private previewBase(userId: string) {
    const u = this.users.get(userId);
    return { userId, roles: u ? structuredClone(u.roles.filter((r) => r.active)) : [], workstreams: u ? [...new Set(u.roles.filter((r) => r.active && r.workstream).map((r) => r.workstream!))] : [] };
  }
  async previewDashboard(userId: string) { return { ...this.previewBase(userId), openTaskCount: this.taskCounts[userId] ?? 0, tasks: [], conversations: [] }; }
  async previewTasks(userId: string) { return { ...this.previewBase(userId), tasks: [] }; }
  async previewConversations(userId: string) { return { ...this.previewBase(userId), conversations: [] }; }
  async touchLastLogin(accountId: string) { const u = this.users.get(accountId); if (u) u.lastLoginAt = new Date().toISOString(); }
  async touchLastActive(accountId: string, now: Date = new Date()) {
    const u = this.users.get(accountId); if (!u) return;
    if (!u.lastActiveAt || new Date(u.lastActiveAt).getTime() < now.getTime() - 5 * 60 * 1000) u.lastActiveAt = now.toISOString();
  }
  async revokeAllSessions(accountId: string) { this.sessions.set(accountId, new Set()); }
}

// --- PostgreSQL -------------------------------------------------------------
type Row = Record<string, unknown>;
const s = (r: Row, k: string) => r[k] as string;
const bn = (r: Row, k: string) => (r[k] as string | null);
const ts = (r: Row, k: string) => (r[k] instanceof Date ? (r[k] as Date).toISOString() : bn(r, k));

async function assertActorActiveHostAdmin(q: HostQueryLike, actorId: string): Promise<void> {
  const { rows } = await q.query<Record<string, unknown>>("SELECT 1 FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = 'host_admin' WHERE a.id = $1 AND a.active AND a.email_verified AND a.subject IS NOT NULL AND a.issuer IS NOT NULL AND a.approval_record IS NOT NULL AND a.suspended_at IS NULL LIMIT 1", [actorId]);
  if (!rows[0]) throw forbidden('Acting admin is no longer an active host_admin');
}
export class PgHostAdminStore implements HostAdminStore {
  constructor(private readonly pool: pg.Pool) {}
  /** Test hook: replace the audit insert inside a host transaction. */
  auditInsertHook?: (q: HostQueryLike, event: HostAuditEvent) => Promise<void>;
  private async auditInTx(q: HostQueryLike, event?: HostAuditEvent): Promise<void> {
    if (!event) return;
    if (this.auditInsertHook) return this.auditInsertHook(q, event);
    await q.query('INSERT INTO audit_events (id, actor_account_id, actor_kind, action, subject_type, subject_id, workstream, correlation_id, detail_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [randomUUID(), event.actorAccountId, event.actorKind, event.action, event.subjectType, event.subjectId, event.workstream, event.correlationId, event.detailHash]);
  }

  private toUser(r: Row, roles: HostRoleGrant[] = []): HostUser {
    return {
      id: s(r, 'id'),
      googleEmail: s(r, 'google_email'),
      displayName: bn(r, 'display_name'),
      avatarUrl: bn(r, 'avatar_url'),
      active: r.active as boolean,
      createdAt: ts(r, 'created_at') ?? '',
      lastLoginAt: ts(r, 'last_login_at'),
      lastActiveAt: ts(r, 'last_active_at'),
      suspendedAt: ts(r, 'suspended_at'),
      suspensionReason: bn(r, 'suspension_reason'),
      roles,
    };
  }
  private async rolesFor(accountId: string): Promise<HostRoleGrant[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT g.id, g.role, g.workstream, g.document_type, g.active, g.granted_by, g.granted_at,
              COALESCE(NULLIF(ga.display_name, ''), ga.google_email, g.granted_by) AS granted_by_label
       FROM role_grants g
       LEFT JOIN accounts ga ON ga.id = g.granted_by
       WHERE g.account_id = $1 AND g.active
       ORDER BY g.role`,
      [accountId],
    );
    return rows.map((r) => ({
      id: s(r, 'id'),
      role: s(r, 'role'),
      workstream: bn(r, 'workstream'),
      documentType: bn(r, 'document_type'),
      active: r.active as boolean,
      grantedBy: bn(r, 'granted_by'),
      grantedByLabel: bn(r, 'granted_by_label'),
      grantedAt: ts(r, 'granted_at'),
    }));
  }

  async listUsers(opts: ListUsersOptions) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const offset = opts.cursor ? Number(opts.cursor) || 0 : 0;
    const params: unknown[] = []; const where: string[] = [];
    if (opts.status === 'active') where.push('a.active = true AND a.last_login_at IS NOT NULL');
    if (opts.status === 'invited') where.push('a.active = true AND a.last_login_at IS NULL');
    if (opts.status === 'suspended') where.push('a.active = false');
    if (opts.search) { params.push(`%${opts.search}%`); where.push(`(a.id ILIKE $${params.length} OR a.google_email ILIKE $${params.length})`); }
    let rows: Row[] = [];
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    if (opts.role) {
      params.push(opts.role);
      rows = (await this.pool.query<Row>(`SELECT DISTINCT a.* FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = $${params.length} ${whereSql} ORDER BY a.google_email, a.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit + 1, offset])).rows;
    } else {
      rows = (await this.pool.query<Row>(`SELECT a.* FROM accounts a ${whereSql} ORDER BY a.google_email, a.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit + 1, offset])).rows;
    }
    const hasMore = rows.length > limit; if (hasMore) rows = rows.slice(0, limit);
    const users: HostUser[] = [];
    for (const r of rows) users.push(this.toUser(r, await this.rolesFor(s(r, 'id'))));
    const countQuery = opts.role
      ? this.pool.query<Row>(`SELECT COUNT(DISTINCT a.id)::int AS total FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = $${params.length} ${whereSql}`, params)
      : this.pool.query<Row>(`SELECT COUNT(*)::int AS total FROM accounts a ${whereSql}`, params);
    const globalCountsQuery = this.pool.query<Row>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE active = true AND last_login_at IS NOT NULL)::int AS active,
              COUNT(*) FILTER (WHERE active = true AND last_login_at IS NULL)::int AS invited,
              COUNT(*) FILTER (WHERE active = false)::int AS suspended
       FROM accounts`,
    );
    const [filteredCountRes, globalCountsRes] = await Promise.all([countQuery, globalCountsQuery]);
    const total = Number(filteredCountRes.rows[0]?.total ?? users.length);
    const gRow = globalCountsRes.rows[0];
    const counts: UserCounts | undefined = gRow ? {
      total: Number(gRow.total ?? 0),
      active: Number(gRow.active ?? 0),
      invited: Number(gRow.invited ?? 0),
      suspended: Number(gRow.suspended ?? 0),
    } : undefined;
    return { ...(hasMore ? { users, nextCursor: String(offset + limit) } : { users }), total, ...(counts ? { counts } : {}) };
  }
  async getUser(id: string): Promise<HostUserDetail | null> {
    const { rows } = await this.pool.query<Row>('SELECT * FROM accounts WHERE id = $1', [id]);
    if (!rows[0]) return null;
    const [memberships, docGrants, sessions] = await Promise.all([
      this.pool.query<Row>('SELECT workstream, active FROM memberships WHERE account_id = $1 AND active ORDER BY workstream', [id]),
      this.pool.query<Row>('SELECT id, document_path, active FROM document_read_grants WHERE account_id = $1 AND active ORDER BY document_path', [id]),
      this.pool.query<Row>('SELECT COUNT(*) AS n FROM sessions WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > now()', [id]),
    ]);
    return { ...this.toUser(rows[0], await this.rolesFor(id)),
      memberships: memberships.rows.map((r) => ({ workstream: s(r, 'workstream'), active: r.active as boolean })),
      documentReadGrants: docGrants.rows.map((r) => ({ id: s(r, 'id'), documentPath: s(r, 'document_path'), active: r.active as boolean })),
      sessionCount: Number(sessions.rows[0]?.n ?? 0) };
  }
  async suspendUser(id: string, reason: string, actorId: string, auditEvent?: HostAuditEvent): Promise<HostUser> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Lock order: host-admin global -> session (target).
      await takeHostAdminLock(client as never);
      await takeSessionLock(client as never, id);
      await assertActorActiveHostAdmin(client, actorId);
      await assertNotLastHostAdmin(client, id);
      const { rows } = await client.query<Row>('UPDATE accounts SET active = false, suspended_at = now(), suspension_reason = $2 WHERE id = $1 RETURNING *', [id, reason]);
      if (!rows[0]) throw notFound('Account not found');
      await client.query('UPDATE sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL', [id]);
      await this.auditInTx(client, auditEvent);
      await client.query('COMMIT');
      return this.toUser(rows[0], await this.rolesFor(id));
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  async reinstateUser(id: string, _reason: string, actorId: string, auditEvent?: HostAuditEvent): Promise<HostUser> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await takeHostAdminLock(client as never);
      await takeSessionLock(client as never, id);
      await assertActorActiveHostAdmin(client, actorId);
      const { rows } = await client.query<Row>('UPDATE accounts SET active = true, suspended_at = NULL, suspension_reason = NULL WHERE id = $1 RETURNING *', [id]);
      if (!rows[0]) throw notFound('Account not found');
      await this.auditInTx(client, auditEvent);
      await client.query('COMMIT');
      return this.toUser(rows[0], await this.rolesFor(id));
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  private toHistory(r: Row): RoleGrantHistoryEntry {
    return { id: s(r, 'id'), accountId: s(r, 'account_id'), grantId: bn(r, 'grant_id'), role: s(r, 'role'), workstream: bn(r, 'workstream'), documentType: bn(r, 'document_type'), action: r.action as 'granted' | 'revoked', effectiveAt: ts(r, 'effective_at') ?? '', changedByAccountId: bn(r, 'changed_by_account_id'), reason: bn(r, 'reason') };
  }
  async listRoleHistory(accountId: string, opts: HistoryOptions = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const offset = opts.cursor ? Number(opts.cursor) || 0 : 0;
    const params: unknown[] = [accountId]; const where = ['account_id = $1'];
    if (opts.from) { params.push(opts.from); where.push(`effective_at >= $${params.length}`); }
    if (opts.to) { params.push(opts.to); where.push(`effective_at <= $${params.length}`); }
    const { rows } = await this.pool.query<Row>(`SELECT * FROM role_grant_history WHERE ${where.join(' AND ')} ORDER BY effective_at, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit + 1, offset]);
    const hasMore = rows.length > limit; if (hasMore) rows.splice(limit);
    return hasMore ? { entries: rows.map((r) => this.toHistory(r)), nextCursor: String(offset + limit) } : { entries: rows.map((r) => this.toHistory(r)) };
  }
  async reconstructAt(accountId: string, timestamp: string) {
    const { rows } = await this.pool.query<Row>('SELECT * FROM role_grant_history WHERE account_id = $1 AND effective_at <= $2 ORDER BY effective_at, id', [accountId, timestamp]);
    return reconstructFromHistory(rows.map((r) => this.toHistory(r)), timestamp);
  }
  async grantRole(input: GrantRoleInput, auditEvent?: HostAuditEvent): Promise<RoleGrantHistoryEntry> {
    const grantId = input.grantId ?? randomUUID();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Lock order (common/lock-order.ts): host-admin global -> approver
      // (only for decision_approver) -> session (target account). The
      // host-admin lock is held to COMMIT so actor recheck is serialised
      // with suspend/revoke/reinstate.
      await takeHostAdminLock(client as never);
      if (input.role === 'decision_approver') await takeApproverLock(client as never);
      await takeSessionLock(client as never, input.accountId);
      await assertActorActiveHostAdmin(client, input.actorId);
      const acct = await client.query('SELECT 1 FROM accounts WHERE id = $1', [input.accountId]);
      if (!acct.rows[0]) throw notFound('Account not found');
      const dup = await client.query<Row>('SELECT 1 FROM role_grants WHERE account_id = $1 AND role = $2 AND workstream IS NOT DISTINCT FROM $3 AND document_type IS NOT DISTINCT FROM $4 AND active', [input.accountId, input.role, input.workstream ?? null, input.documentType ?? null]);
      if (dup.rows[0]) throw conflict('Role grant already active for this scope');
      if (input.role === 'decision_approver') {
        const cnt = await client.query<Row>("SELECT COUNT(DISTINCT account_id) AS n FROM role_grants WHERE role = 'decision_approver' AND active AND account_id <> $1", [input.accountId]);
        if (Number(cnt.rows[0]?.n ?? 0) >= 1) throw conflict('A decision_approver is already bound (Decision 0004)');
      }
      // Re-grant after revoke: reactivate an inactive grant for this scope
      // instead of inserting (role_grants_scope_key is non-partial).
      const inactive = await client.query<Row>('SELECT id FROM role_grants WHERE account_id = $1 AND role = $2 AND workstream IS NOT DISTINCT FROM $3 AND document_type IS NOT DISTINCT FROM $4 AND NOT active ORDER BY id LIMIT 1', [input.accountId, input.role, input.workstream ?? null, input.documentType ?? null]);
      if (inactive.rows[0]) {
        const existingId = s(inactive.rows[0], 'id');
        await client.query('UPDATE role_grants SET active = true, granted_by = $2, granted_at = now() WHERE id = $1', [existingId, input.actorId]);
        const { rows } = await client.query<Row>('INSERT INTO role_grant_history (id, account_id, grant_id, role, workstream, document_type, action, changed_by_account_id, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *', [randomUUID(), input.accountId, existingId, input.role, input.workstream ?? null, input.documentType ?? null, 'granted', input.actorId, input.reason]);
        await this.auditInTx(client, auditEvent);
        await client.query('COMMIT');
        return this.toHistory(rows[0]!);
      }
      await client.query('INSERT INTO role_grants (id, account_id, role, workstream, document_type, active, granted_by) VALUES ($1,$2,$3,$4,$5,true,$6)', [grantId, input.accountId, input.role, input.workstream ?? null, input.documentType ?? null, input.actorId]);
      const { rows } = await client.query<Row>('INSERT INTO role_grant_history (id, account_id, grant_id, role, workstream, document_type, action, changed_by_account_id, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *', [randomUUID(), input.accountId, grantId, input.role, input.workstream ?? null, input.documentType ?? null, 'granted', input.actorId, input.reason]);
      await this.auditInTx(client, auditEvent);
      await client.query('COMMIT');
      return this.toHistory(rows[0]!);
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      const code = (e as { code?: string }).code;
      if (code === '23503') throw notFound('Account not found');
      if (code === '23505') throw conflict('Role grant already exists');
      throw e;
    } finally { client.release(); }
  }
  async revokeRole(accountId: string, grantId: string, reason: string, actorId: string, auditEvent?: HostAuditEvent): Promise<RoleGrantHistoryEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await takeHostAdminLock(client as never);
      await takeSessionLock(client as never, accountId);
      await assertActorActiveHostAdmin(client, actorId);
      const { rows: existing } = await client.query<Row>('SELECT * FROM role_grants WHERE id = $1 AND account_id = $2 AND active', [grantId, accountId]);
      if (!existing[0]) throw notFound('Role grant not found');
      if (s(existing[0], 'role') === 'host_admin') await assertNotLastHostAdmin(client, accountId, { excludeGrantId: grantId });
      const { rows } = await client.query<Row>('UPDATE role_grants SET active = false WHERE id = $1 AND account_id = $2 AND active RETURNING *', [grantId, accountId]);
      if (!rows[0]) throw notFound('Role grant not found');
      const grant = rows[0];
      const { rows: h } = await client.query<Row>('INSERT INTO role_grant_history (id, account_id, grant_id, role, workstream, document_type, action, changed_by_account_id, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *', [randomUUID(), accountId, grantId, s(grant, 'role'), bn(grant, 'workstream'), bn(grant, 'document_type'), 'revoked', actorId, reason]);
      await this.auditInTx(client, auditEvent);
      await client.query('COMMIT'); return this.toHistory(h[0]!);
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  async hasActiveHostAdmin(accountId: string) {
    const { rows } = await this.pool.query<Row>("SELECT 1 FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = 'host_admin' WHERE a.id = $1 AND a.active AND a.email_verified AND a.subject IS NOT NULL AND a.issuer IS NOT NULL AND a.approval_record IS NOT NULL AND a.suspended_at IS NULL LIMIT 1", [accountId]);
    return rows.length > 0;
  }
  async countActiveHostAdmins() {
    const { rows } = await this.pool.query<Row>("SELECT COUNT(DISTINCT a.id) AS n FROM accounts a JOIN role_grants g ON g.account_id = a.id AND g.active AND g.role = 'host_admin' WHERE a.active AND a.email_verified AND a.subject IS NOT NULL AND a.issuer IS NOT NULL AND a.approval_record IS NOT NULL AND a.suspended_at IS NULL");
    return Number(rows[0]?.n ?? 0);
  }
  private toError(r: Row): ErrorEvent {
    return { id: s(r, 'id'), accountId: bn(r, 'account_id'), correlationId: s(r, 'correlation_id'), source: r.source as 'server' | 'web', route: bn(r, 'route'), category: bn(r, 'category'), message: scrubErrorMessage(s(r, 'message')), statusCode: (r.status_code as number | null) ?? null, occurredAt: ts(r, 'occurred_at') ?? '' };
  }
  async listErrorEvents(opts: ErrorListOptions = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const offset = opts.cursor ? Number(opts.cursor) || 0 : 0;
    const params: unknown[] = []; const where: string[] = [];
    if (opts.accountId) { params.push(opts.accountId); where.push(`account_id = $${params.length}`); }
    if (opts.category) { params.push(opts.category); where.push(`category = $${params.length}`); }
    if (opts.source) { params.push(opts.source); where.push(`source = $${params.length}`); }
    if (opts.from) { params.push(opts.from); where.push(`occurred_at >= $${params.length}`); }
    if (opts.to) { params.push(opts.to); where.push(`occurred_at <= $${params.length}`); }
    const baseWhereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows: cRows } = await this.pool.query<{ all_count: number; critical_count: number; warning_count: number; affected_users: number }>(
      `SELECT COUNT(*)::int AS all_count,
              COUNT(*) FILTER (WHERE status_code >= 500)::int AS critical_count,
              COUNT(*) FILTER (WHERE status_code >= 400 AND status_code < 500)::int AS warning_count,
              COUNT(DISTINCT account_id) FILTER (WHERE account_id IS NOT NULL)::int AS affected_users
       FROM error_events ${baseWhereSql}`,
      params,
    );
    const counts: ErrorCounts = {
      all: Number(cRows[0]?.all_count ?? 0),
      critical: Number(cRows[0]?.critical_count ?? 0),
      warning: Number(cRows[0]?.warning_count ?? 0),
      affectedUsers: Number(cRows[0]?.affected_users ?? 0),
    };
    const pageWhere = [...where];
    if (opts.severity === '5xx') pageWhere.push('status_code >= 500');
    if (opts.severity === '4xx') pageWhere.push('status_code >= 400 AND status_code < 500');
    const whereSql = pageWhere.length ? `WHERE ${pageWhere.join(' AND ')}` : '';
    const total = opts.severity === '5xx' ? counts.critical : opts.severity === '4xx' ? counts.warning : counts.all;
    const { rows } = await this.pool.query<Row>(`SELECT * FROM error_events ${whereSql} ORDER BY occurred_at DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit + 1, offset]);
    const hasMore = rows.length > limit; if (hasMore) rows.splice(limit);
    return hasMore ? { events: rows.map((r) => this.toError(r)), nextCursor: String(offset + limit), total, counts } : { events: rows.map((r) => this.toError(r)), total, counts };
  }
  async getErrorEvent(id: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM error_events WHERE id = $1', [id]); return rows[0] ? this.toError(rows[0]) : null; }
  async recordErrorEvent(input: Omit<ErrorEvent, 'id' | 'occurredAt'>): Promise<ErrorEvent> {
    const redacted = cleanErrorInput(input);
    const { rows } = await this.pool.query<Row>('INSERT INTO error_events (id, account_id, correlation_id, source, route, category, message, status_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
      [randomUUID(), (redacted.accountId as string | null) ?? null, String(redacted.correlationId), String(redacted.source ?? 'server'), (redacted.route as string | null) ?? null, (redacted.category as string | null) ?? null, String(redacted.message ?? ''), (redacted.statusCode as number | null) ?? null]);
    return this.toError(rows[0]!);
  }
  private toFlag(r: Row): FeatureFlag {
    return { key: s(r, 'key'), enabled: r.enabled as boolean, description: bn(r, 'description'), updatedAt: ts(r, 'updated_at') ?? '', updatedByAccountId: bn(r, 'updated_by_account_id') };
  }
  async listFeatureFlags() { const { rows } = await this.pool.query<Row>('SELECT * FROM feature_flags ORDER BY key'); return rows.map((r) => this.toFlag(r)); }
  async getFeatureFlag(key: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM feature_flags WHERE key = $1', [key]); return rows[0] ? this.toFlag(rows[0]) : null; }
  async setFeatureFlag(key: string, enabled: boolean, actorId: string, auditEvent?: HostAuditEvent) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await takeHostAdminLock(client as never);
      await assertActorActiveHostAdmin(client, actorId);
      const { rows } = await client.query<Row>('UPDATE feature_flags SET enabled = $2, updated_at = now(), updated_by_account_id = $3 WHERE key = $1 RETURNING *', [key, enabled, actorId]);
      if (!rows[0]) throw validationError(`Unknown feature flag: ${key}`);
      await this.auditInTx(client, auditEvent);
      await client.query('COMMIT');
      return this.toFlag(rows[0]);
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  private async previewBase(userId: string) {
    const roles = await this.rolesFor(userId);
    return { userId, roles, workstreams: [...new Set(roles.filter((r) => r.workstream).map((r) => r.workstream!))] };
  }
  async previewDashboard(userId: string) {
    const openTasks = Number((await this.pool.query<Row>("SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = $1 AND status IN ('open','pending')", [userId])).rows[0]?.n ?? 0);
    return { ...(await this.previewBase(userId)), openTaskCount: openTasks, tasks: [], conversations: [] };
  }
  async previewTasks(userId: string) {
    const tasks = (await this.pool.query<Row>("SELECT id, status FROM tasks WHERE assignee_id = $1 ORDER BY created_at DESC LIMIT 50", [userId])).rows.map((r) => ({ id: s(r, 'id'), status: s(r, 'status') }));
    return { ...(await this.previewBase(userId)), tasks };
  }
  async previewConversations(userId: string) {
    const conversations = (await this.pool.query<Row>('SELECT id, title, created_at, updated_at FROM conversations WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 50', [userId])).rows.map((r) => ({ id: s(r, 'id'), title: s(r, 'title'), createdAt: ts(r, 'created_at') ?? '', updatedAt: ts(r, 'updated_at') ?? '' }));
    return { ...(await this.previewBase(userId)), conversations };
  }
  async touchLastLogin(accountId: string) { await this.pool.query('UPDATE accounts SET last_login_at = now() WHERE id = $1', [accountId]); }
  async touchLastActive(accountId: string, _now?: Date) {
    await this.pool.query("UPDATE accounts SET last_active_at = now() WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < now() - interval '5 minutes')", [accountId]);
  }
  async revokeAllSessions(accountId: string) { await this.pool.query('UPDATE sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL', [accountId]); }
}
