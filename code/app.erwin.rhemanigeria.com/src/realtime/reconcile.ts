import type { ApiClient, Operation, ResponseRecord } from '../api/client';

// Reconcile in-flight operations after an SSE reconnect: re-fetch the
// conversation, then check each pending operation with a bounded deadline
// (3 attempts, delays 0 / 1.5s / 3s, about 5s total). Outcomes are returned
// for the caller to render; pending entries without an operation id are
// left for the caller (they were never accepted by the server).
export interface PendingOperationRef { id: string; operationId: string | null; }

export type ReconciledOutcome =
  | { kind: 'completed'; pendingId: string; operation: Operation; response: ResponseRecord }
  | { kind: 'failed'; pendingId: string; operation: Operation }
  | { kind: 'still-running'; pendingId: string };

export interface ReconcileDeps {
  sleep?: (ms: number) => Promise<void>;
  delays?: number[];
  maxAttempts?: number;
}

const DEFAULT_DELAYS = [0, 1500, 3000];

export async function reconcilePendingOperations(
  api: Pick<ApiClient, 'getConversation' | 'getOperation'>,
  conversationId: string,
  pending: PendingOperationRef[],
  deps: ReconcileDeps = {},
): Promise<{ conversation: Awaited<ReturnType<ApiClient['getConversation']>> | null; outcomes: ReconciledOutcome[] }> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const delays = deps.delays ?? DEFAULT_DELAYS;
  const maxAttempts = deps.maxAttempts ?? delays.length;
  let conversation: Awaited<ReturnType<ApiClient['getConversation']>> | null = null;
  try { conversation = await api.getConversation(conversationId); } catch { /* keep reconciling operations */ }
  const outcomes: ReconciledOutcome[] = [];
  for (const item of pending) {
    if (!item.operationId) continue;
    let outcome: ReconciledOutcome | null = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (delays[attempt]) await sleep(delays[attempt]);
      try {
        const operation = await api.getOperation(item.operationId);
        if (operation.status === 'completed' && operation.response) {
          outcome = { kind: 'completed', pendingId: item.id, operation, response: operation.response };
          break;
        }
        if (operation.status === 'failed') {
          outcome = { kind: 'failed', pendingId: item.id, operation };
          break;
        }
      } catch { /* transient: retry within the bounded deadline */ }
    }
    outcomes.push(outcome ?? { kind: 'still-running', pendingId: item.id });
  }
  return { conversation, outcomes };
}
