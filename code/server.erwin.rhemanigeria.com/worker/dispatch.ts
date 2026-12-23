// Worker job dispatch: claimed jobs are actually dispatched by kind.
// Unknown kinds are reported as skipped (caller completes, not fails).
import type { Job } from './jobs.js';
import { processRequestJob, type ConversationDeps } from '../web/conversations.js';
import { handleReconcileJob, type CommitEvent, type ReconcileState } from './reconcile-index.js';
import { handlePublishJob } from './publish.js';
import { sendUrgent, sendDailyDigest, escalateOverdue, type NotificationDeps } from './task-notifications.js';
import type { GitHubBoundary } from '../repository-service/git-publish.js';
import type { ApprovalStore } from '../repository-service/approval.js';
import type { AccessPolicy } from '../repository-service/authorisation.js';

export interface DispatchDeps {
  conversations: ConversationDeps;
  reconcileState?: ReconcileState;
  publish?: { store: ApprovalStore; github: GitHubBoundary; policy: AccessPolicy; baseRef?: string };
  notifications?: NotificationDeps;
}
export interface DispatchResult { dispatched: boolean; kind: string; reason?: string }
export async function dispatchJob(job: Job, deps: DispatchDeps): Promise<DispatchResult> {
  switch (job.kind) {
    case 'answer-request':
      await processRequestJob(deps.conversations, { payload: job.payload, attemptToken: job.attemptToken, id: job.id });
      return { dispatched: true, kind: job.kind };
    case 'reconcile-index': {
      if (!deps.reconcileState) throw new Error('reconcile-index job requires a configured reconcile state (PgGenerationStore + verified head resolver); failing closed');
      const commit = typeof job.payload.commit === 'string' ? job.payload.commit : undefined;
      const sequence = typeof job.payload.sequence === 'number' ? job.payload.sequence : undefined;
      if (commit && sequence !== undefined) {
        const paths = Array.isArray(job.payload.paths) ? job.payload.paths.filter((x): x is string => typeof x === 'string') : undefined;
        const result = await deps.reconcileState.applyGit(commit, sequence, paths);
        if (!result.applied) throw new Error(`reconcile-index not applied: ${result.reason ?? 'unverified head'}`);
        return { dispatched: true, kind: job.kind };
      }
      const event = job.payload.event as CommitEvent | undefined;
      if (!event) throw new Error('reconcile job payload missing event');
      const result = await handleReconcileJob(deps.reconcileState, event);
      if (!result.applied) throw new Error(`reconcile-index not applied: ${result.reason ?? 'unverified head'}`);
      return { dispatched: true, kind: job.kind };
    }
    case 'publish-draft': {
      if (!deps.publish) return { dispatched: false, kind: job.kind, reason: 'no publish boundary configured' };
      await handlePublishJob(deps.publish, job);
      return { dispatched: true, kind: job.kind };
    }
    case 'notify-urgent': {
      if (!deps.notifications) return { dispatched: false, kind: job.kind, reason: 'no notification deps configured' };
      const task = await deps.notifications.store.getTask(String(job.payload.taskId));
      if (!task) return { dispatched: false, kind: job.kind, reason: 'task not found' };
      await sendUrgent(deps.notifications, task);
      return { dispatched: true, kind: job.kind };
    }
    case 'notify-digest': {
      if (!deps.notifications) return { dispatched: false, kind: job.kind, reason: 'no notification deps configured' };
      await sendDailyDigest(deps.notifications, String(job.payload.accountId), String(job.payload.date));
      return { dispatched: true, kind: job.kind };
    }
    case 'notify-escalation': {
      if (!deps.notifications) return { dispatched: false, kind: job.kind, reason: 'no notification deps configured' };
      const task = await deps.notifications.store.getTask(String(job.payload.taskId));
      if (!task) return { dispatched: false, kind: job.kind, reason: 'task not found' };
      await escalateOverdue(deps.notifications, task, String(job.payload.ownerId ?? task.assigneeId ?? ''));
      return { dispatched: true, kind: job.kind };
    }
    default:
      return { dispatched: false, kind: job.kind, reason: 'unknown job kind' };
  }
}
