// BYOM user and Host Admin routes (ARCH-016 / FR-028 / FR-044).
// - All user endpoints require authentication and fail closed when the `byom`
//   feature flag is disabled.
// - Mutations require double-submit CSRF.
// - API keys are encrypted with AES-256-GCM before storage and never returned,
//   audited, or logged.
// - Requesting a non-whitelisted model creates an admin approval task (202).
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import { AppError, forbidden, unavailable, unauthenticated, validationError } from '../common/errors.js';
import { recordAudit, type AuditStore } from '../common/audit.js';
import type { FeatureFlagService } from '../repository-service/feature-flags.js';
import {
  PgByomStore,
  encryptApiKey,
  keyringFromSingleKey,
  validateByomEndpoint,
  type ByomApprovalStatus,
  type ByomStore,
  type ByomTier,
  type ByomVaultKeyring,
} from '../repository-service/byom.js';
import { privateHeaders, requireCsrf, sendError } from './http.js';
import { hostHeaders, hostErrorHandler, hostNotFoundHandler, type HostAccount } from './host-admin.js';
import { redactHostPayload } from './host-redact.js';

export interface ByomUserRouteDeps {
  store: ByomStore;
  vaultKey?: Buffer | undefined;
  vaultKeyring?: ByomVaultKeyring | undefined;
  featureFlags?: FeatureFlagService | undefined;
  audit?: AuditStore | undefined;
  allowPrivateEndpoints?: boolean;
  production?: boolean;
  requireAccount(req: FastifyRequest): Promise<HostAccount>;
}

export interface ByomHostRouteDeps {
  store: ByomStore;
  audit: AuditStore;
  hasActiveHostAdmin(accountId: string): Promise<boolean>;
  requireAccount(req: FastifyRequest): Promise<HostAccount>;
  hostAdminSessionTtlSeconds?: number;
  allowPrivateEndpoints?: boolean;
  production?: boolean;
  enabled?: boolean | undefined;
}

const VALID_TIERS = new Set<ByomTier>(['trusted', 'unverified', 'blocked']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function requireUuid(value: string, label: string): string {
  if (!UUID_RE.test(value)) throw validationError(`${label} must be a valid UUID`);
  return value;
}
function bodyOf(req: FastifyRequest): Record<string, unknown> { return (req.body ?? {}) as Record<string, unknown>; }
function reqString(b: Record<string, unknown>, key: string): string {
  const v = b[key];
  if (typeof v !== 'string' || !v.trim()) throw validationError(`${key} is required`);
  return v.trim();
}
function parseTier(raw: unknown): ByomTier {
  if (typeof raw === 'string' && VALID_TIERS.has(raw as ByomTier)) return raw as ByomTier;
  throw validationError('tier must be trusted, unverified, or blocked');
}
function resolveKeyring(deps: ByomUserRouteDeps): ByomVaultKeyring {
  const ring = deps.vaultKeyring ?? keyringFromSingleKey(deps.vaultKey);
  if (!ring || ring.keys.size === 0) throw unavailable('BYOM vault is not configured (BYOM_VAULT_KEY missing)');
  return ring;
}
function parseApprovedClasses(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || !raw.every((c) => typeof c === 'string' && c.trim())) {
    throw validationError('approvedContentClasses must be an array of non-empty strings');
  }
  return [...new Set(raw.map((c) => (c as string).trim()))];
}
function publicTaskView(task: import('../repository-service/byom.js').ByomApprovalTask, accountId: string) {
  if (task.requestedByAccountId === accountId) return task;
  return { id: task.id, provider: task.provider, model: task.model, endpoint: task.endpoint, status: task.status, createdAt: task.createdAt };
}

async function ensureByomEnabled(flags: FeatureFlagService | undefined): Promise<void> {
  if (!flags) throw unavailable('BYOM is currently disabled');
  const enabled = await flags.isEnabled('byom').catch(() => false);
  if (!enabled) throw unavailable('BYOM is currently disabled');
}

function strictCsrf(req: FastifyRequest, account: HostAccount): void {
  if (!account.session) throw forbidden('Anti-forgery check failed');
  requireCsrf(req, account);
}

export function registerByomRoutes(app: FastifyInstance, deps: ByomUserRouteDeps): void {
  app.get('/api/byom/models', async (req, reply) => {
    privateHeaders(req, reply);
    await deps.requireAccount(req);
    await ensureByomEnabled(deps.featureFlags);
    const list = await deps.store.listWhitelist();
    return reply.send({ models: list.filter((m) => m.tier !== 'blocked') });
  });

  app.get('/api/byom/keys', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    await ensureByomEnabled(deps.featureFlags);
    const data = await deps.store.listUserKeys(account.id);
    return reply.send(data);
  });

  app.post('/api/byom/keys', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    await ensureByomEnabled(deps.featureFlags);
    strictCsrf(req, account);
    const b = bodyOf(req);
    const provider = reqString(b, 'provider');
    const model = reqString(b, 'model');
    const endpoint = validateByomEndpoint(reqString(b, 'endpoint'), { allowPrivateEndpoints: !deps.production && deps.allowPrivateEndpoints === true, requireHttps: deps.production === true });
    const apiKey = reqString(b, 'apiKey');
    const label = typeof b.label === 'string' && b.label.trim() ? b.label.trim() : null;
    const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : null;

    const wl = await deps.store.getWhitelistEntry(provider, model, endpoint);
    if (!wl) {
      const { task, created } = await deps.store.createApprovalTask({
        requestedByAccountId: account.id,
        provider,
        model,
        endpoint,
        reason,
      });
      if (deps.audit) {
        await recordAudit(deps.audit, {
          actorAccountId: account.id, actorKind: 'user', action: 'byom.approval_requested',
          subjectType: 'byom_approval_task', subjectId: task.id, workstream: null, correlationId: req.id,
        }, { provider, model, endpoint, created }).catch(() => undefined);
      }
      return reply.code(202).send({ status: 'approval_requested', created, task: publicTaskView(task, account.id) });
    }
    if (wl.tier === 'blocked') throw forbidden('This model is blocked on the BYOM whitelist');

    const ring = resolveKeyring(deps);
    const envelope = encryptApiKey(apiKey, ring, { accountId: account.id, endpoint });
    const createdKey = await deps.store.createUserKey({ accountId: account.id, provider, model, endpoint, label, envelope });
    if (deps.audit) {
      await recordAudit(deps.audit, {
        actorAccountId: account.id, actorKind: 'user', action: 'byom.key_added',
        subjectType: 'byom_key', subjectId: createdKey.id, workstream: null, correlationId: req.id,
      }, { provider, model, endpoint, keyFingerprint: createdKey.keyFingerprint, tier: wl.tier }).catch(() => undefined);
    }
    return reply.code(201).send(createdKey);
  });

  app.delete('/api/byom/keys/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    await ensureByomEnabled(deps.featureFlags);
    strictCsrf(req, account);
    const id = requireUuid((req.params as { id: string }).id, 'keyId');
    const revoked = await deps.store.revokeUserKey(account.id, id);
    if (deps.audit) {
      await recordAudit(deps.audit, {
        actorAccountId: account.id, actorKind: 'user', action: 'byom.key_revoked',
        subjectType: 'byom_key', subjectId: id, workstream: null, correlationId: req.id,
      }, { provider: revoked.provider, model: revoked.model }).catch(() => undefined);
    }
    return reply.send(revoked);
  });

  app.put('/api/byom/selection', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    await ensureByomEnabled(deps.featureFlags);
    strictCsrf(req, account);
    const b = bodyOf(req);
    const keyId = b.keyId === null || b.keyId === undefined ? null : requireUuid(reqString(b, 'keyId'), 'keyId');
    if (keyId !== null) resolveKeyring(deps);
    const result = await deps.store.setActiveKey(account.id, keyId);
    if (deps.audit) {
      await recordAudit(deps.audit, {
        actorAccountId: account.id, actorKind: 'user', action: 'byom.selection_updated',
        subjectType: 'account', subjectId: account.id, workstream: null, correlationId: req.id,
      }, { activeKeyId: result.activeKeyId }).catch(() => undefined);
    }
    return reply.send(result);
  });

  app.post('/api/byom/requests', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    await ensureByomEnabled(deps.featureFlags);
    strictCsrf(req, account);
    const b = bodyOf(req);
    const provider = reqString(b, 'provider');
    const model = reqString(b, 'model');
    const endpoint = validateByomEndpoint(reqString(b, 'endpoint'), { allowPrivateEndpoints: !deps.production && deps.allowPrivateEndpoints === true, requireHttps: deps.production === true });
    const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : null;
    const { task, created } = await deps.store.createApprovalTask({
      requestedByAccountId: account.id, provider, model, endpoint, reason,
    });
    if (deps.audit) {
      await recordAudit(deps.audit, {
        actorAccountId: account.id, actorKind: 'user', action: 'byom.approval_requested',
        subjectType: 'byom_approval_task', subjectId: task.id, workstream: null, correlationId: req.id,
      }, { provider, model, endpoint, created }).catch(() => undefined);
    }
    return reply.code(created ? 201 : 200).send({ created, task: publicTaskView(task, account.id) });
  });
}

export function registerHostByomRoutes(app: FastifyInstance, deps: ByomHostRouteDeps): void {
  if (deps.enabled !== true) return;
  const guard = async (req: FastifyRequest): Promise<HostAccount> => {
    let account: HostAccount;
    try { account = await deps.requireAccount(req); }
    catch (e) { if (e instanceof AppError && e.category === 'unauthenticated') throw e; throw unauthenticated(); }
    if (deps.hostAdminSessionTtlSeconds && account.session?.createdAt && Date.now() - Date.parse(account.session.createdAt) > deps.hostAdminSessionTtlSeconds * 1000) {
      throw unauthenticated('Host admin session expired');
    }
    if (!(await deps.hasActiveHostAdmin(account.id))) throw forbidden('Host admin required');
    return account;
  };
  const send = (reply: FastifyReply, data: unknown, status = 200) => reply.code(status).send(redactHostPayload(data));

  app.get('/api/host/byom/whitelist', async (req, reply) => {
    hostHeaders(req, reply);
    await guard(req);
    return send(reply, { items: await deps.store.listWhitelist() });
  });

  app.post('/api/host/byom/whitelist', async (req, reply) => {
    hostHeaders(req, reply);
    const account = await guard(req);
    strictCsrf(req, account);
    const b = bodyOf(req);
    const provider = reqString(b, 'provider');
    const model = reqString(b, 'model');
    const endpoint = validateByomEndpoint(reqString(b, 'endpoint'), { allowPrivateEndpoints: !deps.production && deps.allowPrivateEndpoints === true, requireHttps: deps.production === true });
    const tier = parseTier(b.tier);
    const approvedContentClasses = parseApprovedClasses(b.approvedContentClasses);
    const reason = reqString(b, 'reason');
    const isPg = deps.store instanceof PgByomStore;
    const entry = await deps.store.upsertWhitelistEntry({
      provider, model, endpoint, tier, approvedContentClasses, reason, actorId: account.id,
      ...(isPg ? { audit: { correlationId: req.id } } : {}),
    });
    if (!isPg) {
      await recordAudit(deps.audit, {
        actorAccountId: account.id, actorKind: 'host_admin', action: 'byom.whitelist_updated',
        subjectType: 'byom_model', subjectId: entry.id, workstream: null, correlationId: req.id,
      }, { provider, model, endpoint, tier, approvedContentClasses: entry.approvedContentClasses, revision: entry.revision, reason }).catch(() => undefined);
    }
    return send(reply, entry, 200);
  });

  app.get('/api/host/byom/requests', async (req, reply) => {
    hostHeaders(req, reply);
    await guard(req);
    const q = req.query as Record<string, unknown>;
    const rawStatus = q.status;
    const status: ByomApprovalStatus | undefined = rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : undefined;
    return send(reply, { items: await deps.store.listApprovalTasks(status) });
  });

  app.post('/api/host/byom/requests/:id/decide', async (req, reply) => {
    hostHeaders(req, reply);
    const account = await guard(req);
    strictCsrf(req, account);
    const id = requireUuid((req.params as { id: string }).id, 'taskId');
    const b = bodyOf(req);
    const decision = b.decision;
    if (decision !== 'approve' && decision !== 'reject') throw validationError('decision must be approve or reject');
    const tier = decision === 'approve' ? parseTier(b.tier ?? 'unverified') : undefined;
    if (decision === 'approve' && tier === 'blocked') throw validationError('approval tier must be trusted or unverified');
    const approvedContentClasses = decision === 'approve' ? parseApprovedClasses(b.approvedContentClasses) : [];
    const reason = reqString(b, 'reason');
    const isPg = deps.store instanceof PgByomStore;
    const result = await deps.store.decideApprovalTask(id, {
      decision, ...(tier ? { tier } : {}), approvedContentClasses, reason, actorId: account.id,
      ...(isPg ? { audit: { correlationId: req.id } } : {}),
    });
    if (!isPg) {
      await recordAudit(deps.audit, {
        actorAccountId: account.id, actorKind: 'host_admin', action: `byom.approval_${decision}d`,
        subjectType: 'byom_approval_task', subjectId: id, workstream: null, correlationId: req.id,
      }, { decision, tier: result.whitelistEntry?.tier ?? 'blocked', approvedContentClasses: result.whitelistEntry?.approvedContentClasses ?? [], revision: result.whitelistEntry?.revision, reason }).catch(() => undefined);
    }
    return send(reply, result);
  });
}

export function createByomTestApp(userDeps: ByomUserRouteDeps, hostDeps?: ByomHostRouteDeps): FastifyInstance {
  const app = Fastify({ logger: false });
  registerByomRoutes(app, userDeps);
  if (hostDeps) registerHostByomRoutes(app, hostDeps);
  app.setErrorHandler((err, req, reply) => req.url.startsWith('/api/host/') ? hostErrorHandler(err, req, reply) : sendError(err, req, reply));
  app.setNotFoundHandler((req, reply) => req.url.startsWith('/api/host/') ? hostNotFoundHandler(req, reply) : reply.code(404).send({ error: { category: 'not_found', message: 'Not found', correlationId: req.id } }));
  return app;
}
