// T027/T029: conversation routes, worker answer handler, server-rendered
// pages. Session auth is injected via requireAccount (real: IdentityStore
// session cookie; fixtures: explicit account header). POSTs require CSRF
// double-submit when a session cookie is present.
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { unauthenticated, validationError, notFound, conflict, forbidden } from '../common/errors.js';
import { privateHeaders, readCookies, safeEqual } from './http.js';
import { registerSourceRoutes } from './source.js';
import { registerOperationRoutes } from './operations.js';
import { renderLogin } from './views/login.js';
import { renderConversation } from './views/conversations.js';
import { readFile } from 'node:fs/promises';
import type { ConversationStore, ResponseRecord } from '../repository-service/conversations.js';
import { enqueueRequest } from '../repository-service/conversations.js';
import type { JobStore } from '../worker/jobs.js';
import { searchIndex, canRead } from '../retrieval/search.js';
import type { IndexGeneration } from '../retrieval/generations.js';
import type { ErwinAgent } from '../agents/agent.js';
import { publishSafe, makeEvent, type EventBus } from '../common/events.js';
import type { EgressPolicy } from '../agents/gateway.js';
import { validateEgress, isContentClassEgressEligible } from '../agents/gateway.js';
import type { AccessPolicy, ServerBinding } from '../repository-service/authorisation.js';
import { isSessionValid, type IdentityStore, type SessionRecord } from '../repository-service/identity.js';

export interface ConversationDeps {
  store: ConversationStore; jobs: JobStore;
  policy: AccessPolicy;
  getGeneration?: () => IndexGeneration | null;
  loadBinding?: (accountId: string) => Promise<ServerBinding>;
  canRead: typeof canRead;
  agent?: ErwinAgent;
  gateway?: { embed(req: { inputs: string[]; inputType: 'query'; synthetic?: boolean; contentClass?: string }): Promise<number[][]> };
  embeddings?: Map<string, number[]>;
  // Normal answers are Approved/Released only; drafts require an explicit draft context.
  allowDraft?: boolean;
  syntheticOnly?: boolean; // fixture/test mode only; never hardcoded in production paths
  egressPolicy?: EgressPolicy; gatewayEndpoint?: string; gatewayModel?: string;
  questionClass?: string; // Access Class of the question itself for egress checks
  resolveHistorical?: (documentId: string) => { id: string; title: string; status: string | null; version: string | null; path: string; classification: string | null; workstream: string | null } | null;
  requireAccount(req: FastifyRequest): Promise<{ id: string }>;
  eventBus?: EventBus;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export function sessionAccountResolver(store: IdentityStore) {
  return async (req: FastifyRequest) => {
    const sessionId = readCookies(req)['erwin_session'];
    if (!sessionId) throw unauthenticated('Authentication required');
    const session = await store.findSession(sessionId);
    if (!isSessionValid(session)) throw unauthenticated('Session expired');
    try { await store.touchLastActive?.(session!.accountId); } catch { /* best-effort throttled touch */ }
    return { id: session!.accountId, session: session as SessionRecord };
  };
}
function requireCsrf(req: FastifyRequest, account: { session?: SessionRecord }): void {
  if (!account.session) return; // fixture resolver: no cookie session to protect
  const header = req.headers['x-csrf-token']; const cookie = readCookies(req)['erwin-csrf'];
  if (typeof header !== 'string' || !cookie || !safeEqual(header, account.session.csrfToken) || !safeEqual(cookie, account.session.csrfToken)) throw forbidden('Anti-forgery check failed');
}

export async function processRequestJob(deps: ConversationDeps, job: { payload: Record<string, unknown> }): Promise<void> {
  const { operationId, requestId, conversationId } = job.payload as { operationId: string; requestId: string; conversationId: string };
  const op = await deps.store.getOperationById(operationId);
  if (!op) throw notFound('Operation not found');
  publishSafe(deps.eventBus, makeEvent('request.thinking', { accountId: op.ownerId, conversationId, requestId, operationId }));
  await deps.store.updateOperation(operationId, { status: 'running' });
  try {
    const gen = deps.getGeneration?.();
    if (!gen || !deps.agent || !deps.loadBinding) throw new Error('retrieval unavailable');
    const conv = await deps.store.getOwned(conversationId, op.ownerId);
    const binding = await deps.loadBinding(op.ownerId);
    // Payload text is a cache only: the stored request is authoritative.
    let text = typeof job.payload.text === 'string' && job.payload.text.trim() ? job.payload.text : '';
    if (!text) {
      const stored = await deps.store.getRequestById(requestId);
      if (!stored || stored.conversationId !== conversationId) throw new Error('request not found');
      text = stored.text;
    }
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
        const [e] = await deps.gateway.embed({ inputs: [text], inputType: 'query', synthetic, contentClass: questionClass });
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
    const answer = await deps.agent.answer(text, hits, { synthetic, degraded: embedDegraded || searchDegraded, onDelta: (meta) => publishSafe(deps.eventBus, makeEvent('response.delta', { accountId: op.ownerId, conversationId, requestId, operationId, data: { sequence: meta.sequence, chars: meta.chars } })) });
    const resp: ResponseRecord = { id: randomUUID(), requestId, conversationId: conv.id, text: answer.text, servingModel: answer.servingModel, citations: answer.citations, degraded: answer.degraded, createdAt: new Date().toISOString() };
    await deps.store.recordResponse(resp);
    await deps.store.updateOperation(operationId, { status: 'completed', responseId: resp.id });
    publishSafe(deps.eventBus, makeEvent('response.completed', { accountId: op.ownerId, conversationId, requestId, operationId }));
  } catch (e) {
    await deps.store.updateOperation(operationId, { status: 'failed', errorCategory: e instanceof Error ? 'provider_unavailable' : 'internal' });
    publishSafe(deps.eventBus, makeEvent('response.failed', { accountId: op.ownerId, conversationId, requestId, operationId }));
    throw e; // no answer persisted on provider failure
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
    return reply.type('text/html').send(renderConversation(conv.title || 'Conversation', responses.map((r) => ({ text: r.text, servingModel: r.servingModel, citations: r.citations as { title: string; status: string | null; version: string | null; locator: string }[], degraded: r.degraded }))));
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
    return reply.send({ conversation: conv, responses: await deps.store.listResponses(id, account.id) });
  });
  app.post('/api/conversations', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const conv = await deps.store.create(account.id, typeof body.title === 'string' ? body.title : '');
    return reply.code(201).send({ id: conv.id, ownerId: conv.ownerId, title: conv.title, createdAt: conv.createdAt });
  });
  app.post('/api/conversations/:id/requests', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const headerKey = req.headers['idempotency-key']; const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : (typeof headerKey === 'string' ? headerKey : undefined);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!idempotencyKey || !text) throw validationError('idempotencyKey and text are required');
    const { id } = req.params as { id: string }; // params id is a string in Fastify
    const { request, replay } = await deps.store.createRequest(id, account.id, idempotencyKey, text);
    if (replay) {
      const existing = await deps.jobs.findByOperationKey(`answer:${id}:${idempotencyKey}`);
      const prev = existing ? await deps.store.getOperationById(existing.payload.operationId as string) : null;
      return reply.code(202).send({ status: 'queued', operationId: prev?.id ?? null, requestId: request.id, replay: true });
    }
    const op = await enqueueRequest(deps.store, deps.jobs, { conversationId: id, ownerId: account.id, requestId: request.id, idempotencyKey, correlationId: req.id, text });
    publishSafe(deps.eventBus, makeEvent('request.queued', { accountId: account.id, conversationId: id, requestId: request.id, operationId: op.id }));
    return reply.code(202).send({ status: 'queued', operationId: op.id, requestId: request.id });
  });
  app.get('/api/conversations/:id/export', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    const { id } = req.params as { id: string }; // params id is a string in Fastify
    const conv = await deps.store.getOwned(id, account.id);
    const responses = await deps.store.listResponses(id, account.id);
    const binding = deps.loadBinding ? await deps.loadBinding(account.id) : null;
    const visible = binding ? responses.map((r) => ({ ...r, citations: (r.citations as { documentId: string }[]).filter((c) => { const d = deps.getGeneration?.()?.documents.get(c.documentId); return d && deps.canRead(deps.policy, binding, d); }) })) : responses;
    return reply.send({ conversation: conv, responses: visible });
  });
  app.delete('/api/conversations/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    await deps.store.deleteConversation((req.params as { id: string }).id, account.id);
    return reply.code(204).send();
  });
}
export async function createConversationApp(deps: ConversationDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  registerConversationRoutes(app, deps);
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof Error && 'category' in err) { const e = err as unknown as { category: string; statusCode: number; message: string }; return reply.code(e.statusCode).send({ category: e.category, message: e.message }); }
    return reply.code(500).send({ category: 'internal', message: 'Internal error' });
  });
  return app;
}
export { notFound, conflict };
