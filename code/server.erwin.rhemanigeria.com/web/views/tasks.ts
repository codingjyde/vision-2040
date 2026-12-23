import { page, esc } from './tabs.js';
import type { TaskContext } from '../../repository-service/task-context.js';
import type { Task } from '../../repository-service/approval.js';
export function renderTasks(tasks: Task[]): string {
  return page('tasks', 'Tasks', tasks.length ? `<ul>${tasks.map((t) => `<li><a href="/tasks/${esc(t.id)}">${esc(t.step)} · ${esc(t.status)}${t.draftRevision ? ` · revision ${t.draftRevision}` : ''}</a></li>`).join('')}</ul>` : '<p>No assigned tasks.</p>');
}
export function renderTask(ctx: TaskContext, csrfToken = ''): string {
  const t = ctx.task;
  const projection = `<details><summary>Originating conversation</summary>${ctx.projection.map((p) => `<article><p>${esc(p.text)}</p><ul>${p.citations.map((c) => `<li>${esc(c.title)} · ${esc(c.locator)}</li>`).join('')}</ul></article>`).join('') || '<p>No authorised conversation content.</p>'}</details>`;
  const form = t.status === 'open' || t.status === 'pending' ? `<form method="post" action="/api/tasks/${esc(t.id)}/decisions" class="decision-form">
    <label>Expected revision <input name="expectedRevision" type="number" required></label>
    <label>Decision <select name="decision"><option value="${t.step === 'decision_approval' ? 'approve' : 'recommend'}">${t.step === 'decision_approval' ? 'Approve' : 'Recommend'}</option><option value="reject">Reject</option></select></label>
    <label>Comment <textarea name="comment"></textarea></label>
    <input type="hidden" name="idempotencyKey" value="${esc(t.id)}-${Date.now()}">
    <input type="hidden" name="erwin-csrf" value="${esc(csrfToken)}">
    <button type="submit">Submit decision</button></form>` : `<p>Task ${esc(t.status)}.</p>`;
  return page('tasks', 'Task', `<p>Step: ${esc(t.step)} · Status: ${esc(t.status)}</p>${form}${projection}
    <h2>Comments</h2><ul>${ctx.comments.map((c) => `<li>${esc(c.body)}</li>`).join('')}</ul>
    <form method="post" action="/api/tasks/${esc(t.id)}/comments"><input type="hidden" name="erwin-csrf" value="${esc(csrfToken)}"><label>Comment <textarea name="body" required></textarea></label><button type="submit">Add comment</button></form>`);
}
