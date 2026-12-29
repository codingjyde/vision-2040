// Erwin server entry point (T002). MODE parsed before loadConfig.
// The web process starts cleanly without a database: health/live works and
// auth routes are registered only with a real PostgreSQL IdentityStore.
// Conversation/source routes register only when an Approved policy verifies.
import Fastify from 'fastify';
import { loadConfig, type Config } from './common/config.js';
import { parseMode, shouldStartWeb, shouldStartWorker } from './common/mode.js';
import { createPool } from './common/database.js';
import { AppError } from './common/errors.js';
import { sendError, notFoundEnvelope, registerFormParser } from './web/http.js';
import { registerHealthRoutes } from './web/health.js';
import { registerAuthRoutes } from './web/auth.js';
import { registerMeRoutes } from './web/me.js';
import { GoogleOidcProvider } from './repository-service/identity.js';
import { PgIdentityStore, PgBindingStore } from './repository-service/pg-stores.js';
import { GitReadBoundary, LocalGitRunner } from './repository-service/git-read.js';
import { InMemoryAuditStore } from './common/audit.js';
import { InMemoryJobStore, PgJobStore, recoverExpiredLeases, claimJob, completeJob, failJob } from './worker/jobs.js';
import { dispatchJob } from './worker/dispatch.js';
import { PgOutboxStore, relayOutbox } from './worker/outbox.js';
import { registerConversationRoutes, sessionAccountResolver, type ConversationDeps } from './web/conversations.js';
import { InMemoryConversationStore, PgConversationStore } from './repository-service/conversations.js';
import { canRead } from './retrieval/search.js';
import { GenerationStore, PgGenerationStore } from './retrieval/generations.js';
import { ReconcileState, runInitialReconciliation } from './worker/reconcile-index.js';
import { ErwinAgent } from './agents/agent.js';
import { FixtureGateway, HttpGateway, QueuedGateway, RateGate, fixtureEgressPolicy, type EgressPolicy, type Gateway } from './agents/gateway.js';
import { approvedFixturePolicy } from './tests/fixtures/local.js';
import { registerDecisionDraftRoutes } from './web/decision-drafts.js';
import { registerTaskRoutes } from './web/tasks.js';
import { registerDashboardRoutes } from './web/dashboard.js';
import { registerEventRoutes } from './web/events.js';
import { registerHostAdminRoutes, registerPublicFeatureRoutes, hostErrorHandler, hostNotFoundHandler, recordHostErrorEvent } from './web/host-admin.js';
import { PgHostAdminStore } from './repository-service/host-admin.js';
import { FeatureFlagService } from './repository-service/feature-flags.js';
import { PgAuditStore, type AuditStore } from './common/audit.js';
import { PgEventBus, InMemoryEventBus, type EventBus } from './common/events.js';
import { PgApprovalStore } from './repository-service/approval.js';
import { LocalGitWrite } from './repository-service/decision-draft.js';
import { PgDashboardStore, FixtureGoalsSource, GitGoalsSource } from './repository-service/dashboard.js';
import { PgNotificationStore } from './worker/task-notifications.js';
import { ZeptoMailAdapter, type EmailSender } from './worker/zeptomail.js';
import { PgByomStore, parseVaultKey } from './repository-service/byom.js';
import { registerByomRoutes, registerHostByomRoutes } from './web/byom.js';
import { HttpGitHubBoundary } from './repository-service/git-publish.js';
import { enqueuePublication } from './repository-service/git-publish.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Resolve the access policy from the repo root whether started in repo root, code/, or code/server.erwin.rhemanigeria.com/. */
function resolvePolicyPath(): string {
  // Docker production images run outside the repository tree, so the policy
  // is supplied by bind-mount plus this explicit override (compose.production.yml).
  if (process.env.ERWIN_ACCESS_POLICY_PATH) return process.env.ERWIN_ACCESS_POLICY_PATH;
  const rel = 'corpus/governance/erwin-access-policy.json';
  if (existsSync(rel)) return rel;
  const parent = join(process.cwd(), '..', rel);
  if (existsSync(parent)) return parent;
  const grandparent = join(process.cwd(), '..', '..', rel);
  if (existsSync(grandparent)) return grandparent;
  return rel;
}
// NOTE: Chunk 3 production wiring is fail-closed. The live access policy is
// Proposed, so the try/catch below leaves all Chunk 3 routes unregistered
// until an Approved policy, bound approvers and a GitHub boundary exist.
// Tests exercise the same handlers against in-memory stores and fakes.
import { assertApprovedPolicy, loadPolicy, type AccessPolicy } from './repository-service/authorisation.js';

export { dispatchJob, type DispatchDeps, type DispatchResult } from './worker/dispatch.js';

let eventBusRef: EventBus | undefined;
function buildOpenRouterEgressPolicy(config: Config): EgressPolicy {
  if (!config.openrouterBaseUrl || !config.openrouterFallbackModel) {
    return { approvedEndpoints: [], approvedContentClasses: [], approvedModels: [], fallbackModels: [], providerApprovals: [] };
  }
  return {
    approvedEndpoints: [config.openrouterBaseUrl],
    approvedContentClasses: config.openrouterEgressContentClasses.filter((c) => c !== 'restricted'),
    approvedModels: [config.openrouterFallbackModel],
    fallbackModels: [],
    providerApprovals: config.providerApprovals
      .filter((a) => a.provider === config.openrouterBaseUrl || a.provider.toLowerCase() === 'openrouter')
      .map((a) => ({ ...a, provider: config.openrouterBaseUrl! })),
  };
}
function buildEgressPolicy(config: Config): EgressPolicy {
  if (config.fixtureMode) return fixtureEgressPolicy();
  const endpoints = [...new Set([config.providerBaseUrl, config.embedBaseUrl].filter((e): e is string => !!e))];
  const models = [...new Set([config.chatModel, config.embedModel, ...config.fallbackModels].filter((m): m is string => !!m))];
  return { approvedEndpoints: endpoints, approvedContentClasses: config.egressContentClasses.filter((c) => c !== 'restricted'), approvedModels: models, fallbackModels: config.fallbackModels, providerApprovals: config.providerApprovals };
}
let featureFlagService: FeatureFlagService | undefined;
async function primeFeatureFlagCache(): Promise<void> { if (featureFlagService) { try { await featureFlagService.isEnabled('streaming_responses'); } catch { /* fail-closed: unprimed cache reads as disabled */ } } }
function buildGateway(config: Config): Gateway | null {
  if (config.fixtureMode) return new FixtureGateway();
  if (config.providerBaseUrl && config.chatModel && config.embedModel) {
    // Async flag evaluation (cache-primed on startup); fail-closed when no service.
    // Only pass embedBaseUrl/embedEndpoint when EMBED_PROVIDER_BASE_URL was
    // explicitly configured: the gateways must be able to tell an explicit
    // embed endpoint (own key only, or no key) from a fallback to the chat
    // endpoint. config.embedBaseUrl is the resolved fallback and must not be
    // passed through as if explicit.
    const egressPolicy = buildEgressPolicy(config);
    const http = new HttpGateway({ baseUrl: config.providerBaseUrl, ...(config.providerApiKey ? { apiKey: config.providerApiKey } : {}), ...(config.embedProviderBaseUrl ? { embedBaseUrl: config.embedProviderBaseUrl } : {}), ...(config.embedProviderApiKey ? { embedApiKey: config.embedProviderApiKey } : {}), chatModel: config.chatModel, embedModel: config.embedModel, streamingEnabled: async () => (featureFlagService ? featureFlagService.isEnabled('streaming_responses') : false), egressPolicy, endpoint: config.providerBaseUrl, ...(config.embedProviderBaseUrl ? { embedEndpoint: config.embedProviderBaseUrl } : {}) });
    const openrouterPolicy = buildOpenRouterEgressPolicy(config);
    const externalFallback = config.openrouterBaseUrl && config.openrouterApiKey && config.openrouterFallbackModel
      ? {
          gateway: new HttpGateway({
            baseUrl: config.openrouterBaseUrl,
            apiKey: config.openrouterApiKey,
            chatModel: config.openrouterFallbackModel,
            embedModel: config.embedModel,
            streamingEnabled: async () => (featureFlagService ? featureFlagService.isEnabled('streaming_responses') : false),
            egressPolicy: openrouterPolicy,
            endpoint: config.openrouterBaseUrl,
          }),
          endpoint: config.openrouterBaseUrl,
          model: config.openrouterFallbackModel,
          egressPolicy: openrouterPolicy,
          apiKey: config.openrouterApiKey,
        }
      : undefined;
    return new QueuedGateway(http, new RateGate(), 50, 60000, { fallbackModels: config.fallbackModels, ...(externalFallback ? { externalFallback } : {}), egressPolicy, endpoint: config.providerBaseUrl, ...(config.embedProviderBaseUrl ? { embedEndpoint: config.embedProviderBaseUrl } : {}), embedModel: config.embedModel, ...(eventBusRef ? { eventBus: eventBusRef } : {}) });
  }
  return null;
}

function attachAgent(deps: ConversationDeps, config: Config, agent: ErwinAgent | undefined, gateway: Gateway | undefined, egress: EgressPolicy | undefined, audit?: AuditStore | undefined): ConversationDeps {
  if (agent) deps.agent = agent;
  if (gateway) deps.gateway = gateway as NonNullable<ConversationDeps['gateway']>;
  if (egress) {
    deps.egressPolicy = egress;
    if (config.fixtureMode) { deps.gatewayEndpoint = 'fixture://local'; deps.gatewayModel = 'fixture-chat-1'; }
    else if (config.providerBaseUrl) deps.gatewayEndpoint = config.providerBaseUrl;
    if (config.chatModel) deps.gatewayModel = config.chatModel;
  }
  deps.syntheticOnly = config.syntheticOnly;
  deps.allowUngroundedChat = config.allowUngroundedChat;
  deps.allowDraft = config.allowDraftRetrieval;
  if (config.webSearchProvider && config.webSearchApiKey) {
    deps.webSearch = {
      provider: config.webSearchProvider,
      apiKey: config.webSearchApiKey,
      ...(config.webSearchBaseUrl ? { baseUrl: config.webSearchBaseUrl } : {}),
      maxCallsPerTurn: config.webSearchMaxCallsPerTurn,
      timeoutMs: config.webSearchTimeoutMs,
      ...(audit ? { audit } : {}),
    };
  }
  return deps;
}
function agentDeps(config: Config): { agent?: ErwinAgent; gateway?: Gateway; egress?: EgressPolicy } {
  const gateway = buildGateway(config);
  if (!gateway) return {};
  const egress = buildEgressPolicy(config);
  const endpoint = config.fixtureMode ? 'fixture://local' : config.providerBaseUrl!;
  const model = config.fixtureMode ? 'fixture-chat-1' : config.chatModel!;
  return { agent: new ErwinAgent(gateway, egress, endpoint, model), gateway, egress };
}

function buildEmailSender(config: Config): EmailSender | undefined {
  if (!config.zeptomailEndpoint || !config.zeptomailToken || !config.zeptomailFromAddress) return undefined;
  return new ZeptoMailAdapter({
    endpoint: config.zeptomailEndpoint,
    token: config.zeptomailToken,
    from: { name: config.zeptomailFromName ?? 'Erwin', address: config.zeptomailFromAddress },
  });
}

function buildByomVaultKey(config: Config): Buffer | undefined {
  try { return parseVaultKey(config.byomVaultKey); }
  catch (e) { console.error('BYOM vault key invalid; BYOM key storage/routing disabled:', e instanceof Error ? e.message : e); return undefined; }
}

async function startWeb(config: Config) {
  const app = Fastify({ logger: false, trustProxy: config.trustedProxies });
  let installError = false;
  registerFormParser(app as never); // Once only: duplicate registration throws FST_ERR_CTP_ALREADY_PRESENT.
  const pool = createPool(config.databaseUrl);
  featureFlagService = pool ? new FeatureFlagService(new PgHostAdminStore(pool)) : undefined;
  void primeFeatureFlagCache();
  const eventBus: EventBus = pool ? new PgEventBus(config.databaseUrl, pool) : new InMemoryEventBus();
  eventBusRef = eventBus;
  if (pool) void (eventBus as PgEventBus).start();
  let demoEventDeps: { store: import('./repository-service/conversations.js').ConversationStore; approvalStore?: import('./repository-service/approval.js').ApprovalStore; requireAccount: (req: import('fastify').FastifyRequest) => Promise<{ id: string }> } | undefined;
  registerHealthRoutes(app, pool, { nodeEnv: config.nodeEnv, policyPath: resolvePolicyPath(), migrationsDir: join(process.cwd(), 'dist', 'migrations'), installError: () => installError });
  try {
  const emailSender = buildEmailSender(config);
  const byomVaultKey = buildByomVaultKey(config);
  const byomStore = pool ? new PgByomStore(pool) : undefined;
  const hostAdminBaseUrl = config.oauthAllowedOrigins.find((o) => o.includes('host.')) ?? undefined;
  const appBaseUrl = config.oauthAllowedOrigins.find((o) => !o.includes('host.') && o.startsWith('https://')) ?? config.publicBaseUrl;
  if (pool && config.googleClientId && config.googleClientSecret) {
    const authHostStore = new PgHostAdminStore(pool);
    registerAuthRoutes(app, {
      identityStore: new PgIdentityStore(pool),
      audit: new PgAuditStore(pool),
      provider: new GoogleOidcProvider(config.googleClientId, config.googleClientSecret),
      sessionTtlSeconds: config.sessionTtlSeconds,
      redirectUri: config.googleRedirectUri, allowedOrigins: config.oauthAllowedOrigins,
      cookieSecure: config.nodeEnv === 'production', eventBus,
      ...(emailSender ? { emailSender, isHostAdmin: (id: string) => authHostStore.hasActiveHostAdmin(id), baseUrl: appBaseUrl, ...(hostAdminBaseUrl ? { hostBaseUrl: hostAdminBaseUrl } : {}) } : {}),
    });
  }
  if (pool) (app as unknown as { bindingStore: PgBindingStore }).bindingStore = new PgBindingStore(pool);
  if (pool) {
    const meIdentityStore = new PgIdentityStore(pool);
    registerMeRoutes(app, { identityStore: meIdentityStore, requireAccount: sessionAccountResolver(meIdentityStore), loadBinding: (id) => new PgBindingStore(pool).loadBinding(id), chatModel: config.chatModel });
  }
  if (config.gitRemote) {
    const boundary = new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, pool ? new PgAuditStore(pool) : new InMemoryAuditStore());
    (app as unknown as { gitReadBoundary: GitReadBoundary }).gitReadBoundary = boundary;
    (app as unknown as { gitReadBoundary: GitReadBoundary; gitAuthoritativeRef: string }).gitAuthoritativeRef = config.gitAuthoritativeRef;
  }
  const { agent, gateway, egress } = agentDeps(config);
  if (pool) {
    try {
      const policy: AccessPolicy = await loadPolicy(resolvePolicyPath());
      assertApprovedPolicy(policy); // fail closed: no routes when policy is not Approved
      const pgGenerations = new PgGenerationStore(pool as never);
      const deps = attachAgent({
        eventBus, store: new PgConversationStore(pool as never), jobs: new PgJobStore(pool), featureFlags: featureFlagService,
        policy, canRead,
        getGeneration: async () => { try { return await pgGenerations.loadActive(); } catch { return null; } },
        loadBinding: (id) => new PgBindingStore(pool).loadBinding(id),
        requireAccount: sessionAccountResolver(new PgIdentityStore(pool)),
      }, config, agent, gateway, egress, new PgAuditStore(pool));
      registerConversationRoutes(app, { ...deps, production: config.nodeEnv === 'production' });
      // Chunk 3 routes share the approved policy. Approver resolution and
      // the GitHub publish boundary are not yet bound in production, so
      // drafts/tasks resolve no approver (held pending) and publication is
      // not enqueued. Decision drafts remain gated by config.
      const approvalStore = new PgApprovalStore(pool); approvalStore.bindingStore = new PgBindingStore(pool);
      const bindingStore = new PgBindingStore(pool);
      const bindingLookup = { listDecisionApprovers: (ws: string) => bindingStore.listDecisionApprovers(ws) };
      const resolveApprover = async (role: string, workstream: string): Promise<string | null> => { if (role === 'decision_approver') { const list = await bindingStore.listDecisionApprovers(workstream); return list.length === 1 ? list[0]!.accountId : null; } return null; };
      const loadBinding = (id: string) => new PgBindingStore(pool).loadBinding(id);
      const convStore = deps.store;
      demoEventDeps = { store: convStore, approvalStore, requireAccount: sessionAccountResolver(new PgIdentityStore(pool)) };
      const gitRead = config.gitRemote ? new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, new PgAuditStore(pool)) : undefined;
      registerDecisionDraftRoutes(app, {
        ...(gitRead ? { gitRead } : {}),
        production: config.nodeEnv === 'production',
        eventBus, store: approvalStore, policy, git: new LocalGitWrite(config.gitRepoRoot, config.gitDraftWorktree), enabled: config.decisionDraftsEnabled, featureFlags: featureFlagService, getRequest: (rid) => convStore.getRequestById(rid), getResponseForRequest: (rid) => convStore.responseForRequest(rid), getGeneration: async () => { try { return await pgGenerations.loadActive(); } catch { return null; } }, canRead: (doc, binding) => canRead(policy, binding, doc as never), verifyRevisionHash: async (hash) => { try { const boundary = new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, new PgAuditStore(pool)); return await boundary.isKnownCommit(hash); } catch { return false; } },
        loadBinding, resolveApprover,
        conversationExists: async (cid, owner) => { try { await convStore.getOwned(cid, owner); return true; } catch { return false; } },
        requestBelongs: async (rid, cid) => { const r = await convStore.getRequestById(rid); return r?.conversationId === cid; },
        requireAccount: sessionAccountResolver(new PgIdentityStore(pool)),
      });
      registerTaskRoutes(app, {
        production: config.nodeEnv === 'production',
        eventBus, featureFlags: featureFlagService, store: approvalStore, conversations: convStore, policy, bindingLookup,
        checker: { canView: async () => false }, loadBinding, resolveApprover,
        requireAccount: sessionAccountResolver(new PgIdentityStore(pool)),
      });
      registerDashboardRoutes(app, {
        store: approvalStore, programme: new PgDashboardStore(pool), goals: config.nodeEnv === 'production' || config.gitRemote ? new GitGoalsSource(new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, new PgAuditStore(pool)), config.gitAuthoritativeRef) : new FixtureGoalsSource(),
        getModelStatus: () => ({ status: gateway ? 'available' : 'unavailable', endpoint: config.providerBaseUrl ?? null, model: config.chatModel ?? null }),
        loadBinding,
        requireAccount: sessionAccountResolver(new PgIdentityStore(pool)),
      });
    } catch (e) {
      installError = true;
      console.error('conversation routes not registered: policy/index verification failed:', e instanceof Error ? e.message : e);
    }
  } else if (config.demoMode && config.fixtureMode) {
    // Demo header auth only in fixture mode, and demo mode is rejected in production by loadConfig.
    const generationStore = new GenerationStore();
    const demoStore = new InMemoryConversationStore();
    const demoDeps = attachAgent({
      eventBus, store: demoStore, jobs: new InMemoryJobStore(), policy: approvedFixturePolicy(), canRead,
      getGeneration: () => generationStore.active(),
      requireAccount: async (req) => { const id = req.headers['x-account-id']; if (typeof id !== 'string' || !id) throw new Error('unauthenticated'); return { id }; },
    }, config, agent, gateway, egress);
    demoEventDeps = { store: demoStore, requireAccount: demoDeps.requireAccount };
    registerConversationRoutes(app, demoDeps);
  } else if (config.demoMode) {
    console.error('demo mode requires FIXTURE_MODE=true; conversation routes not registered');
  }
  // SSE routes: web/all only (never worker). Recheck stores are bound where
  // a pool exists; in demo mode the in-memory store is bound below via
  // demoEventDeps when set, otherwise conversation recheck fails closed.
  registerEventRoutes(app, { bus: eventBus, store: demoEventDeps?.store, approvalStore: demoEventDeps?.approvalStore, featureFlags: featureFlagService, requireAccount: demoEventDeps ? demoEventDeps.requireAccount : sessionAccountResolver(new PgIdentityStore(pool as never)) });
  if (pool && config.hostAdminEnabled === true) {
    const hostAdminStore = new PgHostAdminStore(pool);
    registerHostAdminRoutes(app, { store: hostAdminStore, inviteStore: new PgIdentityStore(pool), audit: new PgAuditStore(pool), enabled: config.hostAdminEnabled === true, hostAdminSessionTtlSeconds: config.hostAdminSessionTtlSeconds, eventBus, onFeatureToggled: (key) => featureFlagService?.invalidate(key), requireAccount: sessionAccountResolver(new PgIdentityStore(pool)), ...(emailSender ? { emailSender, baseUrl: appBaseUrl } : {}) });
    if (byomStore) {
      registerHostByomRoutes(app, {
        store: byomStore,
        audit: new PgAuditStore(pool),
        hasActiveHostAdmin: (id) => hostAdminStore.hasActiveHostAdmin(id),
        requireAccount: sessionAccountResolver(new PgIdentityStore(pool)),
        hostAdminSessionTtlSeconds: config.hostAdminSessionTtlSeconds,
        allowPrivateEndpoints: config.byomAllowPrivateEndpoints,
        production: config.nodeEnv === 'production',
        enabled: true,
      });
    }
  }
  if (pool && byomStore) {
    registerByomRoutes(app, {
      store: byomStore,
      vaultKey: byomVaultKey,
      featureFlags: featureFlagService,
      audit: new PgAuditStore(pool),
      allowPrivateEndpoints: config.byomAllowPrivateEndpoints,
      production: config.nodeEnv === 'production',
      requireAccount: sessionAccountResolver(new PgIdentityStore(pool)),
    });
  }
  if (pool) registerPublicFeatureRoutes(app, { store: new PgHostAdminStore(pool) });
  } catch (e) {
    installError = true;
    console.error('required route installation failed:', e instanceof Error ? e.message : e);
  }
  const isHostPath = (url: string) => url.startsWith('/api/host/') || url.startsWith('/api/features');
  const hostDeps = pool && config.hostAdminEnabled === true ? { store: new PgHostAdminStore(pool), audit: new PgAuditStore(pool), enabled: true as const, requireAccount: sessionAccountResolver(new PgIdentityStore(pool)) } : undefined;
  app.setErrorHandler((err, req, reply) => {
    if (isHostPath(req.url)) { if (hostDeps) void recordHostErrorEvent(hostDeps, err, req); return hostErrorHandler(err, req, reply); }
    return sendError(err, req, reply);
  });
  app.setNotFoundHandler((req, reply) => {
    if (isHostPath(req.url)) return hostNotFoundHandler(req, reply);
    return notFoundEnvelope(req, reply);
  });
  await app.listen({ port: config.port, host: config.host });
  return app;
}

async function startWorker(config: Config) {
  const pool = createPool(config.databaseUrl);
  featureFlagService = pool ? new FeatureFlagService(new PgHostAdminStore(pool)) : undefined;
  void primeFeatureFlagCache();
  const store = pool ? new PgJobStore(pool) : new InMemoryJobStore();
  const generationStore = new GenerationStore();
  const pgGenerations = pool ? new PgGenerationStore(pool as never) : null;
  if (!pool) console.error('erwin worker: no DATABASE_URL; PgGenerationStore/PgJobStore unavailable; reconcile jobs will fail closed');
  // Event bus must exist before the gateway is built so model.status
  // transitions from the worker path publish to the real bus.
  const workerEventBus: EventBus = pool ? new PgEventBus(config.databaseUrl, pool) : new InMemoryEventBus();
  eventBusRef = workerEventBus;
  if (pool) void (workerEventBus as PgEventBus).start();
  let policy: AccessPolicy | undefined;
  let agent: ErwinAgent | undefined; let gateway: Gateway | undefined; let egress: EgressPolicy | undefined;
  try { policy = await loadPolicy(resolvePolicyPath()); assertApprovedPolicy(policy); const built = agentDeps(config); agent = built.agent; gateway = built.gateway; egress = built.egress; } catch (e) { policy = undefined; agent = undefined; gateway = undefined; egress = undefined; console.error('worker policy not approved; answer jobs will fail closed:', e instanceof Error ? e.message : e); }
  let cachedGeneration: ReturnType<GenerationStore['active']> = null;
  const loadBinding = pool
    ? (id: string) => new PgBindingStore(pool).loadBinding(id)
    : async () => { throw new AppError('unavailable', 'No binding store configured for worker'); };
  const byomVaultKey = buildByomVaultKey(config);
  const conversationDeps = attachAgent({
    store: pool ? new PgConversationStore(pool as never) : new InMemoryConversationStore(),
    jobs: store,
    production: config.nodeEnv === 'production',
    eventBus: workerEventBus,
    featureFlags: featureFlagService,
    ...(pool && byomVaultKey ? { byom: { store: new PgByomStore(pool), vaultKey: byomVaultKey, audit: new PgAuditStore(pool), embedModel: config.embedModel, allowPrivateEndpoints: config.byomAllowPrivateEndpoints } } : {}),
    policy: policy ?? { version: '', status: '', approval_record: null, default_effect: 'deny', workstreams: [], roles: {}, decision_authorities: {}, access_classes: {}, write_rules: [], workflow: {} },
    canRead,
    getGeneration: () => cachedGeneration,
    loadBinding,
    requireAccount: async () => { throw new AppError('unauthenticated', 'Worker has no HTTP account context'); },
  }, config, agent, gateway, egress, pool ? new PgAuditStore(pool) : undefined);
  const workerGitRead = pool && config.gitRemote && pgGenerations ? new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, pool ? new PgAuditStore(pool) : new InMemoryAuditStore()) : undefined;
  const reconcileState = workerGitRead ? new ReconcileState(generationStore, { gitReader: workerGitRead, authoritativeRef: config.gitAuthoritativeRef, publisher: async (gen) => { if (!pgGenerations) throw new Error('PgGenerationStore unavailable'); await pgGenerations.publishGeneration(gen); },
    headResolver: async (commit) => {
      if (!config.gitRemote) return false;
      try {
        const boundary = new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, pool ? new PgAuditStore(pool) : new InMemoryAuditStore());
        return (await boundary.resolveAuthoritativeCommit(config.gitAuthoritativeRef)) === commit;
      } catch { return false; }
    },
  }) : undefined;
  if (reconcileState && workerGitRead) {
    // Explicit initial reconciliation on startup (not job-only): best-effort,
    // a failure must not stop the worker polling loop.
    void runInitialReconciliation(reconcileState, workerGitRead, config.gitAuthoritativeRef).then((r) => { if (!r.applied) console.error('initial reconciliation not applied:', r.reason ?? 'unknown'); }).catch((e) => console.error('initial reconciliation failed:', e instanceof Error ? e.message : e));
  }
  console.log('erwin worker started');
  const tick = async () => {
    if (pool) await relayOutbox(new PgOutboxStore(pool), store);
    await recoverExpiredLeases(store);
    if (pgGenerations) { try { cachedGeneration = await pgGenerations.loadActive(); } catch { cachedGeneration = null; } }
    const job = await claimJob(store, 'worker-1');
    if (!job) return;
    try {
      const publishDeps = pool && policy && config.githubToken && config.githubRepo ? { store: new PgApprovalStore(pool), github: new HttpGitHubBoundary({ token: config.githubToken, repo: config.githubRepo }), policy, baseRef: config.gitAuthoritativeRef, gitRead: config.gitRemote ? new GitReadBoundary(new LocalGitRunner(), config.gitRepoRoot, new PgAuditStore(pool)) : undefined } : undefined;
      const result = await dispatchJob(job, { conversations: conversationDeps, jobs: store, ...(reconcileState ? { reconcileState } : {}), ...(publishDeps ? { publish: publishDeps } : {}) });
      if (result.unknownKind) { console.error(`job ${job.id} (${job.kind}) unknown job kind; failing terminally`); try { await store.failTerminal?.(job.id, job.attemptToken!, 'unknown_job_kind'); } catch { /* lease already expired */ } return; }
      if (result.settled) { console.log(`job ${job.id} (${job.kind}) already settled: ${result.reason ?? 'terminal'}`); return; }
      if (!result.dispatched) { console.log(`job ${job.id} (${job.kind}) not dispatched: ${result.reason ?? 'skipped'}; failing job for retry, not completing`); await failJob(store, job.id, job.attemptToken!); return; }
      await completeJob(store, job.id, job.attemptToken!);
    } catch (e) {
      console.error(`job ${job.id} (${job.kind}) failed:`, e instanceof Error ? e.message : e);
      try { await failJob(store, job.id, job.attemptToken!); } catch { /* lease already expired; recovery will retry */ }
    }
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
