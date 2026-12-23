import type { ApprovalStore, Task } from './approval.js';
import type { ConversationStore } from './conversations.js';
export interface CitationView { title: string; status: string | null; version: string | null; locator: string; documentId?: string; }
export interface ProjectionItem { responseId: string; text: string; servingModel: string; citations: CitationView[]; }
export interface TaskContext { task: Task; draftId: string | null; projection: ProjectionItem[]; comments: { id: string; authorId: string; body: string; createdAt: string }[]; }
export interface SourceChecker { canView(accountId: string, citation: Record<string, unknown>): Promise<boolean>; }
export async function buildTaskContext(deps: { store: ApprovalStore; conversations: ConversationStore; checker: SourceChecker }, task: Task, accountId: string): Promise<TaskContext> {
  const draft = task.draftId ? await deps.store.getDraft(task.draftId) : null;
  let projection: ProjectionItem[] = [];
  if (draft) {
    // Responses are loaded as the VIEWER, never the requester.
    let responses: Awaited<ReturnType<ConversationStore['listResponses']>> = [];
    let conversationAccessible = false;
    try { responses = await deps.conversations.listResponses(draft.conversationId, accountId); conversationAccessible = true; } catch { responses = []; }
    for (const r of responses) {
      const rawCitations = r.citations as Record<string, unknown>[];
      if (rawCitations.length === 0) {
        // No-citation responses only when the conversation itself is accessible to the viewer.
        if (conversationAccessible) projection.push({ responseId: r.id, text: r.text, servingModel: r.servingModel, citations: [] });
        continue;
      }
      const checks = await Promise.all(rawCitations.map((raw) => deps.checker.canView(accountId, raw)));
      if (!checks.every(Boolean)) continue; // exclude whole response if ANY citation inaccessible
      projection.push({ responseId: r.id, text: r.text, servingModel: r.servingModel, citations: rawCitations.map((raw) => ({ title: String(raw.title ?? ''), status: (raw.status as string | null) ?? null, version: (raw.version as string | null) ?? null, locator: String(raw.locator ?? ''), ...(typeof raw.documentId === 'string' ? { documentId: raw.documentId } : {}) })) });
    }
  }
  return { task, draftId: task.draftId, projection, comments: await deps.store.commentsFor(task.id) };
}
export async function listVisibleTasks(store: ApprovalStore, accountId: string): Promise<Task[]> { return store.openTasksFor(accountId); }
