import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { unauthenticated } from '../common/errors.js';
import { privateHeaders } from './http.js';
import type { ApprovalStore } from '../repository-service/approval.js';
import { buildDashboard, type DashboardStore, type GoalsSource, type DashboardModelStatus } from '../repository-service/dashboard.js';
import { renderDashboard } from './views/dashboard.js';
export interface DashboardDeps { store: ApprovalStore; programme: DashboardStore; goals: GoalsSource; getModelStatus: () => DashboardModelStatus; requireAccount(req: FastifyRequest): Promise<{ id: string }>; }
export function registerDashboardRoutes(app: FastifyInstance, deps: DashboardDeps): void {
  app.get('/dashboard', async (req, reply) => { privateHeaders(req, reply); let a; try { a = await deps.requireAccount(req); } catch { throw unauthenticated(); } const data = await buildDashboard({ tasks: await deps.store.openTasksFor(a.id), store: deps.programme, goals: deps.goals, modelStatus: deps.getModelStatus() }); return reply.type('text/html').send(renderDashboard(data)); });
}
export function createDashboardApp(deps: DashboardDeps): FastifyInstance { const app = Fastify({ logger: false }); registerDashboardRoutes(app, deps); app.setErrorHandler((err, _r, reply) => { const e = err as { category?: string; statusCode?: number; message?: string }; return reply.code(e.statusCode ?? 500).send({ category: e.category ?? 'internal', message: e.message ?? 'Internal error' }); }); return app; }
