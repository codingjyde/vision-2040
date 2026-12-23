import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { unauthenticated } from '../common/errors.js';
import { privateHeaders, sendError } from './http.js';
import type { ApprovalStore } from '../repository-service/approval.js';
import { buildDashboard, type DashboardStore, type GoalsSource, type DashboardModelStatus } from '../repository-service/dashboard.js';
import { renderDashboard } from './views/dashboard.js';
export interface DashboardDeps { store: ApprovalStore; programme: DashboardStore; goals: GoalsSource; getModelStatus: () => DashboardModelStatus; requireAccount(req: FastifyRequest): Promise<{ id: string }>; loadBinding?: (id: string) => Promise<import('../repository-service/authorisation.js').ServerBinding>; }
export function registerDashboardRoutes(app: FastifyInstance, deps: DashboardDeps): void {
  app.get('/dashboard', async (req, reply) => { privateHeaders(req, reply); let a; try { a = await deps.requireAccount(req); } catch { throw unauthenticated(); } const binding = deps.loadBinding ? await deps.loadBinding(a.id) : null; const readable = binding ? [...new Set([...binding.workstreams, ...binding.roles.map((r) => r.workstream).filter((w): w is string => !!w)])] : []; const data = await buildDashboard({ tasks: await deps.store.openTasksFor(a.id), store: deps.programme, goals: deps.goals, modelStatus: deps.getModelStatus(), readableWorkstreams: readable }); return reply.type('text/html').send(renderDashboard(data)); });
}
export function createDashboardApp(deps: DashboardDeps): FastifyInstance { const app = Fastify({ logger: false }); registerDashboardRoutes(app, deps); app.setErrorHandler((err, req, reply) => sendError(err, req, reply)); return app; }
