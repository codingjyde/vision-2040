import { describe, expect, it, vi } from 'vitest';
import { reconcilePendingOperations } from './reconcile';
import type { Operation, ResponseRecord } from '../api/client';

const response: ResponseRecord = {
  id: 'resp1', requestId: 'req1', conversationId: 'c1', text: 'Answer.', servingModel: 'model-x',
  citations: [], degraded: false, createdAt: 'now',
};
const conv = { conversation: { id: 'c1', ownerId: 'a', title: 'T', createdAt: 'now' }, responses: [] as ResponseRecord[] };

function apiWith(getOperation: ReturnType<typeof vi.fn>) {
  return {
    getConversation: vi.fn(async () => conv),
    getOperation,
  };
}

describe('reconcilePendingOperations', () => {
  it('re-fetches the conversation and renders a completed operation', async () => {
    const getOperation = vi.fn(async (): Promise<Operation> => ({ id: 'op1', status: 'completed', response }));
    const { conversation, outcomes } = await reconcilePendingOperations(apiWith(getOperation), 'c1', [{ id: 'p1', operationId: 'op1' }], { sleep: async () => undefined });
    expect(conversation).toEqual(conv);
    expect(outcomes).toEqual([{ kind: 'completed', pendingId: 'p1', operation: { id: 'op1', status: 'completed', response }, response }]);
  });

  it('reports a failed operation', async () => {
    const getOperation = vi.fn(async (): Promise<Operation> => ({ id: 'op1', status: 'failed', errorCategory: 'unavailable' }));
    const { outcomes } = await reconcilePendingOperations(apiWith(getOperation), 'c1', [{ id: 'p1', operationId: 'op1' }], { sleep: async () => undefined });
    expect(outcomes[0]).toMatchObject({ kind: 'failed', pendingId: 'p1' });
  });

  it('is bounded: still-running after max attempts', async () => {
    const getOperation = vi.fn(async (): Promise<Operation> => ({ id: 'op1', status: 'running' }));
    const { outcomes } = await reconcilePendingOperations(apiWith(getOperation), 'c1', [{ id: 'p1', operationId: 'op1' }], { sleep: async () => undefined });
    expect(getOperation).toHaveBeenCalledTimes(3);
    expect(outcomes).toEqual([{ kind: 'still-running', pendingId: 'p1' }]);
  });

  it('skips pending entries without an operation id', async () => {
    const getOperation = vi.fn();
    const { outcomes } = await reconcilePendingOperations(apiWith(getOperation), 'c1', [{ id: 'p1', operationId: null }]);
    expect(getOperation).not.toHaveBeenCalled();
    expect(outcomes).toEqual([]);
  });
});
