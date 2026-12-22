// Worker job dispatch: claimed jobs are actually dispatched by kind.
// Unknown kinds are reported as skipped (caller completes, not fails).
import type { Job } from './jobs.js';
import { processRequestJob, type ConversationDeps } from '../web/conversations.js';
import { handleReconcileJob, type CommitEvent, type ReconcileState } from './reconcile-index.js';

export interface DispatchDeps {
  conversations: ConversationDeps;
  reconcileState?: ReconcileState;
}
export interface DispatchResult { dispatched: boolean; kind: string; reason?: string }
export async function dispatchJob(job: Job, deps: DispatchDeps): Promise<DispatchResult> {
  switch (job.kind) {
    case 'answer-request':
      await processRequestJob(deps.conversations, { payload: job.payload });
      return { dispatched: true, kind: job.kind };
    case 'reconcile-index': {
      if (!deps.reconcileState) return { dispatched: false, kind: job.kind, reason: 'no reconcile state configured' };
      const event = job.payload.event as CommitEvent | undefined;
      if (!event) return { dispatched: false, kind: job.kind, reason: 'reconcile job payload missing event' };
      await handleReconcileJob(deps.reconcileState, event);
      return { dispatched: true, kind: job.kind };
    }
    default:
      return { dispatched: false, kind: job.kind, reason: 'unknown job kind' };
  }
}
