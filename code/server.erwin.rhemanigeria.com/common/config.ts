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
  chatModel: string | undefined; embedModel: string | undefined;
  fallbackModels: string[]; egressContentClasses: string[]; providerApprovals: { provider: string; model: string; contentClass: string }[];
  githubToken: string | undefined; githubRepo: string | undefined;
  zeptomailEndpoint: string | undefined; zeptomailToken: string | undefined; zeptomailFrom: string | undefined;
  operatorId: string | undefined;
  hostAdminEnabled: boolean;
  hostAdminSessionTtlSeconds: number;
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
    providerBaseUrl: env.PROVIDER_BASE_URL || undefined,
    providerApiKey: env.PROVIDER_API_KEY || undefined,
    chatModel: env.CHAT_MODEL || undefined,
    embedModel: env.EMBED_MODEL || undefined,
    fallbackModels: (env.PROVIDER_FALLBACK_MODELS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    egressContentClasses: (env.EGRESS_CONTENT_CLASSES ?? 'team,workstream').split(',').map((s) => s.trim()).filter((s) => s !== 'restricted'),
    providerApprovals: parseProviderApprovals(env.PROVIDER_APPROVALS),
    githubToken: env.GITHUB_TOKEN || undefined, githubRepo: env.GITHUB_REPO || undefined,
    zeptomailEndpoint: env.ZEPTOMAIL_ENDPOINT || undefined, zeptomailToken: env.ZEPTOMAIL_TOKEN || undefined, zeptomailFrom: env.ZEPTOMAIL_FROM || undefined,
    operatorId: env.ERWIN_OPERATOR_ID || undefined,
    // Explicit opt-in only: any value other than the string 'true' is disabled.
    hostAdminEnabled: env.HOST_ADMIN_ENABLED === 'true',
    hostAdminSessionTtlSeconds: hostAdminSessionTtlSeconds,
  };
}
