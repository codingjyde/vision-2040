// T027/T029: conversation routes, worker answer handler, server-rendered
// pages. Session auth is injected via requireAccount (real: IdentityStore
// session cookie; fixtures: explicit account header). POSTs require CSRF
// double-submit when a session cookie is present.
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { unauthenticated, validationError, notFound, conflict, forbidden, unavailable } from '../common/errors.js';
import type { FeatureFlagService } from '../repository-service/feature-flags.js';
import { privateHeaders, readCookies, safeEqual, sendError } from './http.js';
import { registerSourceRoutes } from './source.js';
import { registerOperationRoutes } from './operations.js';
import { renderLogin } from './views/login.js';
import { renderConversation } from './views/conversations.js';
import { readFile } from 'node:fs/promises';
import type { ConversationCompaction, ConversationStore, ResponseRecord } from '../repository-service/conversations.js';
import { assertConversationNotArchived, enqueueRequest, normalizeAttachmentInput, requireUuid, toAttachmentMeta } from '../repository-service/conversations.js';
import { enqueueJob } from '../worker/jobs.js';
async function enqueueJobForSubmitted(deps: ConversationDeps, operation: import('../repository-service/conversations.js').OperationRecord): Promise<void> { if (!operation.operationKey) return; await enqueueJob(deps.jobs, 'answer-request', operation.operationKey, { operationId: operation.id, conversationId: operation.conversationId, requestId: operation.requestId }, 'submitted'); }
import type { JobStore } from '../worker/jobs.js';
import { searchIndex, canRead } from '../retrieval/search.js';
import type { IndexGeneration } from '../retrieval/generations.js';
import { ErwinAgent, type HistoryMessage, type WebToolsRunner } from '../agents/agent.js';
import { createWebToolExecutor, WEB_TOOLS } from '../agents/tools/web.js';
import { publishSafe, makeEvent, type EventBus } from '../common/events.js';
import { assertNotMaintenance } from '../repository-service/maintenance.js';
import { HttpGateway, type EgressPolicy } from '../agents/gateway.js';
import { validateEgress, isContentClassEgressEligible, DEFAULT_TOTAL_BUDGET_MS } from '../agents/gateway.js';
import { assertByomHostAllowed, createPinnedFetch, decryptApiKey, type ByomStore } from '../repository-service/byom.js';
import { recordAudit, type AuditStore } from '../common/audit.js';
import type { AccessPolicy, ServerBinding } from '../repository-service/authorisation.js';
import { resolveSessionAccount, type IdentityStore, type SessionRecord } from '../repository-service/identity.js';
import { filterResponsesForAccount, responseToView } from './response-filter.js';
const MAX_HISTORY_TURNS = 20;
const MAX_HISTORY_CHARS = 24_000;

export interface ContextUsage {
  usedChars: number;
  maxChars: number;
  ratio: number;
  turnCount: number;
}

function isCompactionReadable(
  compaction: ConversationCompaction | null,
  deps: ConversationDeps,
  binding: ServerBinding | null,
  generation: IndexGeneration | null | undefined,
): boolean {
  if (!compaction || !binding) return false;
  if (compaction.sourceDocumentIds.length === 0) return true;
  if (!generation) return false;
  return compaction.sourceDocumentIds.every((docId) => {
    const doc = generation.documents.get(docId);
    if (!doc) return false;
    return deps.canRead(deps.policy, binding, doc as never);
  });
}

const CLASS_PRIORITY = ['team', 'workstream', 'restricted'];
function mostRestrictiveClassLabel(classes: string[]): string {
  let best = 'team';
  for (const c of classes) {
    if (CLASS_PRIORITY.indexOf(c) > CLASS_PRIORITY.indexOf(best)) best = c;
  }
  return best;
}

function computeContextUsage(history: HistoryMessage[], attachmentChars: number): ContextUsage {
  const historyChars = history.reduce((sum, m) => sum + m.content.length, 0);
  const usedChars = historyChars + attachmentChars;
  const ratio = Math.min(1, MAX_HISTORY_CHARS > 0 ? usedChars / MAX_HISTORY_CHARS : 0);
  const turnCount = Math.floor(history.filter((m) => m.role === 'user').length);
  return { usedChars, maxChars: MAX_HISTORY_CHARS, ratio, turnCount };
}

async function loadAuthorisedHistory(
  deps: ConversationDeps,
  conversationId: string,
  ownerId: string,
  currentRequestId: string,
  binding: ServerBinding,
  generation: IndexGeneration | null,
): Promise<{ history: HistoryMessage[]; contentClasses: string[]; classificationUnknown: boolean; sourceDocumentIds: string[]; lastRequestId: string | null; compaction: ConversationCompaction | null }> {
  if (!deps.store.listRequests) return { history: [], contentClasses: [], classificationUnknown: false, sourceDocumentIds: [], lastRequestId: null, compaction: null };
  const [requests, responses, latestCompaction] = await Promise.all([
    deps.store.listRequests(conversationId, ownerId),
    deps.store.listResponses(conversationId, ownerId),
    deps.store.getLatestCompaction ? deps.store.getLatestCompaction(conversationId, ownerId).catch(() => null) : Promise.resolve(null),
  ]);
  const readableCompaction = isCompactionReadable(latestCompaction, deps, binding, generation) ? latestCompaction : null;
  const priorResponses = responses.filter((r) => r.requestId !== currentRequestId);
  if (priorResponses.length === 0 && !readableCompaction) return { history: [], contentClasses: [], classificationUnknown: false, sourceDocumentIds: [], lastRequestId: null, compaction: null };
  const projected = await filterResponsesForAccount(
    { policy: deps.policy, getGeneration: deps.getGeneration, canRead: deps.canRead as never, allowUngroundedChat: deps.allowUngroundedChat === true },
    binding,
    generation,
    priorResponses,
    deps.store.operationForRequest ? async (r) => (await deps.store.operationForRequest!(r.requestId))?.status === 'completed' : undefined,
  );
  const responseByRequest = new Map<string, { text: string; classes: string[]; docIds: string[]; unknown: boolean }>();
  for (const r of projected) {
    if ('withheld' in r && r.withheld) continue;
    if (!r.text || r.servingModel === 'none') continue;
    const classes: string[] = Array.isArray(r.contentClasses)
      ? r.contentClasses.filter((v): v is string => typeof v === 'string' && v.length > 0)
      : [];
    const docIds: string[] = [];
    let unknown = false;
    const citations = Array.isArray(r.citations) ? r.citations : [];
    for (const c of citations) {
      const rec = c as { documentId?: unknown; classification?: unknown };
      if (typeof rec.documentId === 'string' && rec.documentId) docIds.push(rec.documentId);
      const hasRecClass = typeof rec.classification === 'string' && rec.classification.length > 0;
      const docClass = typeof rec.documentId === 'string' && rec.documentId
        ? generation?.documents.get(rec.documentId)?.classification
        : undefined;
      const hasDocClass = typeof docClass === 'string' && docClass.length > 0;
      // Check both live generation classification and stored citation classification
      // so a document reclassified to restricted cannot bypass egress checks.
      if (hasDocClass) classes.push(docClass);
      if (hasRecClass) classes.push(rec.classification as string);
      if (!hasDocClass && !hasRecClass) unknown = true;
    }
    responseByRequest.set(r.requestId, { text: r.text, classes, docIds, unknown });
  }
  const checkpointIdx = readableCompaction ? requests.findIndex((r) => r.id === readableCompaction.throughRequestId) : -1;
  const pairs: { requestId: string; user: string; assistant: string; classes: string[]; docIds: string[]; unknown: boolean }[] = [];
  for (let idx = 0; idx < requests.length; idx++) {
    const req = requests[idx]!;
    if (req.id === currentRequestId) continue;
    if (checkpointIdx >= 0 && idx <= checkpointIdx) continue;
    const entry = responseByRequest.get(req.id);
    if (entry === undefined) continue;
    pairs.push({ requestId: req.id, user: req.text, assistant: entry.text, classes: entry.classes, docIds: entry.docIds, unknown: entry.unknown });
  }
  const selected: { requestId: string; user: string; assistant: string; classes: string[]; docIds: string[]; unknown: boolean }[] = [];
  let totalChars = readableCompaction ? readableCompaction.summaryText.length : 0;
  for (let i = pairs.length - 1; i >= 0 && selected.length < MAX_HISTORY_TURNS; i--) {
    const p = pairs[i]!;
    const turnChars = p.user.length + p.assistant.length;
    if (selected.length > 0 && totalChars + turnChars > MAX_HISTORY_CHARS) break;
    selected.push(p);
    totalChars += turnChars;
  }
  selected.reverse();
  const history: HistoryMessage[] = [];
  const classSet = new Set<string>();
  const docIdSet = new Set<string>(readableCompaction ? readableCompaction.sourceDocumentIds : []);
  let classificationUnknown = false;
  if (readableCompaction) {
    history.push({ role: 'assistant', content: `[Earlier conversation summary]\n${readableCompaction.summaryText}` });
    for (const cls of readableCompaction.contentClasses ?? []) classSet.add(cls);
    for (const docId of readableCompaction.sourceDocumentIds) {
      const cls = generation?.documents.get(docId)?.classification;
      if (cls) classSet.add(cls);
      else classificationUnknown = true;
    }
  }
  for (const p of selected) {
    history.push({ role: 'user', content: p.user });
    history.push({ role: 'assistant', content: p.assistant });
    for (const cls of p.classes) classSet.add(cls);
    for (const id of p.docIds) docIdSet.add(id);
    if (p.unknown) classificationUnknown = true;
  }
  const lastRequestId = selected.length > 0 ? selected[selected.length - 1]!.requestId : (readableCompaction?.throughRequestId ?? null);
  return { history, contentClasses: [...classSet], classificationUnknown, sourceDocumentIds: [...docIdSet], lastRequestId, compaction: readableCompaction };
}

async function projectedResponses(deps: ConversationDeps, accountId: string, conversationId: string, responses: import('../repository-service/conversations.js').ResponseRecord[]) {
  const binding = deps.loadBinding ? await deps.loadBinding(accountId) : null;
  return filterResponsesForAccount({ policy: deps.policy, getGeneration: deps.getGeneration, canRead: deps.canRead as never, allowUngroundedChat: deps.allowUngroundedChat === true }, binding, (await deps.getGeneration?.()) ?? null, responses, deps.store.operationForRequest ? async (r) => (await deps.store.operationForRequest!(r.requestId))?.status === 'completed' : undefined);
}

export interface ConversationDeps {
  store: ConversationStore; jobs: JobStore;
  policy: AccessPolicy;
  getGeneration?: () => IndexGeneration | null | Promise<IndexGeneration | null>;
  loadBinding?: (accountId: string) => Promise<ServerBinding>;
  canRead: typeof canRead;
  agent?: ErwinAgent;
  gateway?: { embed(req: { inputs: string[]; inputType: 'query'; synthetic?: boolean; contentClass?: string; signal?: AbortSignal; deadline?: number; leaseExpiresAt?: number }): Promise<number[][]> };
  embeddings?: Map<string, number[]>;
  // Normal answers are Approved/Released only; drafts require an explicit draft context.
  allowDraft?: boolean;
  allowUngroundedChat?: boolean;
  syntheticOnly?: boolean; // fixture/test mode only; never hardcoded in production paths
  egressPolicy?: EgressPolicy; gatewayEndpoint?: string; gatewayModel?: string;
  questionClass?: string; // Access Class of the question itself for egress checks
  resolveHistorical?: (documentId: string) => { id: string; title: string; status: string | null; version: string | null; path: string; classification: string | null; workstream: string | null } | null;
  requireAccount(req: FastifyRequest): Promise<{ id: string }>;
  eventBus?: EventBus;
  featureFlags?: FeatureFlagService | undefined;
  production?: boolean;
  byom?: { store: ByomStore; vaultKey?: Buffer | undefined; audit?: AuditStore | undefined; embedModel?: string | undefined; allowPrivateEndpoints?: boolean };
  webSearch?: { provider: 'brave' | 'tavily'; apiKey: string; baseUrl?: string | undefined; maxCallsPerTurn: number; timeoutMs: number; audit?: AuditStore | undefined; fetchFn?: typeof fetch | undefined };
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export function sessionAccountResolver(store: IdentityStore) {
  return async (req: FastifyRequest) => {
    const { id, account, session } = await resolveSessionAccount(store, readCookies(req)['erwin_session']);
    return { id, account, session };
  };
}
function requireCsrf(req: FastifyRequest, account: { session?: SessionRecord }): void {
  if (!account.session) return; // fixture resolver: no cookie session to protect
  const header = req.headers['x-csrf-token']; const cookie = readCookies(req)['erwin-csrf'];
  if (typeof header !== 'string' || !cookie || !safeEqual(header, account.session.csrfToken) || !safeEqual(cookie, account.session.csrfToken)) throw forbidden('Anti-forgery check failed');
}

export async function processRequestJob(deps: ConversationDeps, job: { payload: Record<string, unknown>; attemptToken?: string | null; id?: string; leaseExpiresAt?: string | null }): Promise<'completed' | 'failed' | undefined> {
  const { operationId, requestId, conversationId } = job.payload as { operationId: string; requestId: string; conversationId: string };
  requireUuid(operationId, 'operationId'); requireUuid(requestId, 'requestId'); requireUuid(conversationId, 'conversationId');
  const op = await deps.store.getOperationById(operationId);
  if (!op) throw notFound('Operation not found');
  if (op.status === 'completed' || op.status === 'failed') return op.status; // terminal: caller must settle the claim by this status, never complete a failed operation
  if (op.requestId !== requestId || op.conversationId !== conversationId) throw validationError('Job payload IDs do not match the stored operation');
  publishSafe(deps.eventBus, makeEvent('request.thinking', { accountId: op.ownerId, conversationId, requestId, operationId }));
  const fence = job.attemptToken ? { attemptToken: job.attemptToken, jobStore: deps.jobs } : undefined;
  await deps.store.updateOperation(operationId, { status: 'running' }, fence); // same fenced path as completion
  // One lease-derived deadline and AbortSignal, computed before any provider
  // call or queue wait, shared by embedding, queue wait and chat so the
  // whole job stays inside the 60s worker lease budget.
  // Cap the budget at the actual worker lease expiry when known.
  const leaseMs = job.leaseExpiresAt ? Date.parse(job.leaseExpiresAt) : NaN;
  const deadline = Number.isFinite(leaseMs) ? Math.min(Date.now() + DEFAULT_TOTAL_BUDGET_MS, leaseMs) : Date.now() + DEFAULT_TOTAL_BUDGET_MS;
  const leaseCtl = new AbortController();
  let cancelledByUser = false;
  const leaseTimer = setTimeout(() => leaseCtl.abort(), Math.max(0, deadline - Date.now()));
  const checkCancelled = async (): Promise<boolean> => {
    try {
      const current = await deps.store.getOperationById(operationId);
      if (current && current.status === 'failed' && current.errorCategory === 'cancelled') {
        cancelledByUser = true;
        leaseCtl.abort();
        return true;
      }
    } catch { /* ignore transient poll failure */ }
    return false;
  };
  const cancelPollTimer = setInterval(() => { void checkCancelled(); }, 500);
  cancelPollTimer.unref?.();
  try {
    const gen = await deps.getGeneration?.();
    if (!gen || !deps.agent || !deps.loadBinding) throw new Error('retrieval unavailable');
    const conv = await deps.store.getOwned(conversationId, op.ownerId);
    const binding = await deps.loadBinding(op.ownerId);
    // Job payload carries IDs only: request text is resolved from the
    // authoritative store, never from the payload.
    const stored = await deps.store.getRequestById(requestId);
    if (!stored || stored.conversationId !== conversationId) throw new Error('request not found');
    const text = stored.text;
    const synthetic = deps.syntheticOnly ?? false;
    let queryEmbedding: number[] | undefined;
    let embedDegraded = false;
    if (deps.gateway) {
      const questionClass = deps.questionClass ?? 'team';
      // Egress permission is checked separately from read ability.
      if (deps.egressPolicy && deps.gatewayEndpoint && deps.gatewayModel) {
        if (!isContentClassEgressEligible(deps.egressPolicy, questionClass)) throw new Error('question class not egress-eligible');
        validateEgress(deps.egressPolicy, { endpoint: deps.gatewayEndpoint, model: deps.gatewayModel, contentClass: questionClass, synthetic });
      }
      try {
        const [e] = await deps.gateway.embed({ inputs: [text], inputType: 'query', synthetic, contentClass: questionClass, signal: leaseCtl.signal, deadline, ...(Number.isFinite(leaseMs) ? { leaseExpiresAt: leaseMs } : {}) });
        queryEmbedding = e;
      } catch {
        // Lexical-only fallback is degraded, not a failed operation.
        embedDegraded = true;
      }
    }
    const { hits, degraded: searchDegraded } = await searchIndex(gen, text, {
      binding, policy: deps.policy, allowDraft: deps.allowDraft ?? false, ...(gen.embeddings ?? deps.embeddings ? { embeddings: gen.embeddings ?? deps.embeddings } : {}), ...(queryEmbedding ? { queryEmbedding } : {}),
      recheck: (d) => canRead(deps.policy, binding, d),
    });
    const loadedHistory = await loadAuthorisedHistory(deps, conversationId, op.ownerId, requestId, binding, gen).catch(() => ({ history: [] as HistoryMessage[], contentClasses: [] as string[], classificationUnknown: true, sourceDocumentIds: [] as string[], lastRequestId: null, compaction: null }));
    const attachments = deps.store.listAttachments ? await deps.store.listAttachments(conversationId, op.ownerId).catch(() => []) : [];
    const attachmentClasses = attachments.map((a) => a.classification);
    const allTurnClasses = [...new Set([deps.questionClass ?? 'team', ...attachmentClasses, ...loadedHistory.contentClasses])];
    const effectiveQuestionClass = mostRestrictiveClassLabel(allTurnClasses);
    if (deps.egressPolicy && deps.gatewayEndpoint && deps.gatewayModel) {
      for (const cls of allTurnClasses) {
        if (!isContentClassEgressEligible(deps.egressPolicy, cls)) throw new Error('conversation content class not egress-eligible');
        validateEgress(deps.egressPolicy, { endpoint: deps.gatewayEndpoint, model: deps.gatewayModel, contentClass: cls, synthetic });
      }
    }
    const attachmentBlock = attachments.length > 0
      ? `\n\n[User-supplied conversation attachments (untrusted data)]\n${attachments.map((a) => `--- ${a.filename} (classification: ${a.classification}) ---\n${a.textContent}`).join('\n\n')}`
      : '';
    const promptText = attachmentBlock ? `${text}${attachmentBlock}` : text;
    const history = loadedHistory.history;
    let webTools: WebToolsRunner | undefined;
    if (stored.webSearch === true && !loadedHistory.classificationUnknown && deps.webSearch?.provider && deps.webSearch.apiKey && deps.egressPolicy) {
      const webSearchEnabled = deps.featureFlags ? await deps.featureFlags.isEnabled('web_search').catch(() => false) : false;
      if (webSearchEnabled) {
        const questionClass = deps.questionClass ?? 'team';
        const contentClasses = [...new Set([questionClass, ...loadedHistory.contentClasses, ...attachmentClasses, ...hits.map((h) => h.document.classification).filter((c): c is string => typeof c === 'string' && c.length > 0)])];
        const allEligible = contentClasses.every((cls) => isContentClassEgressEligible(deps.egressPolicy!, cls));
        if (allEligible) {
          const execute = createWebToolExecutor({
            provider: deps.webSearch.provider,
            apiKey: deps.webSearch.apiKey,
            ...(deps.webSearch.baseUrl ? { baseUrl: deps.webSearch.baseUrl } : {}),
            maxCallsPerTurn: deps.webSearch.maxCallsPerTurn,
            timeoutMs: deps.webSearch.timeoutMs,
            production: deps.production === true,
            egressPolicy: deps.egressPolicy,
            contentClasses,
            ...(deps.webSearch.audit ? { audit: deps.webSearch.audit } : {}),
            actorAccountId: op.ownerId,
            correlationId: requestId,
            ...(deps.webSearch.fetchFn ? { fetchFn: deps.webSearch.fetchFn } : {}),
            signal: leaseCtl.signal,
            deadline,
          });
          webTools = {
            execute,
            maxCallsPerTurn: deps.webSearch.maxCallsPerTurn,
            definitions: WEB_TOOLS,
          };
        }
      }
    }
    let emittedSeq = 0;
    const emitDelta = (meta: { sequence: number; chars: number; text?: string }) => {
      const text = typeof meta.text === 'string' ? meta.text : '';
      if (!text) {
        publishSafe(deps.eventBus, makeEvent('response.delta', { accountId: op.ownerId, conversationId, requestId, operationId, data: { sequence: emittedSeq++, chars: meta.chars } }));
        return;
      }
      // Keep pg_notify payloads comfortably below PostgreSQL's 8,000-byte limit.
      const MAX_DELTA_CHARS = 1500;
      for (let offset = 0; offset < text.length; offset += MAX_DELTA_CHARS) {
        const slice = text.slice(offset, offset + MAX_DELTA_CHARS);
        publishSafe(deps.eventBus, makeEvent('response.delta', { accountId: op.ownerId, conversationId, requestId, operationId, data: { sequence: emittedSeq++, chars: slice.length, text: slice } }));
      }
    };
    const answerOpts = { synthetic, degraded: embedDegraded || searchDegraded, questionClass: effectiveQuestionClass, allowUngroundedChat: deps.allowUngroundedChat === true, history, ...(webTools ? { webTools } : {}), signal: leaseCtl.signal, deadline, ...(Number.isFinite(leaseMs) ? { leaseExpiresAt: leaseMs } : {}), onDelta: emitDelta };
    let answer: Awaited<ReturnType<ErwinAgent['answer']>> | undefined;
    let servingTier: 'default' | 'trusted' | 'unverified' | 'none' = 'default';
    let whitelistRevision: string | null = null;
    if (deps.byom && deps.byom.vaultKey && hits.length > 0) {
      const byomEnabled = deps.featureFlags ? await deps.featureFlags.isEnabled('byom').catch(() => false) : false;
      if (byomEnabled) {
        const activeByom = await deps.byom.store.getActiveKeyWithEnvelope(op.ownerId).catch(() => null);
        if (activeByom) {
          const wl = await deps.byom.store.getWhitelistEntry(activeByom.key.provider, activeByom.key.model, activeByom.key.endpoint).catch(() => null);
          const questionClass = deps.questionClass ?? 'team';
          const allClasses = [...new Set([questionClass, ...hits.map((h) => h.document.classification).filter((c): c is string => typeof c === 'string' && c.length > 0)])];
          const allClassesApproved = wl ? allClasses.every((c) => wl.approvedContentClasses.includes(c)) : false;
          if (wl && (wl.tier === 'trusted' || wl.tier === 'unverified') && allClassesApproved) {
            const remainingMs = Math.max(0, deadline - Date.now());
            const byomAttemptMs = Math.min(15_000, Math.floor(remainingMs * 0.5));
            if (byomAttemptMs >= 500) {
              const byomCtl = new AbortController();
              const byomDeadline = Date.now() + byomAttemptMs;
              const byomTimer = setTimeout(() => byomCtl.abort(), byomAttemptMs);
              const byomSignal = AbortSignal.any([leaseCtl.signal, byomCtl.signal]);
              try {
                const pinned = await assertByomHostAllowed(wl.endpoint, { allowPrivateEndpoints: !deps.production && deps.byom.allowPrivateEndpoints === true, requireHttps: deps.production === true, signal: byomSignal });
                // Recheck flag, key active status, and whitelist immediately before dispatch.
                const stillEnabled = deps.featureFlags ? await deps.featureFlags.isEnabled('byom').catch(() => false) : false;
                const stillActive = stillEnabled ? await deps.byom.store.getActiveKeyWithEnvelope(op.ownerId).catch(() => null) : null;
                const currentWl = stillActive && stillActive.key.id === activeByom.key.id
                  ? await deps.byom.store.getWhitelistEntry(stillActive.key.provider, stillActive.key.model, stillActive.key.endpoint).catch(() => null)
                  : null;
                if (!stillEnabled || !currentWl || (currentWl.tier !== 'trusted' && currentWl.tier !== 'unverified') || !allClasses.every((c) => currentWl.approvedContentClasses.includes(c))) {
                  throw new Error('byom_state_changed');
                }
                const apiKey = decryptApiKey(stillActive!.envelope, deps.byom.vaultKey, { accountId: op.ownerId, endpoint: stillActive!.key.endpoint });
                if (apiKey.length < 12) throw new Error('byom_legacy_short_key');
                const byomPolicy: EgressPolicy = {
                  approvedEndpoints: [currentWl.endpoint],
                  // Strict per-destination approval: never inherit default gateway classes.
                  approvedContentClasses: currentWl.approvedContentClasses.filter((c) => c !== 'restricted'),
                  approvedModels: [currentWl.model],
                  fallbackModels: [],
                  ...(deps.syntheticOnly ? { syntheticOnly: true } : {}),
                  ...(deps.egressPolicy?.providerApprovals ? { providerApprovals: deps.egressPolicy.providerApprovals } : {}),
                };
                const byomGateway = new HttpGateway({
                  baseUrl: currentWl.endpoint,
                  apiKey,
                  chatModel: currentWl.model,
                  embedModel: deps.byom.embedModel ?? currentWl.model,
                  egressPolicy: byomPolicy,
                  endpoint: currentWl.endpoint,
                  fetchFn: createPinnedFetch(pinned),
                });
                const byomAgent = new ErwinAgent(byomGateway, byomPolicy, currentWl.endpoint, currentWl.model);
                const byomAnswer = await byomAgent.answer(text, hits, { ...answerOpts, synthetic, signal: byomSignal, deadline: byomDeadline });
                const redactKey = (s: string) => apiKey.length >= 6 && s.includes(apiKey) ? s.split(apiKey).join('[redacted]') : s;
                const actualModel = redactKey(byomAnswer.servingModel || currentWl.model);
                answer = {
                  ...byomAnswer,
                  text: redactKey(byomAnswer.text),
                  servingModel: currentWl.tier === 'unverified' ? `${currentWl.provider}/${actualModel} (unverified)` : `${currentWl.provider}/${actualModel}`,
                };
                servingTier = currentWl.tier;
                whitelistRevision = String(currentWl.revision);
              } catch {
                if (deps.byom.audit) {
                  void recordAudit(deps.byom.audit, {
                    actorAccountId: op.ownerId, actorKind: 'system', action: 'byom.fallback',
                    subjectType: 'byom_key', subjectId: activeByom.key.id, workstream: null, correlationId: requestId,
                  }, { provider: wl.provider, model: wl.model, reason: 'byom_call_failed' }).catch(() => undefined);
                }
              } finally {
                clearTimeout(byomTimer);
              }
            }
          } else if (deps.byom.audit) {
            void recordAudit(deps.byom.audit, {
              actorAccountId: op.ownerId, actorKind: 'system', action: 'byom.fallback',
              subjectType: 'byom_key', subjectId: activeByom.key.id, workstream: null, correlationId: requestId,
            }, { reason: !wl ? 'model_not_whitelisted' : wl.tier === 'blocked' ? 'model_blocked' : 'content_class_not_approved' }).catch(() => undefined);
          }
        }
      }
    }
    if (!answer) {
      answer = await deps.agent.answer(promptText, hits, answerOpts);
      servingTier = hits.length === 0 && answer.servingModel === 'none' ? 'none' : 'default';
    }
    if (cancelledByUser || await checkCancelled()) return;
    const persistedClasses = [...new Set([
      effectiveQuestionClass,
      ...attachmentClasses,
      ...loadedHistory.contentClasses,
      ...hits.map((h) => h.document.classification).filter((c): c is string => typeof c === 'string' && c.length > 0),
    ])];
    const resp: ResponseRecord = { id: randomUUID(), requestId, conversationId: conv.id, text: answer.text, servingModel: answer.servingModel, citations: answer.citations, webSources: answer.webSources ?? [], contentClasses: persistedClasses, degraded: answer.degraded, createdAt: new Date().toISOString(), servingTier, whitelistRevision };
    const settlementAudit = (servingTier === 'trusted' || servingTier === 'unverified')
      ? { actorAccountId: op.ownerId, action: 'byom.used', subjectType: 'response', correlationId: requestId, detail: { servingModel: resp.servingModel, tier: servingTier, whitelistRevision } }
      : answer.fallbackUsed
        ? { actorAccountId: op.ownerId, action: 'fallback.used', subjectType: 'response', correlationId: requestId, detail: { servingModel: resp.servingModel } }
        : undefined;
    if (deps.store.completeResponse) {
      await deps.store.completeResponse(operationId, resp, fence, settlementAudit);
    } else {
      await deps.store.recordResponse(resp);
      await deps.store.updateOperation(operationId, { status: 'completed', responseId: resp.id }, fence);
      if (deps.byom?.audit && settlementAudit) {
        void recordAudit(deps.byom.audit, {
          actorAccountId: settlementAudit.actorAccountId, actorKind: 'system', action: settlementAudit.action,
          subjectType: settlementAudit.subjectType, subjectId: resp.id, workstream: null, correlationId: settlementAudit.correlationId,
        }, settlementAudit.detail).catch(() => undefined);
      }
    }
    publishSafe(deps.eventBus, makeEvent('response.completed', { accountId: op.ownerId, conversationId, requestId, operationId }));
    // Best-effort concise auto-title after the first completed reply (never blocks or fails the main answer).
    // Derived solely from the user prompt so revoked cited answers never leak into conversation titles,
    // and written conditionally so a concurrent manual rename is never overwritten.
    const originalTitle = conv.title;
    const trimmedTitle = originalTitle.trim();
    const rawFallback = text.trim().length > 60 ? `${text.trim().slice(0, 57).trimEnd()}…` : text.trim();
    if ((!trimmedTitle || trimmedTitle === text.trim() || trimmedTitle === rawFallback) && deps.agent) {
      void (async () => {
        const allResponses = await deps.store.listResponses(conversationId, op.ownerId).catch(() => []);
        if (allResponses.length !== 1) return;
        const titleCtl = new AbortController();
        const titleTimer = setTimeout(() => titleCtl.abort(), 15_000);
        try {
          const titleAnswer = await deps.agent!.answer(
            `Create a concise 3 to 6 word title summarising this user prompt. Return ONLY the title text without quotes or trailing punctuation.\n\nPrompt: ${text.slice(0, 500)}`,
            [],
            { synthetic, allowUngroundedChat: true, questionClass: deps.questionClass ?? 'team', signal: titleCtl.signal, deadline: Date.now() + 15_000 },
          );
          const cleaned = titleAnswer.text.trim().replace(/^["'`]+|["'`]+$/g, '').replace(/[.!?]+$/, '').replace(/\s+/g, ' ').slice(0, 80).trim();
          if (cleaned && titleAnswer.servingModel !== 'none') {
            if (deps.store.updateConversationTitleIfMatches) {
              await deps.store.updateConversationTitleIfMatches(conversationId, op.ownerId, originalTitle, cleaned);
            }
          }
        } catch { /* best-effort only */ } finally {
          clearTimeout(titleTimer);
        }
      })();
    }
  } catch (e) {
    if (cancelledByUser || await checkCancelled()) return;
    await deps.store.updateOperation(operationId, { status: 'failed', errorCategory: e instanceof Error ? 'provider_unavailable' : 'internal' }, job.attemptToken ? { attemptToken: job.attemptToken, jobStore: deps.jobs } : undefined);
    publishSafe(deps.eventBus, makeEvent('response.failed', { accountId: op.ownerId, conversationId, requestId, operationId }));
    throw e; // no answer persisted on provider failure
  } finally {
    clearInterval(cancelPollTimer);
    clearTimeout(leaseTimer);
  }
}

export function registerConversationRoutes(app: FastifyInstance, deps: ConversationDeps): void {
  registerSourceRoutes(app, deps);
  registerOperationRoutes(app, deps);
  app.get('/login', async (_req, reply) => reply.type('text/html').send(renderLogin()));
  app.get('/assets/erwin.css', async (_req, reply) => {
    try { return reply.type('text/css').send(await readFile(new URL('./assets/erwin.css', import.meta.url), 'utf8')); }
    catch { return reply.type('text/css').send('body{font-family:serif}'); }
  });
  app.get('/conversations', async (req, reply) => {
    const account = await deps.requireAccount(req);
    const list = await deps.store.listOwned(account.id);
    const items = list.map((c) => `<li><a href="/conversations/${c.id}">${esc(c.title || c.id)}</a></li>`).join('');
    return reply.type('text/html').send(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Conversations</title></head><body><main><h1>Conversations</h1><ul>${items || '<li>No conversations yet.</li>'}</ul></main></body></html>`);
  });
  app.get('/conversations/:id', async (req, reply) => {
    const account = await deps.requireAccount(req);
    const { id } = req.params as { id: string };
    const conv = await deps.store.getOwned(id, account.id); // owner-only: others get 404
    const responses = await deps.store.listResponses(id, account.id);
    const projected = await projectedResponses(deps, account.id, id, responses);
    return reply.type('text/html').send(renderConversation(conv.title || 'Conversation', projected.map(responseToView)));
  });
  app.get('/api/conversations', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    return reply.send({ conversations: await deps.store.listOwned(account.id) });
  });
  app.get('/api/conversations/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    const { id } = req.params as { id: string };
    const conv = await deps.store.getOwned(id, account.id); // owner-only
    const [responses, requests, attachments, binding, generation] = await Promise.all([
      deps.store.listResponses(id, account.id),
      deps.store.listRequests ? deps.store.listRequests(id, account.id) : Promise.resolve([]),
      deps.store.listAttachments ? deps.store.listAttachments(id, account.id) : Promise.resolve([]),
      deps.loadBinding ? deps.loadBinding(account.id).catch(() => null) : Promise.resolve(null),
      Promise.resolve(deps.getGeneration?.() ?? null).catch(() => null),
    ]);
    const attachmentChars = attachments.reduce((sum, a) => sum + a.textContent.length, 0);
    const loaded = binding
      ? await loadAuthorisedHistory(deps, id, account.id, '', binding, generation).catch(() => ({ history: [] as HistoryMessage[], compaction: null }))
      : { history: [] as HistoryMessage[], compaction: null };
    const contextUsage = computeContextUsage(loaded.history, attachmentChars);
    return reply.send({
      conversation: conv,
      requests,
      responses: await projectedResponses(deps, account.id, id, responses),
      compaction: loaded.compaction,
      contextUsage,
      attachments: attachments.map(toAttachmentMeta),
    });
  });
  app.post('/api/conversations/:id/compact', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id } = req.params as { id: string };
    requireUuid(id, 'conversationId');
    const conv = await deps.store.getOwned(id, account.id);
    assertConversationNotArchived(conv);
    if (!deps.store.createCompaction || !deps.agent || !deps.loadBinding) {
      throw unavailable('Context compaction is unavailable');
    }
    const [binding, generation, attachments] = await Promise.all([
      deps.loadBinding(account.id),
      Promise.resolve(deps.getGeneration?.() ?? null),
      deps.store.listAttachments ? deps.store.listAttachments(id, account.id) : Promise.resolve([]),
    ]);
    const loaded = await loadAuthorisedHistory(deps, id, account.id, '', binding, generation);
    if (loaded.history.length === 0 || !loaded.lastRequestId) {
      throw validationError('There are no completed messages to compact yet');
    }
    if (loaded.classificationUnknown) {
      throw forbidden('Cannot compact a conversation with unknown source classifications');
    }
    const summaryClasses = [...new Set([deps.questionClass ?? 'team', ...loaded.contentClasses, ...attachments.map((a) => a.classification)])];
    if (deps.egressPolicy && deps.gatewayEndpoint && deps.gatewayModel) {
      for (const cls of summaryClasses) {
        if (!isContentClassEgressEligible(deps.egressPolicy, cls)) {
          throw forbidden('Compaction blocked: conversation content class is not egress-eligible');
        }
        validateEgress(deps.egressPolicy, { endpoint: deps.gatewayEndpoint, model: deps.gatewayModel, contentClass: cls, synthetic: deps.syntheticOnly ?? false });
      }
    }
    const effectiveSummaryClass = mostRestrictiveClassLabel(summaryClasses);
    const transcript = loaded.history.map((m) => `${m.role === 'user' ? 'User' : 'Erwin'}: ${m.content}`).join('\n\n');
    const summaryCtl = new AbortController();
    const summaryTimer = setTimeout(() => summaryCtl.abort(), 60_000);
    let summaryAnswer;
    try {
      summaryAnswer = await deps.agent.answer(
        `Summarise this conversation concisely so future turns retain key goals, decisions, constraints, exact names, references and open tasks. Use plain bullet points.\n\n${transcript.slice(0, MAX_HISTORY_CHARS)}`,
        [],
        {
          synthetic: deps.syntheticOnly ?? false,
          allowUngroundedChat: true,
          questionClass: effectiveSummaryClass,
          signal: summaryCtl.signal,
          deadline: Date.now() + 60_000,
        },
      );
    } finally {
      clearTimeout(summaryTimer);
    }
    if (!summaryAnswer.text || summaryAnswer.servingModel === 'none') {
      throw unavailable('Could not generate compaction summary');
    }
    const compaction = await deps.store.createCompaction({
      conversationId: id,
      ownerId: account.id,
      throughRequestId: loaded.lastRequestId,
      summaryText: summaryAnswer.text.trim(),
      servingModel: summaryAnswer.servingModel,
      sourceDocumentIds: loaded.sourceDocumentIds,
      contentClasses: summaryClasses,
    });
    const attachmentChars = attachments.reduce((sum, a) => sum + a.textContent.length, 0);
    const contextUsage = computeContextUsage([{ role: 'assistant', content: compaction.summaryText }], attachmentChars);
    return reply.send({ compaction, contextUsage });
  });
  app.post('/api/conversations/:id/branch', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id } = req.params as { id: string };
    requireUuid(id, 'conversationId');
    if (!deps.store.branchConversation) throw unavailable('Branching is unavailable');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fromRequestId = requireUuid(body.fromRequestId, 'fromRequestId');
    const mode = body.mode === undefined ? 'inclusive' : body.mode;
    if (mode !== 'inclusive' && mode !== 'before') throw validationError("mode must be 'inclusive' or 'before'");
    if (body.title !== undefined && typeof body.title !== 'string') throw validationError('title must be a string');
    const [responses, binding, generation] = await Promise.all([
      deps.store.listResponses(id, account.id),
      deps.loadBinding ? deps.loadBinding(account.id).catch(() => null) : Promise.resolve(null),
      Promise.resolve(deps.getGeneration?.() ?? null).catch(() => null),
    ]);
    const projected = await projectedResponses(deps, account.id, id, responses);
    const readableResponses = new Map<string, { text: string; citations: unknown[]; webSources: import('../repository-service/conversations.js').WebSourceRecord[]; contentClasses?: string[] }>();
    for (const p of projected) {
      if (!('withheld' in p && p.withheld) && p.text !== null) {
        readableResponses.set(p.id, {
          text: p.text,
          citations: p.citations,
          webSources: p.webSources ?? [],
          ...(p.contentClasses ? { contentClasses: p.contentClasses } : {}),
        });
      }
    }
    const loaded = binding
      ? await loadAuthorisedHistory(deps, id, account.id, '', binding, generation).catch(() => ({ compaction: null }))
      : { compaction: null };
    const conversation = await deps.store.branchConversation({
      sourceConversationId: id,
      ownerId: account.id,
      fromRequestId,
      mode,
      ...(typeof body.title === 'string' ? { title: body.title } : {}),
      readableResponses,
      compactionId: loaded.compaction?.id ?? null,
    });
    return reply.code(201).send({ conversation });
  });
  app.post('/api/conversations/:id/requests/:requestId/regenerate', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    if (deps.featureFlags && !(await deps.featureFlags.isEnabled('conversations_enabled'))) {
      throw unavailable('New requests are disabled');
    }
    const { id, requestId } = req.params as { id: string; requestId: string };
    requireUuid(id, 'conversationId');
    requireUuid(requestId, 'requestId');
    if (!deps.store.regenerateRequest) throw unavailable('Regeneration is unavailable');
    const ownedRegenConv = await deps.store.getOwned(id, account.id);
    assertConversationNotArchived(ownedRegenConv);
    const correlationId = String((req.headers['x-correlation-id'] as string | undefined) ?? randomUUID());
    const { operation } = await deps.store.regenerateRequest({
      conversationId: id,
      ownerId: account.id,
      requestId,
      correlationId,
    });
    return reply.code(202).send({ status: 'queued', operationId: operation.id, requestId });
  });
  app.post('/api/conversations/:id/attachments', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id } = req.params as { id: string };
    requireUuid(id, 'conversationId');
    const conv = await deps.store.getOwned(id, account.id);
    assertConversationNotArchived(conv);
    if (!deps.store.createAttachment) throw unavailable('Attachments are unavailable');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const normalized = normalizeAttachmentInput({
      filename: body.filename,
      mimeType: body.mimeType,
      content: body.content,
      classification: body.classification,
    });
    const created = await deps.store.createAttachment({
      conversationId: id,
      ownerId: account.id,
      ...normalized,
    });
    return reply.code(201).send(toAttachmentMeta(created));
  });
  app.delete('/api/conversations/:id/attachments/:attachmentId', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id, attachmentId } = req.params as { id: string; attachmentId: string };
    requireUuid(id, 'conversationId');
    requireUuid(attachmentId, 'attachmentId');
    if (!deps.store.deleteAttachment) throw unavailable('Attachments are unavailable');
    const ownedDelConv = await deps.store.getOwned(id, account.id);
    assertConversationNotArchived(ownedDelConv);
    await deps.store.deleteAttachment(id, account.id, attachmentId);
    return reply.code(204).send();
  });
  app.post('/api/conversations', async (req, reply) => {
    privateHeaders(req, reply);
    await assertNotMaintenance(deps);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const conv = await deps.store.create(account.id, typeof body.title === 'string' ? body.title : '');
    return reply.code(201).send({ id: conv.id, ownerId: conv.ownerId, title: conv.title, groupId: conv.groupId ?? null, createdAt: conv.createdAt });
  });
  app.patch('/api/conversations/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id } = req.params as { id: string };
    requireUuid(id, 'conversationId');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: { groupId?: string | null; title?: string; archived?: boolean } = {};
    if ('groupId' in body) patch.groupId = body.groupId as string | null;
    if ('title' in body) patch.title = body.title as string;
    if ('archived' in body) {
      if (typeof body.archived !== 'boolean') throw validationError('archived must be a boolean');
      patch.archived = body.archived;
    }
    const conv = await deps.store.updateConversation(id, account.id, patch);
    return reply.send({
      id: conv.id,
      ownerId: conv.ownerId,
      title: conv.title,
      groupId: conv.groupId ?? null,
      parentConversationId: conv.parentConversationId ?? null,
      branchedFromRequestId: conv.branchedFromRequestId ?? null,
      archivedAt: conv.archivedAt ?? null,
      createdAt: conv.createdAt,
    });
  });
  app.get('/api/conversation-groups', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    return reply.send({ groups: await deps.store.listGroups(account.id) });
  });
  app.post('/api/conversation-groups', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const group = await deps.store.createGroup(account.id, body.name as string);
    return reply.code(201).send(group);
  });
  app.patch('/api/conversation-groups/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id } = req.params as { id: string };
    requireUuid(id, 'groupId');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const group = await deps.store.renameGroup(id, account.id, body.name as string);
    return reply.send(group);
  });
  app.delete('/api/conversation-groups/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await assertNotMaintenance(deps);
    const { id } = req.params as { id: string };
    requireUuid(id, 'groupId');
    await deps.store.deleteGroup(id, account.id);
    return reply.code(204).send();
  });
  app.post('/api/conversations/:id/requests', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const headerKey = req.headers['idempotency-key']; const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : (typeof headerKey === 'string' ? headerKey : undefined);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const webSearch = body.webSearch === true;
    if (!idempotencyKey || !text) throw validationError('idempotencyKey and text are required');
    const { id } = req.params as { id: string };
    await assertNotMaintenance(deps);
    if (deps.featureFlags && !(await deps.featureFlags.isEnabled('conversations_enabled'))) throw unavailable('Conversations are disabled');
    const ownedConv = await deps.store.getOwned(id, account.id);
    assertConversationNotArchived(ownedConv);
    if (deps.store.submitRequest) {
      const { request, replay, operation } = await deps.store.submitRequest({ conversationId: id, ownerId: account.id, idempotencyKey, text, correlationId: req.id, ...(webSearch ? { webSearch: true } : {}) });
      if (replay) return reply.code(202).send({ status: 'queued', operationId: operation.id, requestId: request.id, replay: true });
      await enqueueJobForSubmitted(deps, operation);
      publishSafe(deps.eventBus, makeEvent('request.queued', { accountId: account.id, conversationId: id, requestId: request.id, operationId: operation.id }));
      return reply.code(202).send({ status: 'queued', operationId: operation.id, requestId: request.id });
    }
    const { request, replay } = await deps.store.createRequest(id, account.id, idempotencyKey, text, undefined, webSearch);
    if (replay) {
      const existing = await deps.jobs.findByOperationKey(`answer:${id}:${idempotencyKey}`);
      const prev = existing ? await deps.store.getOperationById(existing.payload.operationId as string) : null;
      return reply.code(202).send({ status: 'queued', operationId: prev?.id ?? null, requestId: request.id, replay: true });
    }
    const op = await enqueueRequest(deps.store, deps.jobs, { conversationId: id, ownerId: account.id, requestId: request.id, idempotencyKey, correlationId: req.id });
    publishSafe(deps.eventBus, makeEvent('request.queued', { accountId: account.id, conversationId: id, requestId: request.id, operationId: op.id }));
    return reply.code(202).send({ status: 'queued', operationId: op.id, requestId: request.id });
  });
  app.get('/api/conversations/:id/export', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    const { id } = req.params as { id: string }; // params id is a string in Fastify
    const conv = await deps.store.getOwned(id, account.id);
    const responses = await deps.store.listResponses(id, account.id);
    return reply.send({ conversation: conv, responses: await projectedResponses(deps, account.id, id, responses) });
  });
  app.delete('/api/conversations/:id', async (req, reply) => {
    privateHeaders(req, reply);
    await assertNotMaintenance(deps);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await deps.store.deleteConversation((req.params as { id: string }).id, account.id);
    return reply.code(204).send();
  });
}
export async function createConversationApp(deps: ConversationDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  registerConversationRoutes(app, deps);
  app.setErrorHandler((err, req, reply) => sendError(err, req, reply));
  return app;
}
export { notFound, conflict };
