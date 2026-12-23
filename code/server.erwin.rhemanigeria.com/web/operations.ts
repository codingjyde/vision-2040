// T028: operation status route (owner-only). Citations are re-filtered
// under current permission before publication.
import type { FastifyInstance } from 'fastify';
import { privateHeaders } from './http.js';
import type { ConversationDeps } from './conversations.js';

export function registerOperationRoutes(app: FastifyInstance, deps: ConversationDeps): void {
  app.get('/api/operations/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    const op = await deps.store.getOperation((req.params as { id: string }).id, account.id);
    let response = await deps.store.responseForRequest(op.requestId);
    if (response && op.status === 'completed') {
      const binding = deps.loadBinding ? await deps.loadBinding(account.id) : null;
      if (!binding) response = null;
      else response = { ...response, citations: (response.citations as { documentId: string }[]).filter((c) => { const d = deps.getGeneration?.()?.documents.get(c.documentId); return d && deps.canRead(deps.policy, binding, d); }) };
    }
    return reply.send({ id: op.id, status: op.status, ...(op.errorCategory ? { errorCategory: op.errorCategory } : {}), ...(response ? { response } : {}) });
  });
}
