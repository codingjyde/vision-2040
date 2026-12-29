// Validated server configuration. Secrets are server-only: never expose them
// to clients or log them. Spec: specs/001-system-architecture/tasks.md T007.
// MODE is parsed before loadConfig is called (see main.ts); loadConfig also
// validates it here so direct callers fail fast.
import { validationError } from './errors.js';
import { parseMode, type Mode } from './mode.js';

export interface Config {
  nodeEnv: string; mode: Mode; port: number; host: string;
  databaseUrl: string | undefined; // undefined: web starts without DB, DB routes fail closed (503)
  googleClientId: string | undefined; googleClientSecret: string | undefined;
  googleRedirectUri: string; publicBaseUrl: string;
  sessionTtlSeconds: number;
  gitRemote: string | undefined; gitAuthoritativeRef: string;
  gitReadonlyUser: string | undefined;
  decisionDraftsEnabled: boolean;
  demoMode: boolean; fixtureMode: boolean; syntheticOnly: boolean;
  providerBaseUrl: string | undefined; providerApiKey: string | undefined;
  embedProviderBaseUrl: string | undefined; embedProviderApiKey: string | undefined;
  /** Effective embedding base URL: EMBED_PROVIDER_BASE_URL ?? NVIDIA_PROVIDER_BASE_URL. */
  embedBaseUrl: string | undefined;
  chatModel: string | undefined; embedModel: string | undefined;
  fallbackModels: string[]; egressContentClasses: string[]; providerApprovals: { provider: string; model: string; contentClass: string }[];
  githubToken: string | undefined; githubRepo: string | undefined;
  zeptomailEndpoint: string | undefined; zeptomailToken: string | undefined; zeptomailFromAddress: string | undefined; zeptomailFromName: string | undefined;
  operatorId: string | undefined;
  hostAdminEnabled: boolean;
  hostAdminSessionTtlSeconds: number;
  trustedProxies: string[] | false;
  oauthAllowedOrigins: string[];
  gitRepoRoot: string;
  gitDraftWorktree: string;
  byomVaultKey: string | undefined;
  byomAllowPrivateEndpoints: boolean;
  openrouterBaseUrl: string | undefined;
  openrouterApiKey: string | undefined;
  openrouterFallbackModel: string | undefined;
  openrouterEgressContentClasses: string[];
  allowUngroundedChat: boolean;
  allowDraftRetrieval: boolean;
  webSearchProvider: 'brave' | 'tavily' | undefined;
  webSearchApiKey: string | undefined;
  webSearchBaseUrl: string | undefined;
  webSearchMaxCallsPerTurn: number;
  webSearchTimeoutMs: number;
}

export const DEFAULT_OAUTH_ALLOWED_ORIGINS = [
  'https://erwin.rhemanigeria.com', 'https://host.erwin.rhemanigeria.com',
  'http://127.0.0.1:20400', 'http://127.0.0.1:20401', 'http://127.0.0.1:20402', 'http://127.0.0.1:20403',
  'http://localhost:20400', 'http://localhost:20401', 'http://localhost:20402', 'http://localhost:20403',
];

function isValidIpv4(value: string): boolean {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}
function isValidIp(value: string): boolean {
  if (value.includes(':')) {
    try { return !!new URL(`http://[${value}]`).hostname; } catch { return false; }
  }
  return isValidIpv4(value);
}
function isValidHostname(value: string): boolean {
  if (!value || value.length > 253 || value.includes('_') || value.includes('..')) return false;
  return value.split('.').every((label) => label.length >= 1 && label.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label));
}
function isValidTrustedProxyEntry(entry: string): boolean {
  if (entry.includes('/')) {
    const [addr, prefix] = entry.split('/');
    if (!addr || prefix === undefined || !/^\d+$/.test(prefix)) return false;
    const bits = Number(prefix);
    if (addr.includes(':')) return isValidIp(addr) && bits <= 128;
    return isValidIpv4(addr) && bits <= 32;
  }
  // All-numeric dotted entries are IPv4 attempts, never hostnames.
  if (/^[0-9.]+$/.test(entry)) return isValidIpv4(entry);
  return isValidIp(entry) || isValidHostname(entry);
}
export function parseTrustedProxies(raw: string | undefined, production: boolean): string[] | false {
  if (raw === undefined) return production ? false : ['127.0.0.1', '::1'];
  const entries = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (entries.length === 0) return false;
  if (entries.some((e) => e.toLowerCase() === 'true' || e === '*')) throw validationError('TRUSTED_PROXIES must list explicit CIDRs or hostnames, never true/*');
  if (entries.some((e) => !isValidTrustedProxyEntry(e))) throw validationError('TRUSTED_PROXIES entries must be valid CIDRs, IP addresses or hostnames');
  return entries;
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [...DEFAULT_OAUTH_ALLOWED_ORIGINS];
  const origins = raw.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    let u: URL;
    try { u = new URL(s); } catch { throw validationError('OAUTH_ALLOWED_ORIGINS entries must be valid origins'); }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) throw validationError('OAUTH_ALLOWED_ORIGINS entries must be valid http(s) origins');
    return u.origin;
  });
  return [...new Set(origins)];
}

export function isAllowedOrigin(origin: string, allowedOrigins: readonly string[]): boolean {
  try { return allowedOrigins.includes(new URL(origin).origin); } catch { return false; }
}

function requireHttpUrl(value: string, name: string): void {
  let u: URL;
  try { u = new URL(value); } catch { throw validationError(`${name} must be a valid URL`); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw validationError(`${name} must use http(s)`);
}

export function parseProviderApprovals(raw: string | undefined): { provider: string; model: string; contentClass: string }[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((a): a is { provider: string; model: string; contentClass: string } => !!a && typeof (a as Record<string, unknown>).provider === 'string' && typeof (a as Record<string, unknown>).model === 'string' && typeof (a as Record<string, unknown>).contentClass === 'string').map((a) => ({ provider: a.provider, model: a.model, contentClass: a.contentClass }));
  } catch { /* fall through to provider:model:class list */ }
  return raw.split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [provider, model, contentClass] = s.split(':'); return provider && model && contentClass ? { provider, model, contentClass } : null; }).filter((a): a is { provider: string; model: string; contentClass: string } => !!a);
}
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const mode = parseMode(env.MODE); // validated before any other field is trusted
  const production = nodeEnv === 'production';
  const port = Number(env.PORT_WEB ?? 20400);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw validationError('Invalid PORT_WEB');
  const sessionTtlSeconds = Number(env.SESSION_TTL_SECONDS ?? 43200);
  if (!Number.isInteger(sessionTtlSeconds) || sessionTtlSeconds <= 0) throw validationError('Invalid SESSION_TTL_SECONDS');
  const hostAdminSessionTtlSeconds = Number(env.HOST_ADMIN_SESSION_TTL_SECONDS ?? 900);
  if (!Number.isInteger(hostAdminSessionTtlSeconds) || hostAdminSessionTtlSeconds <= 0 || hostAdminSessionTtlSeconds >= sessionTtlSeconds) throw validationError('Invalid HOST_ADMIN_SESSION_TTL_SECONDS (must be positive and shorter than SESSION_TTL_SECONDS)');
  const publicBaseUrl = env.PUBLIC_BASE_URL ?? 'http://127.0.0.1:3000';
  const googleRedirectUri = env.GOOGLE_REDIRECT_URI ?? 'http://127.0.0.1:3000/auth/google/callback';
  requireHttpUrl(publicBaseUrl, 'PUBLIC_BASE_URL');
  requireHttpUrl(googleRedirectUri, 'GOOGLE_REDIRECT_URI');
  if (env.OPENROUTER_BASE_URL) {
    requireHttpUrl(env.OPENROUTER_BASE_URL, 'OPENROUTER_BASE_URL');
    if (production && new URL(env.OPENROUTER_BASE_URL).protocol !== 'https:') {
      throw validationError('OPENROUTER_BASE_URL must use HTTPS in production');
    }
  }
  const rawWebSearchProvider = env.WEB_SEARCH_PROVIDER?.trim().toLowerCase() || undefined;
  if (rawWebSearchProvider && rawWebSearchProvider !== 'brave' && rawWebSearchProvider !== 'tavily') {
    throw validationError('WEB_SEARCH_PROVIDER must be brave or tavily when set');
  }
  const webSearchProvider = rawWebSearchProvider as 'brave' | 'tavily' | undefined;
  if (env.WEB_SEARCH_BASE_URL) {
    requireHttpUrl(env.WEB_SEARCH_BASE_URL, 'WEB_SEARCH_BASE_URL');
    if (production && new URL(env.WEB_SEARCH_BASE_URL).protocol !== 'https:') {
      throw validationError('WEB_SEARCH_BASE_URL must use HTTPS in production');
    }
  }
  const webSearchMaxCallsPerTurn = Number(env.WEB_SEARCH_MAX_CALLS_PER_TURN ?? 3);
  if (!Number.isInteger(webSearchMaxCallsPerTurn) || webSearchMaxCallsPerTurn < 1 || webSearchMaxCallsPerTurn > 10) {
    throw validationError('Invalid WEB_SEARCH_MAX_CALLS_PER_TURN (must be an integer between 1 and 10)');
  }
  const webSearchTimeoutMs = Number(env.WEB_SEARCH_TIMEOUT_MS ?? 8000);
  if (!Number.isInteger(webSearchTimeoutMs) || webSearchTimeoutMs < 500 || webSearchTimeoutMs > 30000) {
    throw validationError('Invalid WEB_SEARCH_TIMEOUT_MS (must be an integer between 500 and 30000)');
  }
  const demoMode = env.ERWIN_DEMO_MODE === '1';
  if (demoMode && production) throw validationError('ERWIN_DEMO_MODE is forbidden in production');
  if (env.FIXTURE_MODE === 'true' && production) throw validationError('FIXTURE_MODE is forbidden in production');
  if (production) {
    if (!env.DATABASE_URL) throw validationError('DATABASE_URL is required in production');
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw validationError('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required in production');
    if (!env.GIT_REMOTE) throw validationError('GIT_REMOTE is required in production');
  }
  return {
    nodeEnv, mode, port,
    host: env.HOST ?? '127.0.0.1',
    databaseUrl: env.DATABASE_URL || undefined,
    googleClientId: env.GOOGLE_CLIENT_ID || undefined,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || undefined,
    googleRedirectUri, publicBaseUrl, sessionTtlSeconds,
    gitRemote: env.GIT_REMOTE || undefined,
    gitAuthoritativeRef: env.GIT_AUTHORITATIVE_REF ?? 'refs/heads/main',
    gitReadonlyUser: env.GIT_READONLY_USER || undefined,
    decisionDraftsEnabled: env.DECISION_DRAFTS_ENABLED === 'true', // T031 gate: default false
    demoMode, fixtureMode: env.FIXTURE_MODE === 'true', syntheticOnly: env.FIXTURE_MODE === 'true',
    providerBaseUrl: env.NVIDIA_PROVIDER_BASE_URL || undefined,
    providerApiKey: env.NVIDIA_PROVIDER_API_KEY || undefined,
    embedProviderBaseUrl: env.EMBED_PROVIDER_BASE_URL || undefined,
    embedProviderApiKey: env.EMBED_PROVIDER_API_KEY || undefined,
    embedBaseUrl: env.EMBED_PROVIDER_BASE_URL || env.NVIDIA_PROVIDER_BASE_URL || undefined,
    chatModel: env.NVIDIA_CHAT_MODEL || undefined,
    embedModel: env.NVIDIA_EMBED_MODEL || undefined,
    fallbackModels: (env.NVIDIA_PROVIDER_FALLBACK_MODELS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    egressContentClasses: (env.NVIDIA_EGRESS_CONTENT_CLASSES ?? 'team,workstream').split(',').map((s) => s.trim()).filter((s) => s !== 'restricted'),
    providerApprovals: parseProviderApprovals(env.PROVIDER_APPROVALS),
    githubToken: env.GITHUB_TOKEN || undefined, githubRepo: env.GITHUB_REPO || undefined,
    zeptomailEndpoint: env.ZEPTOMAIL_ENDPOINT || undefined, zeptomailToken: env.ZEPTOMAIL_TOKEN || undefined, zeptomailFromAddress: env.ZEPTOMAIL_FROM_ADDRESS || undefined, zeptomailFromName: env.ZEPTOMAIL_FROM_NAME || undefined,
    operatorId: env.ERWIN_OPERATOR_ID || undefined,
    // Explicit opt-in only: any value other than the string 'true' is disabled.
    hostAdminEnabled: env.HOST_ADMIN_ENABLED === 'true',
    hostAdminSessionTtlSeconds: hostAdminSessionTtlSeconds,
    trustedProxies: parseTrustedProxies(env.TRUSTED_PROXIES, production),
    oauthAllowedOrigins: parseAllowedOrigins(env.OAUTH_ALLOWED_ORIGINS),
    gitRepoRoot: env.GIT_REPO_ROOT || process.cwd(),
    gitDraftWorktree: env.GIT_DRAFT_WORKTREE || `${env.GIT_REPO_ROOT || process.cwd()}/.erwin-drafts`,
    byomVaultKey: env.BYOM_VAULT_KEY || undefined,
    byomAllowPrivateEndpoints: !production && env.BYOM_ALLOW_PRIVATE_ENDPOINTS === 'true',
    openrouterBaseUrl: env.OPENROUTER_BASE_URL || undefined,
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    openrouterFallbackModel: env.OPENROUTER_FALLBACK_MODEL || undefined,
    openrouterEgressContentClasses: (env.OPENROUTER_EGRESS_CONTENT_CLASSES ?? '').split(',').map((s) => s.trim()).filter((s) => s && s !== 'restricted'),
    allowUngroundedChat: !production && env.ALLOW_UNGROUNDED_CHAT === 'true',
    allowDraftRetrieval: !production && env.ALLOW_DRAFT_RETRIEVAL === 'true',
    webSearchProvider,
    webSearchApiKey: env.WEB_SEARCH_API_KEY || undefined,
    webSearchBaseUrl: env.WEB_SEARCH_BASE_URL || undefined,
    webSearchMaxCallsPerTurn,
    webSearchTimeoutMs,
  };
}
