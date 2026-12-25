// Bring-Your-Own-Model (BYOM) vault, whitelist, approval tasks, and per-user
// selection store (ARCH-016 / FR-028 / FR-044).
// - API keys are encrypted at rest with AES-256-GCM using BYOM_VAULT_KEY.
// - Ciphertext, IV, auth tag, and plaintext keys are never returned to clients
//   or logged.
// - Non-whitelisted models create an admin approval task instead of being used.
// - Server-local inference endpoints are blocked unless explicitly allowed.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError, conflict, forbidden, notFound, unavailable, validationError } from '../common/errors.js';

export type ByomTier = 'trusted' | 'unverified' | 'blocked';
export type ByomApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ByomWhitelistEntry {
  id: string;
  provider: string;
  model: string;
  endpoint: string;
  tier: ByomTier;
  approvedByAccountId: string | null;
  approvedAt: string;
  reason: string;
  updatedAt: string;
}

export interface ByomApprovalTask {
  id: string;
  requestedByAccountId: string;
  provider: string;
  model: string;
  endpoint: string;
  reason: string | null;
  status: ByomApprovalStatus;
  decidedByAccountId: string | null;
  decisionTier: ByomTier | null;
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
}

/** Public metadata view of a vaulted key — never contains key material. */
export interface ByomUserKeyView {
  id: string;
  accountId: string;
  provider: string;
  model: string;
  endpoint: string;
  label: string | null;
  keyFingerprint: string;
  active: boolean;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tier: ByomTier | null;
}

/** Server-internal record including decrypted API key. Never serialize. */
export interface ActiveByomTarget {
  keyId: string;
  provider: string;
  model: string;
  endpoint: string;
  apiKey: string;
  tier: ByomTier;
}

export interface EncryptedKeyEnvelope {
  encryptedKey: string;
  keyIv: string;
  keyTag: string;
  keyFingerprint: string;
}

export function parseVaultKey(raw: string | undefined): Buffer | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  try {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32) return buf;
  } catch { /* fall through */ }
  throw validationError('BYOM_VAULT_KEY must be a 32-byte key encoded as 64 hex chars or base64');
}

export function requireVaultKey(key: Buffer | undefined): Buffer {
  if (!key || key.length !== 32) throw unavailable('BYOM vault is not configured (BYOM_VAULT_KEY missing)');
  return key;
}

export function keyFingerprint(plaintext: string): string {
  const clean = plaintext.trim();
  const tail = clean.length >= 4 ? clean.slice(-4) : clean;
  return `••••${tail}`;
}

export function encryptApiKey(plaintext: string, masterKey: Buffer): EncryptedKeyEnvelope {
  const key = requireVaultKey(masterKey);
  if (!plaintext || !plaintext.trim()) throw validationError('apiKey is required');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encryptedKey: ciphertext.toString('base64'),
    keyIv: iv.toString('base64'),
    keyTag: tag.toString('base64'),
    keyFingerprint: keyFingerprint(plaintext),
  };
}

export function decryptApiKey(envelope: Pick<EncryptedKeyEnvelope, 'encryptedKey' | 'keyIv' | 'keyTag'>, masterKey: Buffer): string {
  const key = requireVaultKey(masterKey);
  const iv = Buffer.from(envelope.keyIv, 'base64');
  const tag = Buffer.from(envelope.keyTag, 'base64');
  const ciphertext = Buffer.from(envelope.encryptedKey, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function normalizeEndpoint(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw validationError('endpoint must be a valid URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw validationError('endpoint must use http(s)');
  return u.toString().replace(/\/+$/, '');
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', '169.254.169.254']);

export function validateByomEndpoint(raw: string, opts: { allowPrivateEndpoints?: boolean } = {}): string {
  const normalized = normalizeEndpoint(raw);
  const u = new URL(normalized);
  if (!opts.allowPrivateEndpoints) {
    const host = u.hostname.toLowerCase();
    if (LOOPBACK_HOSTS.has(host) || host.startsWith('127.') || host.endsWith('.local')) {
      throw validationError('Server-local or loopback endpoints are not allowed for BYOM');
    }
  }
  return normalized;
}

export function canDraftWithByomTier(tier: ByomTier): boolean {
  return tier === 'trusted';
}

export interface ByomStore {
  listWhitelist(): Promise<ByomWhitelistEntry[]>;
  getWhitelistEntry(provider: string, model: string, endpoint: string): Promise<ByomWhitelistEntry | null>;
  upsertWhitelistEntry(input: { provider: string; model: string; endpoint: string; tier: ByomTier; reason: string; actorId: string }): Promise<ByomWhitelistEntry>;

  createApprovalTask(input: { requestedByAccountId: string; provider: string; model: string; endpoint: string; reason?: string | null }): Promise<{ task: ByomApprovalTask; created: boolean }>;
  listApprovalTasks(status?: ByomApprovalStatus): Promise<ByomApprovalTask[]>;
  decideApprovalTask(taskId: string, input: { decision: 'approve' | 'reject'; tier?: ByomTier; reason: string; actorId: string }): Promise<{ task: ByomApprovalTask; whitelistEntry?: ByomWhitelistEntry }>;

  createUserKey(input: { accountId: string; provider: string; model: string; endpoint: string; label?: string | null; envelope: EncryptedKeyEnvelope }): Promise<ByomUserKeyView>;
  listUserKeys(accountId: string): Promise<{ keys: ByomUserKeyView[]; activeKeyId: string | null }>;
  revokeUserKey(accountId: string, keyId: string): Promise<ByomUserKeyView>;
  setActiveKey(accountId: string, keyId: string | null): Promise<{ activeKeyId: string | null }>;
  getActiveKeyWithEnvelope(accountId: string): Promise<{ key: ByomUserKeyView; envelope: EncryptedKeyEnvelope } | null>;
}

const normKey = (provider: string, model: string, endpoint: string) =>
  `${provider.trim().toLowerCase()}|${model.trim()}|${normalizeEndpoint(endpoint)}`;

export class InMemoryByomStore implements ByomStore {
  private whitelist = new Map<string, ByomWhitelistEntry>();
  private tasks = new Map<string, ByomApprovalTask>();
  private keys = new Map<string, { view: Omit<ByomUserKeyView, 'tier'>; envelope: EncryptedKeyEnvelope }>();
  private activeKeyByAccount = new Map<string, string | null>();

  async listWhitelist(): Promise<ByomWhitelistEntry[]> {
    return [...this.whitelist.values()].sort((a, b) => a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
  }
  async getWhitelistEntry(provider: string, model: string, endpoint: string): Promise<ByomWhitelistEntry | null> {
    return this.whitelist.get(normKey(provider, model, endpoint)) ?? null;
  }
  async upsertWhitelistEntry(input: { provider: string; model: string; endpoint: string; tier: ByomTier; reason: string; actorId: string }): Promise<ByomWhitelistEntry> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const k = normKey(input.provider, input.model, endpoint);
    const existing = this.whitelist.get(k);
    const now = new Date().toISOString();
    const entry: ByomWhitelistEntry = {
      id: existing?.id ?? randomUUID(),
      provider: input.provider.trim(),
      model: input.model.trim(),
      endpoint,
      tier: input.tier,
      approvedByAccountId: input.actorId,
      approvedAt: existing?.approvedAt ?? now,
      reason: input.reason.trim(),
      updatedAt: now,
    };
    this.whitelist.set(k, entry);
    return entry;
  }

  async createApprovalTask(input: { requestedByAccountId: string; provider: string; model: string; endpoint: string; reason?: string | null }): Promise<{ task: ByomApprovalTask; created: boolean }> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const k = normKey(input.provider, input.model, endpoint);
    for (const existing of this.tasks.values()) {
      if (existing.status === 'pending' && normKey(existing.provider, existing.model, existing.endpoint) === k) {
        return { task: existing, created: false };
      }
    }
    const task: ByomApprovalTask = {
      id: randomUUID(),
      requestedByAccountId: input.requestedByAccountId,
      provider: input.provider.trim(),
      model: input.model.trim(),
      endpoint,
      reason: input.reason?.trim() || null,
      status: 'pending',
      decidedByAccountId: null,
      decisionTier: null,
      decisionReason: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.tasks.set(task.id, task);
    return { task, created: true };
  }
  async listApprovalTasks(status?: ByomApprovalStatus): Promise<ByomApprovalTask[]> {
    return [...this.tasks.values()]
      .filter((t) => !status || t.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async decideApprovalTask(taskId: string, input: { decision: 'approve' | 'reject'; tier?: ByomTier; reason: string; actorId: string }): Promise<{ task: ByomApprovalTask; whitelistEntry?: ByomWhitelistEntry }> {
    const task = this.tasks.get(taskId);
    if (!task) throw notFound('BYOM approval task not found');
    if (task.status !== 'pending') throw conflict('BYOM approval task is already decided');
    const now = new Date().toISOString();
    const tier: ByomTier = input.decision === 'approve' ? (input.tier ?? 'unverified') : 'blocked';
    task.status = input.decision === 'approve' ? 'approved' : 'rejected';
    task.decidedByAccountId = input.actorId;
    task.decisionTier = tier;
    task.decisionReason = input.reason.trim();
    task.decidedAt = now;
    const whitelistEntry = await this.upsertWhitelistEntry({
      provider: task.provider,
      model: task.model,
      endpoint: task.endpoint,
      tier,
      reason: input.reason,
      actorId: input.actorId,
    });
    return { task, whitelistEntry };
  }

  private async decorateKey(k: Omit<ByomUserKeyView, 'tier'>): Promise<ByomUserKeyView> {
    const entry = await this.getWhitelistEntry(k.provider, k.model, k.endpoint);
    return { ...k, tier: entry?.tier ?? null };
  }
  async createUserKey(input: { accountId: string; provider: string; model: string; endpoint: string; label?: string | null; envelope: EncryptedKeyEnvelope }): Promise<ByomUserKeyView> {
    const now = new Date().toISOString();
    const view: Omit<ByomUserKeyView, 'tier'> = {
      id: randomUUID(),
      accountId: input.accountId,
      provider: input.provider.trim(),
      model: input.model.trim(),
      endpoint: normalizeEndpoint(input.endpoint),
      label: input.label?.trim() || null,
      keyFingerprint: input.envelope.keyFingerprint,
      active: true,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.keys.set(view.id, { view, envelope: { ...input.envelope } });
    return this.decorateKey(view);
  }
  async listUserKeys(accountId: string): Promise<{ keys: ByomUserKeyView[]; activeKeyId: string | null }> {
    const mine: ByomUserKeyView[] = [];
    for (const rec of this.keys.values()) {
      if (rec.view.accountId === accountId) mine.push(await this.decorateKey(rec.view));
    }
    mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { keys: mine, activeKeyId: this.activeKeyByAccount.get(accountId) ?? null };
  }
  async revokeUserKey(accountId: string, keyId: string): Promise<ByomUserKeyView> {
    const rec = this.keys.get(keyId);
    if (!rec || rec.view.accountId !== accountId) throw notFound('BYOM key not found');
    const now = new Date().toISOString();
    rec.view.active = false;
    rec.view.revokedAt = now;
    rec.view.updatedAt = now;
    if (this.activeKeyByAccount.get(accountId) === keyId) this.activeKeyByAccount.set(accountId, null);
    return this.decorateKey(rec.view);
  }
  async setActiveKey(accountId: string, keyId: string | null): Promise<{ activeKeyId: string | null }> {
    if (keyId === null) { this.activeKeyByAccount.set(accountId, null); return { activeKeyId: null }; }
    const rec = this.keys.get(keyId);
    if (!rec || rec.view.accountId !== accountId || !rec.view.active) throw notFound('Active BYOM key not found');
    const entry = await this.getWhitelistEntry(rec.view.provider, rec.view.model, rec.view.endpoint);
    if (!entry) throw forbidden('Model is not on the approved BYOM whitelist');
    if (entry.tier === 'blocked') throw forbidden('Model is blocked on the BYOM whitelist');
    this.activeKeyByAccount.set(accountId, keyId);
    return { activeKeyId: keyId };
  }
  async getActiveKeyWithEnvelope(accountId: string): Promise<{ key: ByomUserKeyView; envelope: EncryptedKeyEnvelope } | null> {
    const keyId = this.activeKeyByAccount.get(accountId);
    if (!keyId) return null;
    const rec = this.keys.get(keyId);
    if (!rec || !rec.view.active) return null;
    return { key: await this.decorateKey(rec.view), envelope: { ...rec.envelope } };
  }
}

function iso(v: unknown): string { return v instanceof Date ? v.toISOString() : String(v); }
function mapWhitelist(r: Record<string, unknown>): ByomWhitelistEntry {
  return {
    id: String(r.id),
    provider: String(r.provider),
    model: String(r.model),
    endpoint: String(r.endpoint),
    tier: r.tier as ByomTier,
    approvedByAccountId: r.approved_by_account_id ? String(r.approved_by_account_id) : null,
    approvedAt: iso(r.approved_at),
    reason: String(r.reason),
    updatedAt: iso(r.updated_at),
  };
}
function mapTask(r: Record<string, unknown>): ByomApprovalTask {
  return {
    id: String(r.id),
    requestedByAccountId: String(r.requested_by_account_id),
    provider: String(r.provider),
    model: String(r.model),
    endpoint: String(r.endpoint),
    reason: r.reason ? String(r.reason) : null,
    status: r.status as ByomApprovalStatus,
    decidedByAccountId: r.decided_by_account_id ? String(r.decided_by_account_id) : null,
    decisionTier: r.decision_tier ? (r.decision_tier as ByomTier) : null,
    decisionReason: r.decision_reason ? String(r.decision_reason) : null,
    decidedAt: r.decided_at ? iso(r.decided_at) : null,
    createdAt: iso(r.created_at),
  };
}
function mapKeyView(r: Record<string, unknown>): ByomUserKeyView {
  return {
    id: String(r.id),
    accountId: String(r.account_id),
    provider: String(r.provider),
    model: String(r.model),
    endpoint: String(r.endpoint),
    label: r.label ? String(r.label) : null,
    keyFingerprint: String(r.key_fingerprint),
    active: Boolean(r.active),
    revokedAt: r.revoked_at ? iso(r.revoked_at) : null,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    tier: r.tier ? (r.tier as ByomTier) : null,
  };
}

export class PgByomStore implements ByomStore {
  constructor(private readonly pool: Pool) {}

  async listWhitelist(): Promise<ByomWhitelistEntry[]> {
    const r = await this.pool.query('SELECT * FROM byom_model_whitelist ORDER BY lower(provider), model, endpoint');
    return r.rows.map(mapWhitelist);
  }
  async getWhitelistEntry(provider: string, model: string, endpoint: string): Promise<ByomWhitelistEntry | null> {
    const r = await this.pool.query(
      'SELECT * FROM byom_model_whitelist WHERE lower(provider) = lower($1) AND model = $2 AND endpoint = $3 LIMIT 1',
      [provider.trim(), model.trim(), normalizeEndpoint(endpoint)],
    );
    return r.rows[0] ? mapWhitelist(r.rows[0]) : null;
  }
  async upsertWhitelistEntry(input: { provider: string; model: string; endpoint: string; tier: ByomTier; reason: string; actorId: string }): Promise<ByomWhitelistEntry> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const r = await this.pool.query(
      `INSERT INTO byom_model_whitelist (provider, model, endpoint, tier, approved_by_account_id, reason, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (lower(provider), model, endpoint)
       DO UPDATE SET tier = EXCLUDED.tier, approved_by_account_id = EXCLUDED.approved_by_account_id, reason = EXCLUDED.reason, updated_at = now()
       RETURNING *`,
      [input.provider.trim(), input.model.trim(), endpoint, input.tier, input.actorId, input.reason.trim()],
    );
    return mapWhitelist(r.rows[0]);
  }

  async createApprovalTask(input: { requestedByAccountId: string; provider: string; model: string; endpoint: string; reason?: string | null }): Promise<{ task: ByomApprovalTask; created: boolean }> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const existing = await this.pool.query(
      "SELECT * FROM byom_approval_tasks WHERE status = 'pending' AND lower(provider) = lower($1) AND model = $2 AND endpoint = $3 LIMIT 1",
      [input.provider.trim(), input.model.trim(), endpoint],
    );
    if (existing.rows[0]) return { task: mapTask(existing.rows[0]), created: false };
    try {
      const r = await this.pool.query(
        `INSERT INTO byom_approval_tasks (requested_by_account_id, provider, model, endpoint, reason)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [input.requestedByAccountId, input.provider.trim(), input.model.trim(), endpoint, input.reason?.trim() || null],
      );
      return { task: mapTask(r.rows[0]), created: true };
    } catch (e: unknown) {
      if ((e as { code?: string }).code === '23505') {
        const retry = await this.pool.query(
          "SELECT * FROM byom_approval_tasks WHERE status = 'pending' AND lower(provider) = lower($1) AND model = $2 AND endpoint = $3 LIMIT 1",
          [input.provider.trim(), input.model.trim(), endpoint],
        );
        if (retry.rows[0]) return { task: mapTask(retry.rows[0]), created: false };
      }
      throw e;
    }
  }
  async listApprovalTasks(status?: ByomApprovalStatus): Promise<ByomApprovalTask[]> {
    const r = status
      ? await this.pool.query('SELECT * FROM byom_approval_tasks WHERE status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM byom_approval_tasks ORDER BY created_at DESC');
    return r.rows.map(mapTask);
  }
  async decideApprovalTask(taskId: string, input: { decision: 'approve' | 'reject'; tier?: ByomTier; reason: string; actorId: string }): Promise<{ task: ByomApprovalTask; whitelistEntry?: ByomWhitelistEntry }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query('SELECT * FROM byom_approval_tasks WHERE id = $1 FOR UPDATE', [taskId]);
      if (!found.rows[0]) throw notFound('BYOM approval task not found');
      const row = found.rows[0];
      if (row.status !== 'pending') throw conflict('BYOM approval task is already decided');
      const tier: ByomTier = input.decision === 'approve' ? (input.tier ?? 'unverified') : 'blocked';
      const status: ByomApprovalStatus = input.decision === 'approve' ? 'approved' : 'rejected';
      const updated = await client.query(
        `UPDATE byom_approval_tasks
         SET status = $2, decided_by_account_id = $3, decision_tier = $4, decision_reason = $5, decided_at = now()
         WHERE id = $1 RETURNING *`,
        [taskId, status, input.actorId, tier, input.reason.trim()],
      );
      const wl = await client.query(
        `INSERT INTO byom_model_whitelist (provider, model, endpoint, tier, approved_by_account_id, reason, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (lower(provider), model, endpoint)
         DO UPDATE SET tier = EXCLUDED.tier, approved_by_account_id = EXCLUDED.approved_by_account_id, reason = EXCLUDED.reason, updated_at = now()
         RETURNING *`,
        [row.provider, row.model, row.endpoint, tier, input.actorId, input.reason.trim()],
      );
      await client.query('COMMIT');
      return { task: mapTask(updated.rows[0]), whitelistEntry: mapWhitelist(wl.rows[0]) };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async createUserKey(input: { accountId: string; provider: string; model: string; endpoint: string; label?: string | null; envelope: EncryptedKeyEnvelope }): Promise<ByomUserKeyView> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const r = await this.pool.query(
      `INSERT INTO byom_user_keys (account_id, provider, model, endpoint, label, encrypted_key, key_iv, key_tag, key_fingerprint)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, account_id, provider, model, endpoint, label, key_fingerprint, active, revoked_at, created_at, updated_at`,
      [input.accountId, input.provider.trim(), input.model.trim(), endpoint, input.label?.trim() || null, input.envelope.encryptedKey, input.envelope.keyIv, input.envelope.keyTag, input.envelope.keyFingerprint],
    );
    const wl = await this.getWhitelistEntry(input.provider, input.model, endpoint);
    return { ...mapKeyView(r.rows[0]), tier: wl?.tier ?? null };
  }
  async listUserKeys(accountId: string): Promise<{ keys: ByomUserKeyView[]; activeKeyId: string | null }> {
    const [keysRes, prefRes] = await Promise.all([
      this.pool.query(
        `SELECT k.id, k.account_id, k.provider, k.model, k.endpoint, k.label, k.key_fingerprint, k.active, k.revoked_at, k.created_at, k.updated_at, w.tier
         FROM byom_user_keys k
         LEFT JOIN byom_model_whitelist w ON lower(w.provider) = lower(k.provider) AND w.model = k.model AND w.endpoint = k.endpoint
         WHERE k.account_id = $1
         ORDER BY k.created_at DESC`,
        [accountId],
      ),
      this.pool.query('SELECT active_key_id FROM byom_user_preferences WHERE account_id = $1', [accountId]),
    ]);
    return {
      keys: keysRes.rows.map(mapKeyView),
      activeKeyId: prefRes.rows[0]?.active_key_id ? String(prefRes.rows[0].active_key_id) : null,
    };
  }
  async revokeUserKey(accountId: string, keyId: string): Promise<ByomUserKeyView> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(
        `UPDATE byom_user_keys SET active = false, revoked_at = now(), updated_at = now()
         WHERE id = $1 AND account_id = $2
         RETURNING id, account_id, provider, model, endpoint, label, key_fingerprint, active, revoked_at, created_at, updated_at`,
        [keyId, accountId],
      );
      if (!r.rows[0]) throw notFound('BYOM key not found');
      await client.query(
        'UPDATE byom_user_preferences SET active_key_id = NULL, updated_at = now() WHERE account_id = $1 AND active_key_id = $2',
        [accountId, keyId],
      );
      await client.query('COMMIT');
      const wl = await this.getWhitelistEntry(String(r.rows[0].provider), String(r.rows[0].model), String(r.rows[0].endpoint));
      return { ...mapKeyView(r.rows[0]), tier: wl?.tier ?? null };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  async setActiveKey(accountId: string, keyId: string | null): Promise<{ activeKeyId: string | null }> {
    if (keyId !== null) {
      const r = await this.pool.query(
        `SELECT k.id, k.active, w.tier
         FROM byom_user_keys k
         LEFT JOIN byom_model_whitelist w ON lower(w.provider) = lower(k.provider) AND w.model = k.model AND w.endpoint = k.endpoint
         WHERE k.id = $1 AND k.account_id = $2`,
        [keyId, accountId],
      );
      if (!r.rows[0] || !r.rows[0].active) throw notFound('Active BYOM key not found');
      if (!r.rows[0].tier) throw forbidden('Model is not on the approved BYOM whitelist');
      if (r.rows[0].tier === 'blocked') throw forbidden('Model is blocked on the BYOM whitelist');
    }
    await this.pool.query(
      `INSERT INTO byom_user_preferences (account_id, active_key_id, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (account_id)
       DO UPDATE SET active_key_id = EXCLUDED.active_key_id, updated_at = now()`,
      [accountId, keyId],
    );
    return { activeKeyId: keyId };
  }
  async getActiveKeyWithEnvelope(accountId: string): Promise<{ key: ByomUserKeyView; envelope: EncryptedKeyEnvelope } | null> {
    const r = await this.pool.query(
      `SELECT k.id, k.account_id, k.provider, k.model, k.endpoint, k.label, k.key_fingerprint, k.active, k.revoked_at, k.created_at, k.updated_at,
              k.encrypted_key, k.key_iv, k.key_tag, w.tier
       FROM byom_user_preferences p
       JOIN byom_user_keys k ON k.id = p.active_key_id
       LEFT JOIN byom_model_whitelist w ON lower(w.provider) = lower(k.provider) AND w.model = k.model AND w.endpoint = k.endpoint
       WHERE p.account_id = $1 AND k.active = true`,
      [accountId],
    );
    if (!r.rows[0]) return null;
    const row = r.rows[0];
    return {
      key: mapKeyView(row),
      envelope: {
        encryptedKey: String(row.encrypted_key),
        keyIv: String(row.key_iv),
        keyTag: String(row.key_tag),
        keyFingerprint: String(row.key_fingerprint),
      },
    };
  }
}
export { AppError };
