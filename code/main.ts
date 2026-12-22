// Erwin server entry point (T002). MODE parsed before loadConfig.
// The web process starts cleanly without a database: health/live works and
// auth routes are registered only with a real PostgreSQL IdentityStore.
import Fastify from 'fastify';
import { loadConfig } from './common/config.js';
import { parseMode, shouldStartWeb, shouldStartWorker } from './common/mode.js';
import { createPool } from './common/database.js';
import { AppError } from './common/errors.js';
import { registerHealthRoutes } from './web/health.js';
import { registerAuthRoutes } from './web/auth.js';
import { GoogleOidcProvider } from './repository-service/identity.js';
import { PgIdentityStore, PgBindingStore } from './repository-service/pg-stores.js';
import { GitReadBoundary, LocalGitRunner } from './repository-service/git-read.js';
import { InMemoryAuditStore } from './common/audit.js';
import { InMemoryJobStore, PgJobStore, recoverExpiredLeases, claimJob, completeJob } from './worker/jobs.js';
import { PgOutboxStore, relayOutbox } from './worker/outbox.js';

async function startWeb(config: ReturnType<typeof loadConfig>) {
  const app = Fastify({ logger: false });
  const pool = createPool(config.databaseUrl);
  registerHealthRoutes(app, pool);
  if (pool && config.googleClientId && config.googleClientSecret) {
    registerAuthRoutes(app, {
      identityStore: new PgIdentityStore(pool),
      provider: new GoogleOidcProvider(config.googleClientId, config.googleClientSecret),
      sessionTtlSeconds: config.sessionTtlSeconds,
      redirectUri: config.googleRedirectUri,
      cookieSecure: config.nodeEnv === 'production',
    });
  }
  // Retain production stores on the app instance for route/worker wiring
  // instead of discarding them. PgBindingStore loads ServerBinding from
  // role_grants/memberships/document_read_grants (fail closed).
  if (pool) (app as unknown as { bindingStore: PgBindingStore }).bindingStore = new PgBindingStore(pool);
  if (config.gitRemote) {
    // Private Git read boundary, read-only role only (GIT_READONLY_USER).
    const boundary = new GitReadBoundary(new LocalGitRunner(), process.cwd(), new InMemoryAuditStore());
    (app as unknown as { gitReadBoundary: GitReadBoundary }).gitReadBoundary = boundary;
    (app as unknown as { gitReadBoundary: GitReadBoundary; gitAuthoritativeRef: string }).gitAuthoritativeRef = config.gitAuthoritativeRef;
  }
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) return reply.code(err.statusCode).send({ category: err.category, message: err.message });
    return reply.code(500).send({ category: 'internal', message: 'Internal error' });
  });
  await app.listen({ port: config.port, host: config.host });
  return app;
}

async function startWorker(config: ReturnType<typeof loadConfig>) {
  const pool = createPool(config.databaseUrl);
  const store = pool ? new PgJobStore(pool) : new InMemoryJobStore();
  console.log('erwin worker started');
  const tick = async () => {
    if (pool) await relayOutbox(new PgOutboxStore(pool), store); // outbox before claiming, each tick
    await recoverExpiredLeases(store);
    const job = await claimJob(store, 'worker-1');
    if (job) await completeJob(store, job.id, job.attemptToken!);
  };
  const timer = setInterval(() => { tick().catch(() => undefined); }, 5000);
  return () => { clearInterval(timer); if (pool) void pool.end(); };
}

async function main(): Promise<void> {
  const mode = parseMode(process.env.MODE);
  const config = loadConfig();
  if (shouldStartWeb(mode)) await startWeb(config);
  if (shouldStartWorker(mode)) await startWorker(config);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
