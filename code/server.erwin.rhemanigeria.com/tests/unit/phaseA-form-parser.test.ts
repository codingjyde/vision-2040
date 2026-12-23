import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerTaskRoutes } from '../../web/tasks.js';
import { registerDashboardRoutes } from '../../web/dashboard.js';
import { registerFormParser, sendError } from '../../web/http.js';
import { InMemoryApprovalStore } from '../../repository-service/approval.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryDashboardStore, FixtureGoalsSource } from '../../repository-service/dashboard.js';
import { approvedFixturePolicy } from '../../tests/fixtures/local.js';

test('single form parser registration allows Tasks+Dashboard, /tasks not 500', async () => {
  const store = new InMemoryApprovalStore();
  const app = Fastify({ logger: false });
  registerFormParser(app as never);
  registerTaskRoutes(app, {
    store, conversations: new InMemoryConversationStore(), policy: approvedFixturePolicy(),
    checker: { canView: async () => false }, loadBinding: async () => { throw new Error('no binding'); },
    resolveApprover: async () => null, requireAccount: async () => { throw new Error('unauthenticated'); },
  } as never);
  registerDashboardRoutes(app, {
    store, programme: new InMemoryDashboardStore(), goals: new FixtureGoalsSource(),
    getModelStatus: () => ({ status: 'unavailable', endpoint: null, model: null }),
    requireAccount: async () => { throw new Error('unauthenticated'); },
  });
  app.setErrorHandler((err, req, reply) => sendError(err, req, reply));
  const res = await app.inject({ method: 'GET', url: '/tasks' });
  assert.ok([200, 401].includes(res.statusCode), `expected 200/401, got ${res.statusCode}`);
  assert.notEqual(res.statusCode, 500);
  await app.close();
});
