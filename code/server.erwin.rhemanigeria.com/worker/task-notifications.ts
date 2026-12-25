import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { conflict } from '../common/errors.js';
import type { ApprovalStore, Task } from '../repository-service/approval.js';
import type { EmailSender } from './zeptomail.js';
import { renderDailyDigestEmail, renderOverdueEscalationEmail, renderUrgentTaskEmail } from './email-templates.js';
export interface Notification { id: string; uniqueKey: string; kind: string; recipientId: string; taskId: string | null; status: 'pending' | 'sent' | 'unknown' | 'failed' | 'ambiguous' | 'reconciled'; receipt: string | null; payload: Record<string, unknown>; createdAt: string; updatedAt: string; }
export interface NotificationStore { claim(uniqueKey: string, n: Notification): Promise<Notification>; get(uniqueKey: string): Promise<Notification | null>; update(id: string, patch: Partial<Notification>): Promise<Notification>; }
export class InMemoryNotificationStore implements NotificationStore {
  items = new Map<string, Notification>();
  async claim(key: string, n: Notification) { if (this.items.has(key)) throw conflict('Notification already claimed'); this.items.set(key, { ...n }); return n; }
  async get(key: string) { return this.items.get(key) ?? null; }
  async update(id: string, patch: Partial<Notification>) { const n = [...this.items.values()].find((x) => x.id === id); if (!n) throw conflict('Notification not found'); Object.assign(n, patch, { updatedAt: new Date().toISOString() }); return n; }
}
const ts = (v: unknown): string => v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '';
type Row = Record<string, unknown>;
export class PgNotificationStore implements NotificationStore {
  constructor(private readonly pool: pg.Pool) {}
  async claim(key: string, n: Notification) { try { await this.pool.query('INSERT INTO notifications (id,unique_key,kind,recipient_id,task_id,status,receipt,payload) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [n.id, n.uniqueKey, n.kind, n.recipientId, n.taskId, n.status, n.receipt, JSON.stringify(n.payload)]); } catch (e: unknown) { if ((e as { code?: string }).code === '23505') throw conflict('Notification already claimed'); throw e; } return n; }
  async get(key: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM notifications WHERE unique_key=$1', [key]); const r = rows[0]; return r ? { id: r.id as string, uniqueKey: r.unique_key as string, kind: r.kind as string, recipientId: r.recipient_id as string, taskId: (r.task_id as string | null) ?? null, status: r.status as Notification['status'], receipt: (r.receipt as string | null) ?? null, payload: (typeof r.payload === 'string' ? JSON.parse(r.payload) : (r.payload ?? {})) as Record<string, unknown>, createdAt: ts(r.created_at), updatedAt: ts(r.updated_at) } : null; }
  async update(id: string, patch: Partial<Notification>) { const { rows } = await this.pool.query<Row>('UPDATE notifications SET status=COALESCE($2,status), receipt=COALESCE($3,receipt), updated_at=now() WHERE id=$1 RETURNING *', [id, patch.status ?? null, patch.receipt ?? null]); return rows[0] ? (await this.get(rows[0].unique_key as string))! : (() => { throw conflict('Notification not found'); })(); }
}
export interface RecipientChecker { canReceive(accountId: string, task: Task): Promise<boolean>; emailFor(accountId: string): Promise<string | null>; }
export interface NotificationDeps { store: ApprovalStore; notifications: NotificationStore; sender: EmailSender; checker: RecipientChecker; }
function base(kind: string, key: string, recipientId: string, taskId: string | null, payload: Record<string, unknown>): Notification { const now = new Date().toISOString(); return { id: randomUUID(), uniqueKey: key, kind, recipientId, taskId, status: 'pending', receipt: null, payload, createdAt: now, updatedAt: now }; }
async function sendAndClaim(deps: NotificationDeps, n: Notification, to: string, subject: string, body: string, html?: string): Promise<Notification> {
  const result = await deps.sender.send({ to, subject, body, ...(html ? { html } : {}), idempotencyKey: n.uniqueKey }); // throws -> no claim
  if (result.status === 'ambiguous') { await deps.notifications.claim(n.uniqueKey, { ...n, status: 'unknown' }); return (await deps.notifications.get(n.uniqueKey))!; }
  await deps.notifications.claim(n.uniqueKey, { ...n, status: 'sent', receipt: result.receipt ?? null });
  return (await deps.notifications.get(n.uniqueKey))!;
}
export async function sendUrgent(deps: NotificationDeps, task: Task): Promise<Notification | null> {
  if (!task.assigneeId || task.status !== 'open') return null;
  const key = `urgent:${task.id}`;
  const existing = await deps.notifications.get(key); if (existing) return existing;
  const fresh = await deps.store.getTask(task.id); if (!fresh || !(await deps.checker.canReceive(task.assigneeId, fresh))) { await deps.notifications.claim(key, { ...base("urgent", key, task.assigneeId, task.id, { taskId: task.id, step: task.step }), status: "reconciled" }).catch(() => undefined); return deps.notifications.get(key); }
  const to = await deps.checker.emailFor(task.assigneeId); if (!to) return null;
  const rendered = renderUrgentTaskEmail({
    taskId: task.id,
    step: task.step,
    workstream: (fresh as { workstream?: string | null }).workstream ?? null,
    dueDate: task.dueAt ?? null,
  });
  return sendAndClaim(deps, base('urgent', key, task.assigneeId, task.id, { taskId: task.id, step: task.step }), to, rendered.subject, rendered.text, rendered.html);
}
export async function sendDailyDigest(deps: NotificationDeps, accountId: string, date: string): Promise<Notification | null> {
  const key = `digest:${accountId}:${date}`;
  const existing = await deps.notifications.get(key); if (existing) return existing;
  const tasks = await deps.store.openTasksFor(accountId);
  const accessible: Task[] = [];
  for (const t of tasks) { const fresh = await deps.store.getTask(t.id); if (fresh && await deps.checker.canReceive(accountId, fresh)) accessible.push(fresh); } // recheck EVERY task
  if (accessible.length === 0) return null;
  const to = await deps.checker.emailFor(accountId); if (!to) return null;
  const nowMs = Date.now();
  const rendered = renderDailyDigestEmail({
    dateLabel: date,
    maxItems: 10,
    tasks: accessible.map((t) => ({
      id: t.id,
      step: t.step,
      workstream: (t as { workstream?: string | null }).workstream ?? null,
      dueDate: t.dueAt ? t.dueAt.slice(0, 10) : null,
      dueAtIso: t.dueAt ?? null,
      overdue: Boolean(t.dueAt && Date.parse(t.dueAt) < nowMs),
    })),
  });
  return sendAndClaim(deps, base('digest', key, accountId, null, { accountId, date, taskIds: accessible.map((t) => t.id) }), to, rendered.subject, rendered.text, rendered.html);
}
export async function escalateOverdue(deps: NotificationDeps, task: Task, ownerId: string): Promise<Notification | null> {
  const key = `escalation:${task.id}`;
  const existing = await deps.notifications.get(key); if (existing) return existing;
  if (!task.dueAt || new Date(task.dueAt).getTime() > Date.now() || task.escalated) return null;
  const fresh = await deps.store.getTask(task.id); if (!fresh || !(await deps.checker.canReceive(ownerId, fresh))) return null;
  const to = await deps.checker.emailFor(ownerId); if (!to) return null;
  const rendered = renderOverdueEscalationEmail({
    taskId: task.id,
    step: task.step,
    workstream: (fresh as { workstream?: string | null }).workstream ?? null,
    assigneeName: task.assigneeId ?? null,
    dueDate: task.dueAt ? task.dueAt.slice(0, 10) : null,
  });
  const sent = await sendAndClaim(deps, base('escalation', key, ownerId, task.id, { taskId: task.id }), to, rendered.subject, rendered.text, rendered.html);
  if (sent.status === 'sent') await deps.store.updateTask(task.id, { escalated: true }); // only after delivery
  return sent;
}
export async function reconcileUnknown(deps: NotificationDeps, uniqueKey: string): Promise<Notification | null> {
  const n = await deps.notifications.get(uniqueKey); if (!n || n.status !== 'unknown') return n;
  if (!deps.sender.lookup) return n;
  const r = await deps.sender.lookup(uniqueKey);
  if (r.status === 'sent') return deps.notifications.update(n.id, { status: 'sent', receipt: r.receipt ?? n.receipt });
  if (r.status === 'failed') return deps.notifications.update(n.id, { status: 'failed' });
  return n;
}
