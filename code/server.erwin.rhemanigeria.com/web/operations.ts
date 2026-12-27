// T028: operation status route (owner-only). Uses the single H2 projection.
import type { FastifyInstance } from 'fastify';
import { privateHeaders } from './http.js';
import type { ConversationDeps } from './conversations.js';
import { filterResponsesForAccount } from './response-filter.js';

export function registerOperationRoutes(app: FastifyInstance, deps: ConversationDeps): void {
  app.get('/api/operations/:id', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    const op = await deps.store.getOperation((req.params as { id: string }).id, account.id);
    let response = op.responseId && deps.store.responseById ? await deps.store.responseById(op.responseId) : null;
    if (!response) response = await deps.store.responseForRequest(op.requestId);
    let projected: unknown;
    if (response && op.status === 'completed') {
      const binding = deps.loadBinding ? await deps.loadBinding(account.id) : null;
      const [first] = await filterResponsesForAccount({ policy: deps.policy, getGeneration: deps.getGeneration, canRead: deps.canRead as never, allowUngroundedChat: deps.allowUngroundedChat === true }, binding, (await deps.getGeneration?.()) ?? null, [response], async () => op.status === 'completed');
      projected = first;
    }
    return reply.send({ id: op.id, status: op.status, ...(op.errorCategory ? { errorCategory: op.errorCategory } : {}), ...(projected ? { response: projected } : {}) });
  });
}
