// Host DevOps admin routes (Chunk 2). Spec: specs/001-system-architecture/contracts/host-admin-api.md
// Fail-closed: nothing registers when deps.enabled === false. main.ts only
// calls registerHostAdminRoutes when config.hostAdminEnabled && pool.
// Guard: requireAccount (throws unauthenticated on failure) then
// store.hasActiveHostAdmin(id). Both InMemory and Pg implementations check
// the account's `active` flag as part of that query, so a suspended account
// with a stale grant is rejected without a second getUser query.
// Audit: Pg mutations write mutation + audit in one transaction via
// txAudit; in-memory fallback stores audit after the mutation succeeds
// (documented limitation). Host-admin session TTL is enforced in guard()
// when deps.hostAdminSessionTtlSeconds is set. Feature-flag toggles do not
// push events to clients (no suitable EventType); main.ts may pass
// deps.onFeatureToggled, currently undefined.
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import { AppError, unauthenticated, forbidden, notFound, validationError, badRequest, AppError as AE } from '../common/errors.js';
import { hashDetail, recordAudit, type AuditStore, type PgAuditStoreFilters } from '../common/audit.js';
import { publishSafe, makeEvent, type EventBus } from '../common/events.js';
import { PgHostAdminStore, type HostAdminStore, type HostAuditEvent } from '../repository-service/host-admin.js';
import { inviteByEmail, type ProvisionStore } from '../repository-service/provision-account.js';
import { PgIdentityStore } from '../repository-service/pg-stores.js';
import { requireCsrf, errorEnvelope } from './http.js';
import { redactHostPayload, isPublicFeatureKey } from './host-redact.js';
import type { EmailSender } from '../worker/zeptomail.js';
import { sendUserInvitedEmail, sendAccountSuspendedEmail, sendAccountReinstatedEmail } from '../worker/account-emails.js';

export interface HostAccount { id: string; session?: { csrfToken: string; createdAt?: string } }
export interface HostAdminDeps {
  store: HostAdminStore;
  inviteStore?: ProvisionStore;
  audit: AuditStore;
  requireAccount(req: FastifyRequest): Promise<HostAccount>;
  eventBus?: EventBus;
  enabled?: boolean | undefined;
  hostAdminSessionTtlSeconds?: number;
  onFeatureToggled?: (key: string, enabled: boolean) => void;
  emailSender?: EmailSender;
  baseUrl?: string;
}

export function hostHeaders(req: FastifyRequest, reply: FastifyReply): void {
  reply.header('Cache-Control', 'no-store');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('X-Correlation-Id', req.id);
}
export function hostErrorHandler(err: unknown, req: FastifyRequest, reply: FastifyReply): FastifyReply {
  hostHeaders(req, reply);
  const e = errorEnvelope(err, req);
  return reply.code(e.statusCode).send(e.body);
}
/** Records a sanitised error_events row (best-effort; never masks the response). */
export async function recordHostErrorEvent(deps: HostAdminDeps, err: unknown, req: FastifyRequest): Promise<void> {
  try {
    const e = errorEnvelope(err, req);
    let accountId: string | null = null;
    try { accountId = (await deps.requireAccount(req)).id; } catch { accountId = null; }
    const route = req.routeOptions?.url ?? (req.url ? req.url.split('?')[0] : null) ?? null;
    await deps.store.recordErrorEvent({ accountId, correlationId: req.id, source: 'server', route, category: e.body.error.category, message: e.body.error.message, statusCode: e.statusCode });
  } catch { /* recording must not mask the error response */ }
}
export function hostNotFoundHandler(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  hostHeaders(req, reply);
  return reply.code(404).send({ error: { category: 'not_found', message: 'Not found', correlationId: req.id } });
}

function parseLimit(q: Record<string, unknown>): number {
  const n = typeof q.limit === 'string' ? Number(q.limit) : undefined;
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n!), 1), 200) : 50;
}
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
function isValidCalendarDate(y: number, m: number, d: number): boolean { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; }
function isIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(v);
  if (!m) return false;
  if (!isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]))) return false;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || (m[6] !== undefined && Number(m[6]) > 59))) return false;
  return !Number.isNaN(Date.parse(v));
}
export function auditCursorOf(q: Record<string, unknown>): string | undefined {
  if (typeof q.cursor !== 'string' || !q.cursor) return undefined;
  if (/^\d+$/.test(q.cursor)) throw badRequest('cursor is invalid');
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([^\s\x00-\x1F\x7F]+)$/.exec(q.cursor);
  if (m && isIsoDate(m[1]!)) return q.cursor;
  throw badRequest('cursor is invalid');
}
export function cursorOf(q: Record<string, unknown>): string | undefined {
  if (typeof q.cursor !== 'string' || !q.cursor) return undefined;
  if (/^\d+$/.test(q.cursor)) return q.cursor;
  throw badRequest('cursor is invalid'); // keyset cursors are rejected on offset endpoints
}
function dateParam(q: Record<string, unknown>, k: string): string | undefined {
  const v = str(q, k);
  if (v === undefined) return undefined;
  if (!isIsoDate(v)) throw badRequest(`${k} must be a valid ISO-8601 date`);
  return v;
}
function str(q: Record<string, unknown>, k: string): string | undefined {
  return typeof q[k] === 'string' && q[k] ? q[k] as string : undefined;
}
function bodyOf(req: FastifyRequest): Record<string, unknown> {
  return (req.body ?? {}) as Record<string, unknown>;
}
function requireReason(req: FastifyRequest, source?: Record<string, unknown>): string {
  const r = source?.reason ?? bodyOf(req).reason;
  if (typeof r !== 'string' || !r.trim()) throw validationError('reason is required');
  return r;
}
function onlyDefined<T extends Record<string, unknown>>(o: T): Partial<T> {
  const out = {} as Partial<T>;
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k as keyof T] = v as T[keyof T];
  return out;
}
function paged(items: unknown[], nextCursor?: string): Record<string, unknown> {
  return nextCursor ? { items, nextCursor } : { items };
}
// Preview rate limit: 30/min per admin, in-memory. Not distributed.
const previewBuckets = new Map<string, { count: number; resetAt: number }>();
function checkPreviewRate(adminId: string): void {
  const now = Date.now(); const b = previewBuckets.get(adminId);
  if (!b || now >= b.resetAt) { previewBuckets.set(adminId, { count: 1, resetAt: now + 60_000 }); return; }
  if (++b.count > 30) throw new AE('rate_limited', 'Preview rate limit exceeded');
}

export function registerHostAdminRoutes(app: FastifyInstance, deps: HostAdminDeps): void {
  if (deps.enabled !== true) return;
  const { store, audit } = deps;

  const guard = async (req: FastifyRequest): Promise<HostAccount> => {
    let account: HostAccount;
    try { account = await deps.requireAccount(req); }
    catch (e) { if (e instanceof AppError && e.category === 'unauthenticated') throw e; throw unauthenticated(); }
    if (deps.hostAdminSessionTtlSeconds && account.session?.createdAt && Date.now() - Date.parse(account.session.createdAt) > deps.hostAdminSessionTtlSeconds * 1000) throw unauthenticated('Host admin session expired');
    if (!(await store.hasActiveHostAdmin(account.id))) throw forbidden('Host admin required');
    return account;
  };
  const doAudit = async (req: FastifyRequest, account: HostAccount, action: string, subjectType: string, subjectId: string, detail?: unknown) =>
    recordAudit(audit, { actorAccountId: account.id, actorKind: 'host_admin', action, subjectType, subjectId, workstream: null, correlationId: req.id }, detail);
  // Pg mutations write mutation + history + audit in one transaction; other
  // stores fall back to mutate-then-audit (documented limitation).
  const txAudit = (req: FastifyRequest, account: HostAccount, action: string, subjectType: string, subjectId: string, detail?: unknown): HostAuditEvent | undefined =>
    store instanceof PgHostAdminStore ? { actorAccountId: account.id, actorKind: 'host_admin', action, subjectType, subjectId, workstream: null, correlationId: req.id, detailHash: detail === undefined ? null : hashDetail(detail) } : undefined;
  const send = (reply: FastifyReply, data: unknown, status = 200) => reply.code(status).send(redactHostPayload(data));
  // Fail closed: unlike web/http requireCsrf (used elsewhere, tolerant of a
  // missing session), host mutations require a session. Denials are audited
  // best-effort; an audit failure must not mask the 403.
  const csrf = async (req: FastifyRequest, account: HostAccount, deniedAction = 'csrf.denied', subjectId = '') => {
    try {
      if (!account.session) throw forbidden('Anti-forgery check failed');
      requireCsrf(req, account);
    } catch (e) {
      try { await doAudit(req, account, deniedAction, 'user', subjectId); } catch { /* denial still returns 403 */ }
      throw e;
    }
  };

  app.get('/api/host/users', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const q = req.query as Record<string, unknown>;
    const status = q.status === 'active' || q.status === 'invited' || q.status === 'suspended' ? q.status : undefined;
    const r = await store.listUsers(onlyDefined({ status, search: str(q, 'search'), role: str(q, 'role'), limit: parseLimit(q), cursor: cursorOf(q) }) as Parameters<typeof store.listUsers>[0]);
    await doAudit(req, account, 'users.list', 'users', '', { status, role: str(q, 'role') });
    return send(reply, { ...paged(r.users, r.nextCursor), ...(r.total !== undefined ? { total: r.total } : {}), ...(r.counts ? { counts: r.counts } : {}) });
  });
  app.post('/api/host/users/invite', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req);
    await csrf(req, account, 'user.invite.denied', '');
    const b = bodyOf(req);
    if (!deps.inviteStore) throw new AE('unavailable', 'Invite provisioning is not configured');
    if (typeof b.googleEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.googleEmail.trim())) throw validationError('googleEmail (valid email) is required');
    if (b.displayName !== undefined && b.displayName !== null && typeof b.displayName !== 'string') throw validationError('displayName must be a string');
    if (!Array.isArray(b.workstreams) || !b.workstreams.every((w) => typeof w === 'string' && w.trim())) throw validationError('workstreams (array of strings) is required');
    if (!Array.isArray(b.roles) || !b.roles.length) throw validationError('roles (non-empty array) is required');
    const roles = b.roles.map((r) => {
      if (typeof r === 'string' && r.trim()) return { role: r, workstream: null as string | null, documentType: null as string | null };
      if (r && typeof r === 'object' && typeof (r as Record<string, unknown>).role === 'string' && (r as Record<string, unknown>).role) {
        const o = r as Record<string, unknown>;
        return { role: o.role as string, workstream: typeof o.workstream === 'string' ? o.workstream : null, documentType: typeof o.documentType === 'string' ? o.documentType : null };
      }
      throw validationError('roles entries must be role names or { role, workstream?, documentType? }');
    });
    const reason = requireReason(req);
    const inviteAudit = deps.inviteStore instanceof PgIdentityStore ? txAudit(req, account, 'user.invited', 'user', '') : undefined;
    const invited = await inviteByEmail(deps.inviteStore, {
      googleEmail: b.googleEmail.toLowerCase(), displayName: typeof b.displayName === 'string' ? b.displayName : null,
      workstreams: b.workstreams as string[], roles, reason, invitedBy: account.id,
      ...(inviteAudit ? { audit: inviteAudit } : {}),
    });
    if (!inviteAudit) await doAudit(req, account, 'user.invited', 'user', invited.id, { googleEmail: invited.googleEmail, reason });
    if (deps.emailSender) {
      void store.getUser(account.id).then((actor) => sendUserInvitedEmail(deps.emailSender, {
        to: invited.googleEmail,
        recipientName: invited.displayName ?? null,
        roles,
        invitedBy: actor?.googleEmail || account.id,
        ...(deps.baseUrl ? { baseUrl: deps.baseUrl } : {}),
        idempotencyKey: `user-invited:${invited.id}`,
      })).catch(() => undefined);
    }
    return send(reply, {
      id: invited.id, googleEmail: invited.googleEmail, displayName: invited.displayName ?? null,
      active: invited.active, subject: null, emailVerified: false, roles, workstreams: b.workstreams,
    }, 201);
  });
  app.get('/api/host/users/:id', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id;
    const user = await store.getUser(id); if (!user) throw notFound('Account not found');
    await doAudit(req, account, 'users.get', 'user', id);
    return send(reply, user);
  });
  app.post('/api/host/users/:id/suspend', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id;
    await csrf(req, account, 'user.suspend.denied', id); const reason = requireReason(req);
    if (id === account.id) { try { await doAudit(req, account, 'user.suspend.denied', 'user', id); } catch {} throw forbidden('Cannot suspend your own account'); }
    const ev = txAudit(req, account, 'user.suspended', 'user', id, { reason });
    const user = await (store as PgHostAdminStore).suspendUser(id, reason, account.id, ev);
    if (!ev) await doAudit(req, account, 'user.suspended', 'user', id, { reason });
    publishSafe(deps.eventBus, makeEvent('session.revoked', { accountId: id }));
    if (deps.emailSender && user.googleEmail) {
      void sendAccountSuspendedEmail(deps.emailSender, {
        to: user.googleEmail,
        recipientName: null,
        reason,
        ...(deps.baseUrl ? { baseUrl: deps.baseUrl } : {}),
        idempotencyKey: `account-suspended:${id}:${req.id}`,
      });
    }
    return send(reply, user);
  });
  app.post('/api/host/users/:id/reinstate', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id;
    await csrf(req, account, 'user.reinstate.denied', id); const reason = requireReason(req);
    const ev = txAudit(req, account, 'user.reinstated', 'user', id, { reason });
    const user = await (store as PgHostAdminStore).reinstateUser(id, reason, account.id, ev);
    if (!ev) await doAudit(req, account, 'user.reinstated', 'user', id, { reason });
    if (deps.emailSender && user.googleEmail) {
      void sendAccountReinstatedEmail(deps.emailSender, {
        to: user.googleEmail,
        recipientName: null,
        note: reason,
        ...(deps.baseUrl ? { baseUrl: deps.baseUrl } : {}),
        idempotencyKey: `account-reinstated:${id}:${req.id}`,
      });
    }
    return send(reply, user);
  });
  app.get('/api/host/users/:id/permissions/history', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id; const q = req.query as Record<string, unknown>;
    const r = await store.listRoleHistory(id, onlyDefined({ from: dateParam(q, 'from'), to: dateParam(q, 'to'), limit: parseLimit(q), cursor: cursorOf(q) }) as Parameters<typeof store.listRoleHistory>[1]);
    await doAudit(req, account, 'permissions.history', 'user', id);
    return send(reply, paged(r.entries, r.nextCursor));
  });
  app.get('/api/host/users/:id/permissions/at', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id; const q = req.query as Record<string, unknown>;
    const ts = str(q, 'timestamp'); if (!ts || Number.isNaN(Date.parse(ts))) throw validationError('timestamp query param (ISO-8601) is required');
    const data = await store.reconstructAt(id, ts);
    await doAudit(req, account, 'permissions.at', 'user', id, { timestamp: ts });
    return send(reply, data);
  });
  app.post('/api/host/users/:id/roles', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id;
    await csrf(req, account, 'role.grant.denied', id); const b = bodyOf(req);
    if (typeof b.role !== 'string' || !b.role.trim()) throw validationError('role is required');
    const reason = requireReason(req);
    const ev = txAudit(req, account, 'role.granted', 'user', id, { role: b.role, reason });
    const entry = await (store as PgHostAdminStore).grantRole({ accountId: id, role: b.role, workstream: typeof b.workstream === 'string' ? b.workstream : null, documentType: typeof b.documentType === 'string' ? b.documentType : null, reason, actorId: account.id }, ev);
    if (!ev) await doAudit(req, account, 'role.granted', 'user', id, { role: b.role, grantId: entry.grantId });
    return send(reply, entry, 201);
  });
  app.delete('/api/host/users/:id/roles/:grantId', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const { id, grantId } = req.params as { id: string; grantId: string };
    await csrf(req, account, 'role.revoke.denied', id);
    const reason = requireReason(req); // body only; query reason is ignored
    let entry;
    const ev = txAudit(req, account, 'role.revoked', 'user', id, { grantId, reason });
    try { entry = await (store as PgHostAdminStore).revokeRole(id, grantId, reason, account.id, ev); }
    catch (e) { if (e instanceof AppError && e.category === 'conflict' && id === account.id) { try { await doAudit(req, account, 'role.revoke.denied', 'user', id, { grantId }); } catch {} } throw e; }
    if (!ev) await doAudit(req, account, 'role.revoked', 'user', id, { grantId });
    return send(reply, entry);
  });

  const preview = async (req: FastifyRequest, reply: FastifyReply, kind: 'dashboard' | 'tasks' | 'conversations') => {
    hostHeaders(req, reply); const account = await guard(req); const userId = (req.params as { userId: string }).userId;
    checkPreviewRate(account.id);
    const data = kind === 'dashboard' ? await store.previewDashboard(userId) : kind === 'tasks' ? await store.previewTasks(userId) : await store.previewConversations(userId);
    reply.header('X-Erwin-Preview-User', userId);
    await doAudit(req, account, `preview.${kind}`, 'user', userId);
    return send(reply, data);
  };
  app.get('/api/host/preview/:userId/dashboard', (req, reply) => preview(req, reply, 'dashboard'));
  app.get('/api/host/preview/:userId/tasks', (req, reply) => preview(req, reply, 'tasks'));
  app.get('/api/host/preview/:userId/conversations', (req, reply) => preview(req, reply, 'conversations'));

  app.get('/api/host/errors', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const q = req.query as Record<string, unknown>;
    const sev = str(q, 'severity');
    const severity = sev === '5xx' || sev === '4xx' ? sev : undefined;
    const r = await store.listErrorEvents(onlyDefined({ accountId: str(q, 'accountId'), category: str(q, 'category'), source: str(q, 'source'), severity, from: dateParam(q, 'from'), to: dateParam(q, 'to'), limit: parseLimit(q), cursor: cursorOf(q) }) as Parameters<typeof store.listErrorEvents>[0]);
    await doAudit(req, account, 'errors.list', 'error_events', '', { category: str(q, 'category'), source: str(q, 'source'), severity });
    return send(reply, { ...paged(r.events, r.nextCursor), ...(r.total !== undefined ? { total: r.total } : {}), ...(r.counts ? { counts: r.counts } : {}) });
  });
  app.get('/api/host/errors/:id', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const id = (req.params as { id: string }).id;
    const event = await store.getErrorEvent(id); if (!event) throw notFound('Error event not found');
    let out: Record<string, unknown> = { ...event };
    if (event.accountId) { const u = await store.getUser(event.accountId); if (u) out.accountEmail = u.googleEmail; }
    await doAudit(req, account, 'errors.get', 'error_event', id);
    return send(reply, out);
  });
  app.get('/api/host/audit', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const q = req.query as Record<string, unknown>;
    if (str(q, 'actorKind') !== undefined && str(q, 'actorKind') !== 'host_admin') throw forbidden('Broader audit inspection is not authorised');
    const filters = onlyDefined({ actorKind: str(q, 'actorKind') ?? 'host_admin', actorId: str(q, 'actorId'), action: str(q, 'action'), subjectId: str(q, 'subjectId'), from: dateParam(q, 'from'), to: dateParam(q, 'to'), limit: parseLimit(q), cursor: auditCursorOf(q) }) as PgAuditStoreFilters;
    const listFiltered = (audit as { listFiltered?: (f: PgAuditStoreFilters) => Promise<{ events: unknown[]; nextCursor?: string; total?: number }> }).listFiltered;
    let events: unknown[]; let nextCursor: string | undefined; let total: number | undefined;
    if (typeof listFiltered === 'function') { const r = await listFiltered.call(audit, filters); events = r.events; nextCursor = r.nextCursor; total = r.total; }
    else {
      const all = await audit.list();
      const f = all.filter((e) => (!filters.actorKind || e.actorKind === filters.actorKind) && (!filters.actorId || e.actorAccountId === filters.actorId) && (!filters.action || e.action === filters.action) && (!filters.subjectId || e.subjectId === filters.subjectId) && (!filters.from || e.createdAt >= filters.from!) && (!filters.to || e.createdAt <= filters.to!));
      total = f.length;
      const start = filters.cursor ? Number(filters.cursor) || 0 : 0;
      events = f.slice(start, start + (filters.limit ?? 50));
      if (start + (filters.limit ?? 50) < f.length) nextCursor = String(start + (filters.limit ?? 50));
    }
    await doAudit(req, account, 'audit.list', 'audit', '', { action: filters.action });
    return send(reply, { ...paged(events, nextCursor), ...(total !== undefined ? { total } : {}) });
  });
  app.get('/api/host/features', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req);
    const flags = await store.listFeatureFlags();
    await doAudit(req, account, 'features.list', 'feature_flags', '');
    return send(reply, flags);
  });
  app.patch('/api/host/features/:key', async (req, reply) => {
    hostHeaders(req, reply); const account = await guard(req); const key = (req.params as { key: string }).key;
    await csrf(req, account, 'feature.toggle.denied', (req.params as { key: string }).key); const b = bodyOf(req);
    if (typeof b.enabled !== 'boolean') throw validationError('enabled (boolean) is required');
    const reason = requireReason(req);
    const flagAudit = txAudit(req, account, 'feature.toggled', 'feature_flag', key, { enabled: b.enabled, reason });
    const flag = await (store as PgHostAdminStore).setFeatureFlag(key, b.enabled, account.id, flagAudit);
    if (!flagAudit) await doAudit(req, account, 'feature.toggled', 'feature_flag', key, { enabled: b.enabled, reason });
    deps.onFeatureToggled?.(key, b.enabled);
    return send(reply, flag);
  });
}

export function registerPublicFeatureRoutes(app: FastifyInstance, deps: { store: HostAdminStore }): void {
  app.get('/api/features', async (_req, reply) => {
    hostHeaders(_req, reply);
    const flags = await deps.store.listFeatureFlags();
    return reply.send(redactHostPayload({ features: flags.filter((f) => isPublicFeatureKey(f.key)).sort((a, b) => a.key.localeCompare(b.key)).map((f) => ({ key: f.key, enabled: f.enabled })) }));
  });
}

export function createHostAdminApp(deps: HostAdminDeps): FastifyInstance {
  const app = Fastify({ logger: false });
  registerHostAdminRoutes(app, deps);
  app.setErrorHandler((err, req, reply) => { void recordHostErrorEvent(deps, err, req); return hostErrorHandler(err, req, reply); });
  app.setNotFoundHandler(hostNotFoundHandler);
  return app;
}
