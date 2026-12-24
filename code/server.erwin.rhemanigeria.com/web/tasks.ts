import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { notFound, unauthenticated, validationError, unavailable } from '../common/errors.js';
import type { FeatureFlagService } from '../repository-service/feature-flags.js';
import { privateHeaders, requireCsrf, sendError, registerFormParser } from './http.js';
import type { ApprovalStore } from '../repository-service/approval.js';
import { decideOnTask } from '../repository-service/approval.js';
import type { AccessPolicy, ServerBinding } from '../repository-service/authorisation.js';
import type { ConversationStore } from '../repository-service/conversations.js';
import { buildTaskContext, type SourceChecker } from '../repository-service/task-context.js';
import { renderTasks, renderTask } from './views/tasks.js';
import { assertNotMaintenance } from '../repository-service/maintenance.js';
export interface TaskDeps { production?: boolean; decisionDraftsEnabled?: boolean; featureFlags?: FeatureFlagService | undefined; eventBus?: import('../common/events.js').EventBus; store: ApprovalStore; conversations: ConversationStore; policy: AccessPolicy; checker: SourceChecker; loadBinding: (id: string) => Promise<ServerBinding>; resolveApprover: (role: string, workstream: string) => Promise<string | null>; bindingLookup?: import('../repository-service/approval.js').BindingLookup; requireAccount(req: FastifyRequest): Promise<{ id: string; session?: { csrfToken: string } }>; onApprovedForPublication?: (draft: { id: string }) => Promise<void>; }
export function registerTaskRoutes(app: FastifyInstance, deps: TaskDeps): void {
  const auth = async (req: FastifyRequest) => { try { return await deps.requireAccount(req); } catch { throw unauthenticated(); } };
  const requireAssignee = async (req: FastifyRequest) => { const a = await auth(req); const t = await deps.store.getTask((req.params as { id: string }).id); if (!t || t.assigneeId !== a.id) throw notFound('Task not found'); return { a, t }; };
  app.get('/tasks', async (req, reply) => { privateHeaders(req, reply); const a = await auth(req); return reply.type('text/html').send(renderTasks(await deps.store.openTasksFor(a.id))); });
  app.get('/tasks/:id', async (req, reply) => { privateHeaders(req, reply); const { a, t } = await requireAssignee(req); return reply.type('text/html').send(renderTask(await buildTaskContext(deps, t, a.id), a.session?.csrfToken ?? '')); });
  app.post('/api/tasks/:id/decisions', async (req, reply) => {
    privateHeaders(req, reply); await assertNotMaintenance(deps); if (deps.decisionDraftsEnabled === false) throw unavailable('Decision drafts are disabled'); if (deps.featureFlags && !(await deps.featureFlags.isEnabled('tasks_approvals'))) throw unavailable('Task approvals are disabled'); if (deps.featureFlags && !(await deps.featureFlags.isEnabled('decision_drafts'))) throw unavailable('Decision drafts are disabled'); const a = await auth(req); requireCsrf(req, a);
    const b = req.body as Record<string, unknown>;
    const expectedRevision = typeof b.expectedRevision === 'number' ? b.expectedRevision : (typeof b.expectedRevision === 'string' ? Number(b.expectedRevision) : NaN);
    if (typeof b.decision !== 'string' || !Number.isInteger(expectedRevision) || typeof b.idempotencyKey !== 'string') throw validationError('decision, expectedRevision and idempotencyKey are required');
    const r = await decideOnTask({ ...deps, events: deps.eventBus }, { taskId: (req.params as { id: string }).id, actorId: a.id, decision: b.decision, expectedRevision, comment: typeof b.comment === 'string' ? b.comment : '', idempotencyKey: b.idempotencyKey });
    return reply.code(200).send({ task: r.task, draft: r.draft, nextTask: r.nextTask });
  });
  app.post('/api/tasks/:id/comments', async (req, reply) => {
    privateHeaders(req, reply); await assertNotMaintenance(deps); if (deps.decisionDraftsEnabled === false) throw unavailable('Decision drafts are disabled'); if (deps.featureFlags && !(await deps.featureFlags.isEnabled('tasks_approvals'))) throw unavailable('Task approvals are disabled'); if (deps.featureFlags && !(await deps.featureFlags.isEnabled('decision_drafts'))) throw unavailable('Decision drafts are disabled'); const a = await auth(req); requireCsrf(req, a);
    const b = req.body as Record<string, unknown>;
    if (typeof b.body !== 'string' || !b.body.trim()) throw validationError('body is required');
    const t = await deps.store.getTask((req.params as { id: string }).id); if (!t || t.assigneeId !== a.id) throw notFound('Task not found');
    const c = await deps.store.addComment({ id: randomUUID(), taskId: t.id, authorId: a.id, body: b.body, createdAt: new Date().toISOString() }); return reply.code(201).send({ comment: c });
  });
}
// Test factory only: builds a standalone app, so it registers the form parser
// itself. Production registers the parser once in main.ts startWeb and must
// never call this factory.
export function createTaskApp(deps: TaskDeps): FastifyInstance { const app = Fastify({ logger: false }); registerFormParser(app as never); registerTaskRoutes(app, deps); app.setErrorHandler((err, req, reply) => sendError(err, req, reply)); return app; }
