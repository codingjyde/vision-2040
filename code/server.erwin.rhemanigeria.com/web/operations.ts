// T028: operation status route (owner-only). Uses the single H2 projection.
import type { FastifyInstance } from 'fastify';
import { conflict } from '../common/errors.js';
import { makeEvent, publishSafe } from '../common/events.js';
import { privateHeaders, requireCsrf } from './http.js';
import type { ConversationDeps } from './conversations.js';
import { filterResponsesForAccount } from './response-filter.js';
import { requireUuid } from '../repository-service/conversations.js';
import type { SessionRecord } from '../repository-service/identity.js';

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

  app.post('/api/operations/:id/cancel', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req) as { id: string; session?: SessionRecord };
    requireCsrf(req, account);
    const id = requireUuid((req.params as { id: string }).id, 'operationId');
    if (!deps.store.cancelOperation) {
      throw conflict('Operation cancellation is not supported');
    }
    const cancelled = await deps.store.cancelOperation(id, account.id);
    publishSafe(deps.eventBus, makeEvent('response.failed', {
      accountId: account.id,
      conversationId: cancelled.conversationId,
      requestId: cancelled.requestId,
      operationId: cancelled.id,
      data: { errorCategory: 'cancelled' },
    }));
    return reply.send({ id: cancelled.id, status: 'failed', errorCategory: 'cancelled' });
  });
}
