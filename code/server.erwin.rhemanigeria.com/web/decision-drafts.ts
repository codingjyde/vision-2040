import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { unauthenticated, unavailable, validationError } from '../common/errors.js';
import { privateHeaders, requireCsrf, registerFormParser } from './http.js';
import { createDecisionDraft, type GitWrite } from '../repository-service/decision-draft.js';
import type { ApprovalStore } from '../repository-service/approval.js';
import { reviseDraft } from '../repository-service/approval.js';
import type { AccessPolicy, ServerBinding } from '../repository-service/authorisation.js';
export interface DecisionDraftDeps { eventBus?: import('../common/events.js').EventBus; store: ApprovalStore; policy: AccessPolicy; git: GitWrite; enabled: boolean; loadBinding: (id: string) => Promise<ServerBinding>; resolveApprover: (role: string, workstream: string) => Promise<string | null>; conversationExists: (conversationId: string, ownerId: string) => Promise<boolean>; requestBelongs: (requestId: string, conversationId: string) => Promise<boolean>; requireAccount(req: FastifyRequest): Promise<{ id: string; session?: { csrfToken: string } }>; onCreated?: (draftId: string) => Promise<void>; }
export function registerDecisionDraftRoutes(app: FastifyInstance, deps: DecisionDraftDeps): void {
  registerFormParser(app as never);
  app.post('/api/conversations/:id/decision-drafts', async (req, reply) => {
    privateHeaders(req, reply);
    if (!deps.enabled) throw unavailable('Decision drafts are disabled');
    const account = await deps.requireAccount(req).catch(() => { throw unauthenticated(); });
    requireCsrf(req, account);
    const body = req.body as Record<string, unknown>;
    if (typeof body.requestId !== 'string' || typeof body.workstream !== 'string' || typeof body.documentType !== 'string' || typeof body.title !== 'string' || typeof body.content !== 'string' || typeof body.idempotencyKey !== 'string') throw validationError('requestId, workstream, documentType, title, content and idempotencyKey are required');
    const result = await createDecisionDraft({ ...deps, events: deps.eventBus }, account.id, { conversationId: (req.params as { id: string }).id, requestId: body.requestId, workstream: body.workstream, documentType: body.documentType, title: body.title, content: body.content, sourceClasses: Array.isArray(body.sourceClasses) ? body.sourceClasses.map(String) : [], sourceWorkstreams: Array.isArray(body.sourceWorkstreams) ? body.sourceWorkstreams.map(String) : [], idempotencyKey: body.idempotencyKey });
    return reply.code(201).send({ draft: result.draft, taskId: result.taskId, status: result.draft.state, excludedFromRetrieval: true });
  });
  app.post('/api/decision-drafts/:id/revise', async (req, reply) => {
    privateHeaders(req, reply);
    if (!deps.enabled) throw unavailable('Decision drafts are disabled');
    const account = await deps.requireAccount(req).catch(() => { throw unauthenticated(); });
    requireCsrf(req, account);
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.revisionHash !== 'string' || !body.revisionHash) throw validationError('revisionHash is required');
    const result = await reviseDraft({ store: deps.store, resolveApprover: deps.resolveApprover, events: deps.eventBus }, (req.params as { id: string }).id, account.id, body.revisionHash);
    return reply.code(200).send({ draft: result.draft, taskId: result.nextTask?.id ?? null });
  });
}
export function createDecisionDraftApp(deps: DecisionDraftDeps): FastifyInstance { const app = Fastify({ logger: false }); registerDecisionDraftRoutes(app, deps); app.setErrorHandler((err, _r, reply) => { const e = err as { category?: string; statusCode?: number; message?: string }; return reply.code(e.statusCode ?? 500).send({ category: e.category ?? 'internal', message: e.message ?? 'Internal error' }); }); return app; }
