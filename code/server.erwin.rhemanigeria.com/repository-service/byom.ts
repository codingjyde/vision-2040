// Bring-Your-Own-Model (BYOM) vault, whitelist, approval tasks, and per-user
// selection store (ARCH-016 / FR-028 / FR-044).
// - API keys are encrypted at rest with AES-256-GCM using BYOM_VAULT_KEY.
// - Ciphertext, IV, auth tag, and plaintext keys are never returned to clients
//   or logged.
// - Non-whitelisted models create an admin approval task instead of being used.
// - Server-local inference endpoints are blocked unless explicitly allowed.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import type { Pool } from 'pg';
import { AppError, conflict, forbidden, notFound, unavailable, validationError } from '../common/errors.js';
import { hashDetail } from '../common/audit.js';
import { takeHostAdminLock } from '../common/lock-order.js';

export type ByomTier = 'trusted' | 'unverified' | 'blocked';
export type ByomApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ByomAuditContext {
  correlationId: string;
}

export interface ByomWhitelistEntry {
  id: string;
  provider: string;
  model: string;
  endpoint: string;
  tier: ByomTier;
  approvedContentClasses: string[];
  revision: number;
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

export function buildVaultAad(accountId: string, endpoint: string): Buffer {
  return Buffer.from(`${accountId}|${normalizeEndpoint(endpoint)}`, 'utf8');
}

export function parseVaultKey(raw: string | undefined): Buffer | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32 && buf.toString('base64') === trimmed) return buf;
  }
  throw validationError('BYOM_VAULT_KEY must be a 32-byte key encoded as 64 hex chars or canonical base64');
}

export function requireVaultKey(key: Buffer | undefined): Buffer {
  if (!key || key.length !== 32) throw unavailable('BYOM vault is not configured (BYOM_VAULT_KEY missing)');
  return key;
}

export function keyFingerprint(plaintext: string): string {
  const clean = plaintext.trim();
  if (clean.length <= 8) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function encryptApiKey(
  plaintext: string,
  masterKey: Buffer,
  aadContext?: { accountId: string; endpoint: string },
): EncryptedKeyEnvelope {
  const key = requireVaultKey(masterKey);
  if (!plaintext || !plaintext.trim()) throw validationError('apiKey is required');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (aadContext) cipher.setAAD(buildVaultAad(aadContext.accountId, aadContext.endpoint));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encryptedKey: ciphertext.toString('base64'),
    keyIv: iv.toString('base64'),
    keyTag: tag.toString('base64'),
    keyFingerprint: keyFingerprint(plaintext),
  };
}

export function decryptApiKey(
  envelope: Pick<EncryptedKeyEnvelope, 'encryptedKey' | 'keyIv' | 'keyTag'>,
  masterKey: Buffer,
  aadContext?: { accountId: string; endpoint: string },
): string {
  const key = requireVaultKey(masterKey);
  const iv = Buffer.from(envelope.keyIv, 'base64');
  const tag = Buffer.from(envelope.keyTag, 'base64');
  const ciphertext = Buffer.from(envelope.encryptedKey, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  if (aadContext) decipher.setAAD(buildVaultAad(aadContext.accountId, aadContext.endpoint));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function normalizeEndpoint(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw validationError('endpoint must be a valid URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw validationError('endpoint must use http(s)');
  return u.toString().replace(/\/+$/, '');
}

function isDisallowedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function expandIpv6(ip: string): number[] | null {
  let addr = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx >= 0) addr = addr.slice(0, zoneIdx);
  const parts = addr.split('::');
  if (parts.length > 2) return null;
  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (tok.includes('.')) {
        if (i !== tokens.length - 1 || isIP(tok) !== 4) return null;
        const octs = tok.split('.').map(Number);
        out.push(((octs[0]! << 8) | octs[1]!) >>> 0);
        out.push(((octs[2]! << 8) | octs[3]!) >>> 0);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };
  const left = parseSide(parts[0]!);
  const right = parts.length === 2 ? parseSide(parts[1]!) : [];
  if (!left || !right) return null;
  if (parts.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function hextetsToIpv4(hi: number, lo: number): string {
  return `${(hi >>> 8) & 0xff}.${hi & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
}

export function isDisallowedIp(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
  const fam = isIP(ip);
  if (fam === 4) return isDisallowedIpv4(ip);
  if (fam === 6) {
    const h = expandIpv6(ip);
    if (!h) return true;
    const isZeroPrefix = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
    // Unspecified (::) and loopback (::1)
    if (isZeroPrefix && h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;
    // IPv4-mapped (::ffff:0:0/96)
    if (isZeroPrefix && h[5] === 0xffff) return isDisallowedIpv4(hextetsToIpv4(h[6]!, h[7]!));
    // Deprecated IPv4-compatible (::/96)
    if (isZeroPrefix && h[5] === 0) return true;
    // NAT64 well-known prefix (64:ff9b::/96) and local-use prefix (64:ff9b:1::/48)
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      return isDisallowedIpv4(hextetsToIpv4(h[6]!, h[7]!));
    }
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 1) return true;
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    if ((h[0]! & 0xfe00) === 0xfc00) return true;
    if ((h[0]! & 0xffc0) === 0xfe80) return true;
    if ((h[0]! & 0xff00) === 0xff00) return true;
    return false;
  }
  return false;
}

export function validateByomEndpoint(raw: string, opts: { allowPrivateEndpoints?: boolean; requireHttps?: boolean } = {}): string {
  const normalized = normalizeEndpoint(raw);
  const u = new URL(normalized);
  if (opts.requireHttps && u.protocol !== 'https:') {
    throw validationError('BYOM endpoint must use HTTPS');
  }
  if (u.username || u.password) {
    throw validationError('BYOM endpoint must not contain embedded credentials');
  }
  if (u.search || u.hash) {
    throw validationError('BYOM endpoint must not contain query parameters or fragments');
  }
  if (!opts.allowPrivateEndpoints) {
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost')) {
      throw validationError('Server-local or loopback endpoints are not allowed for BYOM');
    }
    if (isIP(host) && isDisallowedIp(host)) {
      throw validationError('Private, loopback, or link-local IP addresses are not allowed for BYOM');
    }
  }
  return normalized;
}

export async function assertByomHostAllowed(raw: string, opts: { allowPrivateEndpoints?: boolean; requireHttps?: boolean; signal?: AbortSignal } = {}): Promise<{ hostname: string; address: string; family: 4 | 6 }> {
  const normalized = validateByomEndpoint(raw, opts);
  const host = new URL(normalized).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const fam = isIP(host);
  if (fam === 4 || fam === 6) return { hostname: host, address: host, family: fam };
  if (opts.signal?.aborted) throw validationError('BYOM DNS lookup aborted');
  const lookupPromise = lookup(host, { all: true });
  const addrs = opts.signal
    ? await Promise.race([
        lookupPromise,
        new Promise<never>((_, reject) => {
          opts.signal!.addEventListener('abort', () => reject(validationError('BYOM DNS lookup timed out')), { once: true });
        }),
      ])
    : await lookupPromise;
  if (addrs.length === 0 || (!opts.allowPrivateEndpoints && addrs.some((a) => isDisallowedIp(a.address)))) {
    throw validationError('BYOM endpoint resolved to a disallowed private or local address');
  }
  const chosen = addrs[0]!;
  return { hostname: host, address: chosen.address, family: chosen.family === 6 ? 6 : 4 };
}

/**
 * Returns a fetch-compatible function pinned to a single pre-validated IP
 * address while preserving TLS SNI and certificate verification for the
 * original hostname. Eliminates DNS-rebinding TOCTOU between validation and connect.
 */
export function createPinnedFetch(pinned: { hostname: string; address: string; family: 4 | 6 }): typeof fetch {
  return async (input, init = {}) => {
    const url = input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url);
    const isHttps = url.protocol === 'https:';
    if (url.hostname.toLowerCase().replace(/^\[|\]$/g, '') !== pinned.hostname) {
      throw validationError('Pinned fetch refused unexpected hostname');
    }
    const headers: Record<string, string> = {};
    if (init.headers) {
      new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
    }
    headers['host'] = url.host;
    const reqFn = isHttps ? httpsRequest : httpRequest;
    const bodyBuf = init.body === undefined || init.body === null
      ? undefined
      : typeof init.body === 'string'
        ? Buffer.from(init.body, 'utf8')
        : Buffer.isBuffer(init.body)
          ? init.body
          : Buffer.from(init.body as ArrayBuffer);
    if (bodyBuf && !headers['content-length']) headers['content-length'] = String(bodyBuf.byteLength);

    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown) => { if (!settled) { settled = true; reject(err); } };
      const req = reqFn({
        protocol: url.protocol,
        hostname: pinned.address,
        port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: init.method ?? 'GET',
        headers,
        family: pinned.family,
        ...(isHttps ? { servername: pinned.hostname } : {}),
        ...(init.signal ? { signal: init.signal } : {}),
      }, (res) => {
        try {
          const status = res.statusCode ?? 500;
          if (init.redirect === 'error' && status >= 300 && status < 400) {
            res.destroy();
            fail(new Error('Provider redirect rejected'));
            return;
          }
          const respHeaders = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined) continue;
            if (Array.isArray(v)) for (const item of v) respHeaders.append(k, item);
            else respHeaders.set(k, v);
          }
          const isNullBody = status === 101 || status === 204 || status === 205 || status === 304;
          if (isNullBody) res.resume();
          const webBody = isNullBody ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
          const built = new Response(webBody, { status, statusText: res.statusMessage ?? '', headers: respHeaders });
          if (!settled) {
            settled = true;
            resolve(built);
          } else {
            res.destroy();
          }
        } catch (err) {
          res.destroy();
          fail(err);
        }
      });
      req.on('upgrade', (_res, socket) => {
        socket.destroy();
        fail(new Error('Provider protocol upgrade rejected'));
      });
      req.on('close', () => fail(new Error('Provider connection closed before response')));
      req.on('error', fail);
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });
  };
}

export function canDraftWithByomTier(tier: ByomTier): boolean {
  return tier === 'trusted';
}

export interface ByomStore {
  listWhitelist(): Promise<ByomWhitelistEntry[]>;
  getWhitelistEntry(provider: string, model: string, endpoint: string): Promise<ByomWhitelistEntry | null>;
  upsertWhitelistEntry(input: { provider: string; model: string; endpoint: string; tier: ByomTier; approvedContentClasses?: string[]; reason: string; actorId: string; audit?: ByomAuditContext }): Promise<ByomWhitelistEntry>;

  createApprovalTask(input: { requestedByAccountId: string; provider: string; model: string; endpoint: string; reason?: string | null }): Promise<{ task: ByomApprovalTask; created: boolean }>;
  listApprovalTasks(status?: ByomApprovalStatus): Promise<ByomApprovalTask[]>;
  decideApprovalTask(taskId: string, input: { decision: 'approve' | 'reject'; tier?: ByomTier; approvedContentClasses?: string[]; reason: string; actorId: string; audit?: ByomAuditContext }): Promise<{ task: ByomApprovalTask; whitelistEntry?: ByomWhitelistEntry }>;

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
  async upsertWhitelistEntry(input: { provider: string; model: string; endpoint: string; tier: ByomTier; approvedContentClasses?: string[]; reason: string; actorId: string; audit?: ByomAuditContext }): Promise<ByomWhitelistEntry> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const k = normKey(input.provider, input.model, endpoint);
    const existing = this.whitelist.get(k);
    const now = new Date().toISOString();
    const classes = [...new Set((input.approvedContentClasses ?? []).map((c) => c.trim()).filter(Boolean))];
    const entry: ByomWhitelistEntry = {
      id: existing?.id ?? randomUUID(),
      provider: input.provider.trim(),
      model: input.model.trim(),
      endpoint,
      tier: input.tier,
      approvedContentClasses: input.tier === 'blocked' ? [] : classes,
      revision: (existing?.revision ?? 0) + 1,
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
  async decideApprovalTask(taskId: string, input: { decision: 'approve' | 'reject'; tier?: ByomTier; approvedContentClasses?: string[]; reason: string; actorId: string; audit?: ByomAuditContext }): Promise<{ task: ByomApprovalTask; whitelistEntry?: ByomWhitelistEntry }> {
    const task = this.tasks.get(taskId);
    if (!task) throw notFound('BYOM approval task not found');
    if (task.status !== 'pending') throw conflict('BYOM approval task is already decided');
    const existingWl = await this.getWhitelistEntry(task.provider, task.model, task.endpoint);
    if (input.decision === 'approve' && existingWl?.tier === 'blocked') {
      throw conflict('Model is currently blocked; update the whitelist explicitly to unblock it');
    }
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
      approvedContentClasses: input.decision === 'approve' ? (input.approvedContentClasses ?? []) : [],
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
  const rawClasses = r.approved_content_classes;
  const approvedContentClasses = Array.isArray(rawClasses) ? rawClasses.map(String) : [];
  return {
    id: String(r.id),
    provider: String(r.provider),
    model: String(r.model),
    endpoint: String(r.endpoint),
    tier: r.tier as ByomTier,
    approvedContentClasses,
    revision: Number(r.revision ?? 1),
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
  private async assertActiveHostAdminInTx(client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, actorId: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM accounts a
       JOIN role_grants g ON g.account_id = a.id
       WHERE a.id = $1 AND a.active = true AND a.suspended_at IS NULL AND g.role = 'host_admin' AND g.active = true LIMIT 1`,
      [actorId],
    );
    if (!r.rows[0]) throw forbidden('Host admin required');
  }

  private async insertAuditInTx(client: { query: (sql: string, params?: unknown[]) => Promise<unknown> }, actorId: string, action: string, subjectType: string, subjectId: string, correlationId: string, detail: unknown): Promise<void> {
    await client.query(
      `INSERT INTO audit_events (id, actor_account_id, actor_kind, action, subject_type, subject_id, workstream, correlation_id, detail_hash)
       VALUES ($1, $2, 'host_admin', $3, $4, $5, NULL, $6, $7)`,
      [randomUUID(), actorId, action, subjectType, subjectId, correlationId, hashDetail(detail)],
    );
  }

  async upsertWhitelistEntry(input: { provider: string; model: string; endpoint: string; tier: ByomTier; approvedContentClasses?: string[]; reason: string; actorId: string; audit?: ByomAuditContext }): Promise<ByomWhitelistEntry> {
    const endpoint = normalizeEndpoint(input.endpoint);
    const classes = input.tier === 'blocked' ? [] : [...new Set((input.approvedContentClasses ?? []).map((c) => c.trim()).filter(Boolean))];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await takeHostAdminLock(client);
      await this.assertActiveHostAdminInTx(client, input.actorId);
      const r = await client.query(
        `INSERT INTO byom_model_whitelist (provider, model, endpoint, tier, approved_content_classes, revision, approved_by_account_id, reason, updated_at)
         VALUES ($1, $2, $3, $4, $5::text[], 1, $6, $7, now())
         ON CONFLICT (lower(provider), model, endpoint)
         DO UPDATE SET tier = EXCLUDED.tier, approved_content_classes = EXCLUDED.approved_content_classes, revision = byom_model_whitelist.revision + 1, approved_by_account_id = EXCLUDED.approved_by_account_id, reason = EXCLUDED.reason, updated_at = now()
         RETURNING *`,
        [input.provider.trim(), input.model.trim(), endpoint, input.tier, classes, input.actorId, input.reason.trim()],
      );
      const entry = mapWhitelist(r.rows[0]);
      if (input.audit) {
        await this.insertAuditInTx(client, input.actorId, 'byom.whitelist_updated', 'byom_model', entry.id, input.audit.correlationId, {
          provider: entry.provider, model: entry.model, endpoint: entry.endpoint, tier: entry.tier, approvedContentClasses: entry.approvedContentClasses, revision: entry.revision, reason: input.reason.trim(),
        });
      }
      await client.query('COMMIT');
      return entry;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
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
  async decideApprovalTask(taskId: string, input: { decision: 'approve' | 'reject'; tier?: ByomTier; approvedContentClasses?: string[]; reason: string; actorId: string; audit?: ByomAuditContext }): Promise<{ task: ByomApprovalTask; whitelistEntry?: ByomWhitelistEntry }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await takeHostAdminLock(client);
      await this.assertActiveHostAdminInTx(client, input.actorId);
      const found = await client.query('SELECT * FROM byom_approval_tasks WHERE id = $1 FOR UPDATE', [taskId]);
      if (!found.rows[0]) throw notFound('BYOM approval task not found');
      const row = found.rows[0];
      if (row.status !== 'pending') throw conflict('BYOM approval task is already decided');
      const existingWl = await client.query(
        'SELECT tier, updated_at FROM byom_model_whitelist WHERE lower(provider) = lower($1) AND model = $2 AND endpoint = $3 FOR UPDATE',
        [row.provider, row.model, row.endpoint],
      );
      if (input.decision === 'approve' && existingWl.rows[0]?.tier === 'blocked') {
        throw conflict('Model is currently blocked; update the whitelist explicitly to unblock it');
      }
      const tier: ByomTier = input.decision === 'approve' ? (input.tier ?? 'unverified') : 'blocked';
      const classes = tier === 'blocked' ? [] : [...new Set((input.approvedContentClasses ?? []).map((c) => c.trim()).filter(Boolean))];
      const status: ByomApprovalStatus = input.decision === 'approve' ? 'approved' : 'rejected';
      const updated = await client.query(
        `UPDATE byom_approval_tasks
         SET status = $2, decided_by_account_id = $3, decision_tier = $4, decision_reason = $5, decided_at = now()
         WHERE id = $1 RETURNING *`,
        [taskId, status, input.actorId, tier, input.reason.trim()],
      );
      const wl = await client.query(
        `INSERT INTO byom_model_whitelist (provider, model, endpoint, tier, approved_content_classes, revision, approved_by_account_id, reason, updated_at)
         VALUES ($1, $2, $3, $4, $5::text[], 1, $6, $7, now())
         ON CONFLICT (lower(provider), model, endpoint)
         DO UPDATE SET tier = EXCLUDED.tier, approved_content_classes = EXCLUDED.approved_content_classes, revision = byom_model_whitelist.revision + 1, approved_by_account_id = EXCLUDED.approved_by_account_id, reason = EXCLUDED.reason, updated_at = now()
         RETURNING *`,
        [row.provider, row.model, row.endpoint, tier, classes, input.actorId, input.reason.trim()],
      );
      const entry = mapWhitelist(wl.rows[0]);
      if (input.audit) {
        await this.insertAuditInTx(client, input.actorId, `byom.approval_${input.decision}d`, 'byom_approval_task', taskId, input.audit.correlationId, {
          decision: input.decision, tier: entry.tier, approvedContentClasses: entry.approvedContentClasses, revision: entry.revision, reason: input.reason.trim(),
        });
      }
      await client.query('COMMIT');
      return { task: mapTask(updated.rows[0]), whitelistEntry: entry };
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
      await client.query('SELECT id FROM byom_user_keys WHERE id = $1 AND account_id = $2 FOR UPDATE', [keyId, accountId]);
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (keyId !== null) {
        const r = await client.query(
          `SELECT k.id, k.active, w.tier
           FROM byom_user_keys k
           LEFT JOIN byom_model_whitelist w ON lower(w.provider) = lower(k.provider) AND w.model = k.model AND w.endpoint = k.endpoint
           WHERE k.id = $1 AND k.account_id = $2
           FOR UPDATE OF k`,
          [keyId, accountId],
        );
        if (!r.rows[0] || !r.rows[0].active) throw notFound('Active BYOM key not found');
        if (!r.rows[0].tier) throw forbidden('Model is not on the approved BYOM whitelist');
        if (r.rows[0].tier === 'blocked') throw forbidden('Model is blocked on the BYOM whitelist');
      }
      await client.query(
        `INSERT INTO byom_user_preferences (account_id, active_key_id, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (account_id)
         DO UPDATE SET active_key_id = EXCLUDED.active_key_id, updated_at = now()`,
        [accountId, keyId],
      );
      await client.query('COMMIT');
      return { activeKeyId: keyId };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  async getActiveKeyWithEnvelope(accountId: string): Promise<{ key: ByomUserKeyView; envelope: EncryptedKeyEnvelope } | null> {
    const r = await this.pool.query(
      `SELECT k.id, k.account_id, k.provider, k.model, k.endpoint, k.label, k.key_fingerprint, k.active, k.revoked_at, k.created_at, k.updated_at,
              k.encrypted_key, k.key_iv, k.key_tag, w.tier
       FROM byom_user_preferences p
       JOIN byom_user_keys k ON k.id = p.active_key_id
       LEFT JOIN byom_model_whitelist w ON lower(w.provider) = lower(k.provider) AND w.model = k.model AND w.endpoint = k.endpoint
       WHERE p.account_id = $1 AND k.account_id = p.account_id AND k.active = true`,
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
