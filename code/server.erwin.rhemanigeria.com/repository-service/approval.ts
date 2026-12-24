import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { AppError, conflict, forbidden, notFound, unavailable, validationError } from '../common/errors.js';
import type { AccessPolicy, ServerBinding } from './authorisation.js';
import { publishSafe, makeEvent, type EventBus } from '../common/events.js';
import type { PgBindingStore } from './pg-stores.js';
import { takeApproverLock, takeSessionLock, takeDraftLock } from '../common/lock-order.js';
function emitTask(events: EventBus | undefined, type: 'task.created' | 'task.updated', t: { id: string; assigneeId: string | null }): void { if (t.assigneeId) publishSafe(events, makeEvent(type, { accountId: t.assigneeId, taskId: t.id })); }

export type DraftState = 'pending_review' | 'pending_approval' | 'approved_for_publication' | 'authoritative' | 'rejected' | 'returned_to_review';
export interface DecisionDraft { id: string; requesterId: string; editorId: string; conversationId: string; requestId: string; workstream: string; classification: string; documentType: string; targetPath: string; branch: string; revision: number; revisionHash: string; policyVersion: string; chain: string; state: DraftState; sourceClasses: string[]; mixedSourceFlag: boolean; idempotencyKey: string; prNumber: number | null; createdAt: string; updatedAt: string; }
export interface Approval { id: string; draftId: string; draftRevision: number; revisionHash: string; step: string; actorId: string; decision: string; authorityRecord: string | null; policyVersion: string; comment: string; idempotencyKey: string; createdAt: string; }
export interface Task { id: string; kind: string; assigneeId: string | null; draftId: string | null; draftRevision: number | null; step: string; status: 'open' | 'pending' | 'completed' | 'rejected' | 'closed'; dueAt: string | null; escalated: boolean; createdAt: string; updatedAt: string; }
export interface TaskComment { id: string; taskId: string; authorId: string; body: string; createdAt: string; }
export interface ApprovalStore {
  createDraft(d: DecisionDraft): Promise<DecisionDraft>;
  getDraft(id: string): Promise<DecisionDraft | null>;
  findDraftByIdempotency(conversationId: string, key: string): Promise<DecisionDraft | null>;
  updateDraft(id: string, patch: Partial<DecisionDraft>): Promise<DecisionDraft>;
  updateDraftIfRevision?(id: string, patch: Partial<DecisionDraft>, expectedRevision: number): Promise<DecisionDraft>;
  updateTaskIfStatus?(id: string, patch: Partial<Task>, expectedStatuses: Task['status'][]): Promise<Task>;
  takeSessionLock?(accountId: string): Promise<void>;
  takeDraftLock?(draftId: string): Promise<void>;
  takeApproverLock?(): Promise<void>;
  addApproval(a: Approval): Promise<Approval>;
  deleteDraft(id: string): Promise<void>;
  withTransaction<T>(fn: (tx: ApprovalStore) => Promise<T>): Promise<T>;
  approvalsFor(draftId: string, revision: number): Promise<Approval[]>;
  findApprovalByIdempotency(draftId: string, key: string): Promise<Approval | null>;
  createTask(t: Task): Promise<Task>;
  getTask(id: string): Promise<Task | null>;
  updateTask(id: string, patch: Partial<Task>): Promise<Task>;
  tasksForDraft(draftId: string): Promise<Task[]>;
  openTasksFor(accountId: string): Promise<Task[]>;
  allOpenTasks(): Promise<Task[]>;
  addComment(c: TaskComment): Promise<TaskComment>;
  commentsFor(taskId: string): Promise<TaskComment[]>;
}
export class InMemoryApprovalStore implements ApprovalStore {
  drafts = new Map<string, DecisionDraft>(); approvals: Approval[] = []; tasks = new Map<string, Task>(); comments: TaskComment[] = [];
  async createDraft(d: DecisionDraft) { if ([...this.drafts.values()].some((x) => x.conversationId === d.conversationId && x.idempotencyKey === d.idempotencyKey)) throw conflict('Duplicate idempotency key'); this.drafts.set(d.id, { ...d }); return d; }
  async getDraft(id: string) { return this.drafts.get(id) ?? null; }
  async findDraftByIdempotency(c: string, k: string) { return [...this.drafts.values()].find((x) => x.conversationId === c && x.idempotencyKey === k) ?? null; }
  async updateDraft(id: string, patch: Partial<DecisionDraft>) { const d = this.drafts.get(id); if (!d) throw notFound('Draft not found'); Object.assign(d, patch, { updatedAt: new Date().toISOString() }); return d; }
  async updateDraftIfRevision(id: string, patch: Partial<DecisionDraft>, expectedRevision: number) { const d = this.drafts.get(id); if (!d) throw notFound('Draft not found'); if (d.revision !== expectedRevision) throw new AppError('stale_revision', 'Draft revision is stale'); Object.assign(d, patch, { updatedAt: new Date().toISOString() }); return d; }
  async updateTaskIfStatus(id: string, patch: Partial<Task>, expected: Task['status'][]) { const t = this.tasks.get(id); if (!t) throw notFound('Task not found'); if (!expected.includes(t.status)) throw conflict('Task already resolved'); Object.assign(t, patch, { updatedAt: new Date().toISOString() }); return t; }
  async takeSessionLock() {}
  async takeDraftLock() {}
  async takeApproverLock() {}
  async addApproval(a: Approval) { if (this.approvals.some((x) => x.draftId === a.draftId && x.draftRevision === a.draftRevision && x.step === a.step)) throw conflict('One decision per step and revision'); this.approvals.push({ ...a }); return a; }
  async deleteDraft(id: string) { this.drafts.delete(id); }
  async withTransaction<T>(fn: (tx: ApprovalStore) => Promise<T>): Promise<T> { const snap = { drafts: new Map([...this.drafts].map(([k, v]) => [k, { ...v }])), approvals: this.approvals.map((a) => ({ ...a })), tasks: new Map([...this.tasks].map(([k, v]) => [k, { ...v }])), comments: this.comments.map((c) => ({ ...c })) }; try { return await fn(this); } catch (e) { this.drafts = snap.drafts; this.approvals = snap.approvals; this.tasks = snap.tasks; this.comments = snap.comments; throw e; } }
  async approvalsFor(draftId: string, revision: number) { return this.approvals.filter((a) => a.draftId === draftId && a.draftRevision === revision); }
  async findApprovalByIdempotency(draftId: string, key: string) { return this.approvals.find((a) => a.draftId === draftId && a.idempotencyKey === key) ?? null; }
  async createTask(t: Task) { if ([...this.tasks.values()].some((x) => x.draftId && x.draftId === t.draftId && x.draftRevision === t.draftRevision && x.step === t.step)) throw conflict('One current task per step and revision'); this.tasks.set(t.id, { ...t }); return t; }
  async getTask(id: string) { return this.tasks.get(id) ?? null; }
  async updateTask(id: string, patch: Partial<Task>) { const t = this.tasks.get(id); if (!t) throw notFound('Task not found'); Object.assign(t, patch, { updatedAt: new Date().toISOString() }); return t; }
  async tasksForDraft(draftId: string) { return [...this.tasks.values()].filter((t) => t.draftId === draftId); }
  async openTasksFor(accountId: string) { return [...this.tasks.values()].filter((t) => t.assigneeId === accountId && (t.status === 'open' || t.status === 'pending')); }
  async allOpenTasks() { return [...this.tasks.values()].filter((t) => t.status === 'open' || t.status === 'pending'); }
  async addComment(c: TaskComment) { this.comments.push({ ...c }); return c; }
  async commentsFor(taskId: string) { return this.comments.filter((c) => c.taskId === taskId); }
}
type Row = Record<string, unknown>;
const ts = (v: unknown): string => v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '';
const toDraft = (r: Row): DecisionDraft => ({ id: r.id as string, requesterId: r.requester_id as string, editorId: r.editor_id as string, conversationId: r.conversation_id as string, requestId: r.request_id as string, workstream: r.workstream as string, classification: r.classification as string, documentType: r.document_type as string, targetPath: r.target_path as string, branch: r.branch as string, revision: Number(r.revision), revisionHash: r.revision_hash as string, policyVersion: r.policy_version as string, chain: r.chain as string, state: r.state as DraftState, sourceClasses: Array.isArray(r.source_classes) ? r.source_classes as string[] : (typeof r.source_classes === 'string' ? JSON.parse(r.source_classes) : []), mixedSourceFlag: Boolean(r.mixed_source_flag), idempotencyKey: r.idempotency_key as string, prNumber: (r.pr_number as number | null) ?? null, createdAt: ts(r.created_at), updatedAt: ts(r.updated_at) });
const toApproval = (r: Row): Approval => ({ id: r.id as string, draftId: r.draft_id as string, draftRevision: Number(r.draft_revision), revisionHash: r.revision_hash as string, step: r.step as string, actorId: r.actor_id as string, decision: r.decision as string, authorityRecord: (r.authority_record as string | null) ?? null, policyVersion: r.policy_version as string, comment: r.comment as string, idempotencyKey: r.idempotency_key as string, createdAt: ts(r.created_at) });
const toTask = (r: Row): Task => ({ id: r.id as string, kind: r.kind as string, assigneeId: (r.assignee_id as string | null) ?? null, draftId: (r.draft_id as string | null) ?? null, draftRevision: r.draft_revision == null ? null : Number(r.draft_revision), step: r.step as string, status: r.status as Task['status'], dueAt: (r.due_at as string | null) ?? null, escalated: Boolean(r.escalated), createdAt: ts(r.created_at), updatedAt: ts(r.updated_at) });
export class PgApprovalStore implements ApprovalStore {
  constructor(private readonly pool: pg.Pool | pg.PoolClient) {}
  async deleteDraft(id: string) { await this.pool.query('DELETE FROM decision_drafts WHERE id=$1', [id]); }
  bindingStore?: PgBindingStore | undefined;
  async withTransaction<T>(fn: (tx: ApprovalStore) => Promise<T>): Promise<T> { const client = await (this.pool as pg.Pool).connect(); try { await client.query('BEGIN'); const tx = new PgApprovalStore(client as never); tx.bindingStore = this.bindingStore; const r = await fn(tx); await client.query('COMMIT'); return r; } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); } }
  async takeApproverLock(): Promise<void> { await takeApproverLock(this.pool as never); }
  async takeSessionLock(accountId: string): Promise<void> { await takeSessionLock(this.pool as never, accountId); }
  async takeDraftLock(draftId: string): Promise<void> { await takeDraftLock(this.pool as never, draftId); }
  async listDecisionApproversTx(workstream: string): Promise<ServerBinding[]> { if (!this.bindingStore) throw unavailable('Decision approver binding lookup is missing; failing closed'); return this.bindingStore.listDecisionApproversTx(this.pool as pg.PoolClient, workstream); }
  async loadBindingTx(accountId: string): Promise<ServerBinding> { if (!this.bindingStore) throw unavailable('Server binding lookup is missing; failing closed'); return this.bindingStore.loadBindingOn(this.pool as pg.PoolClient, accountId); }
  async createDraft(d: DecisionDraft) { try { await this.pool.query(`INSERT INTO decision_drafts (id,requester_id,editor_id,conversation_id,request_id,workstream,classification,document_type,target_path,branch,revision,revision_hash,policy_version,chain,state,source_classes,mixed_source_flag,idempotency_key,pr_number) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`, [d.id, d.requesterId, d.editorId, d.conversationId, d.requestId, d.workstream, d.classification, d.documentType, d.targetPath, d.branch, d.revision, d.revisionHash, d.policyVersion, d.chain, d.state, JSON.stringify(d.sourceClasses), d.mixedSourceFlag, d.idempotencyKey, d.prNumber]); } catch (e: unknown) { if ((e as { code?: string }).code === '23505') throw conflict('Duplicate idempotency key'); throw e; } return d; }
  async getDraft(id: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM decision_drafts WHERE id=$1', [id]); return rows[0] ? toDraft(rows[0]) : null; }
  async findDraftByIdempotency(c: string, k: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM decision_drafts WHERE conversation_id=$1 AND idempotency_key=$2', [c, k]); return rows[0] ? toDraft(rows[0]) : null; }
  async updateDraft(id: string, patch: Partial<DecisionDraft>) { const cur = await this.getDraft(id); if (!cur) throw notFound('Draft not found'); const next = { ...cur, ...patch, updatedAt: new Date().toISOString() }; await this.pool.query('UPDATE decision_drafts SET requester_id=$2,editor_id=$3,conversation_id=$4,request_id=$5,workstream=$6,classification=$7,document_type=$8,target_path=$9,branch=$10,revision=$11,revision_hash=$12,policy_version=$13,chain=$14,state=$15,source_classes=$16,mixed_source_flag=$17,idempotency_key=$18,pr_number=$19,updated_at=now() WHERE id=$1', [next.id, next.requesterId, next.editorId, next.conversationId, next.requestId, next.workstream, next.classification, next.documentType, next.targetPath, next.branch, next.revision, next.revisionHash, next.policyVersion, next.chain, next.state, JSON.stringify(next.sourceClasses), next.mixedSourceFlag, next.idempotencyKey, next.prNumber]); return next; }
  async updateDraftIfRevision(id: string, patch: Partial<DecisionDraft>, expectedRevision: number) { const cur = await this.getDraft(id); if (!cur) throw notFound('Draft not found'); if (cur.revision !== expectedRevision) throw new AppError('stale_revision', 'Draft revision is stale'); const next = { ...cur, ...patch, updatedAt: new Date().toISOString() }; const { rowCount } = await this.pool.query('UPDATE decision_drafts SET requester_id=$2,editor_id=$3,conversation_id=$4,request_id=$5,workstream=$6,classification=$7,document_type=$8,target_path=$9,branch=$10,revision=$11,revision_hash=$12,policy_version=$13,chain=$14,state=$15,source_classes=$16,mixed_source_flag=$17,idempotency_key=$18,pr_number=$19,updated_at=now() WHERE id=$1 AND revision=$20', [next.id, next.requesterId, next.editorId, next.conversationId, next.requestId, next.workstream, next.classification, next.documentType, next.targetPath, next.branch, next.revision, next.revisionHash, next.policyVersion, next.chain, next.state, JSON.stringify(next.sourceClasses), next.mixedSourceFlag, next.idempotencyKey, next.prNumber, expectedRevision]); if (rowCount !== 1) throw new AppError('stale_revision', 'Draft revision is stale'); return next; }
  async updateTaskIfStatus(id: string, patch: Partial<Task>, expected: Task['status'][]) { const cur = await this.getTask(id); if (!cur) throw notFound('Task not found'); if (!expected.includes(cur.status)) throw conflict('Task already resolved'); const next = { ...cur, ...patch, updatedAt: new Date().toISOString() }; const { rowCount } = await this.pool.query('UPDATE tasks SET kind=$2,assignee_id=$3,draft_id=$4,draft_revision=$5,step=$6,status=$7,due_at=$8,escalated=$9,updated_at=now() WHERE id=$1 AND status = ANY($10)', [next.id, next.kind, next.assigneeId, next.draftId, next.draftRevision, next.step, next.status, next.dueAt, next.escalated, expected]); if (rowCount !== 1) throw conflict('Task already resolved'); return next; }
  async addApproval(a: Approval) { try { await this.pool.query('INSERT INTO approvals (id,draft_id,draft_revision,revision_hash,step,actor_id,decision,authority_record,policy_version,comment,idempotency_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [a.id, a.draftId, a.draftRevision, a.revisionHash, a.step, a.actorId, a.decision, a.authorityRecord, a.policyVersion, a.comment, a.idempotencyKey]); } catch (e: unknown) { if ((e as { code?: string }).code === '23505') throw conflict('One decision per step and revision'); throw e; } return a; }
  async approvalsFor(draftId: string, revision: number) { const { rows } = await this.pool.query<Row>('SELECT * FROM approvals WHERE draft_id=$1 AND draft_revision=$2', [draftId, revision]); return rows.map(toApproval); }
  async findApprovalByIdempotency(draftId: string, key: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM approvals WHERE draft_id=$1 AND idempotency_key=$2', [draftId, key]); return rows[0] ? toApproval(rows[0]) : null; }
  async createTask(t: Task) { try { await this.pool.query('INSERT INTO tasks (id,kind,assignee_id,draft_id,draft_revision,step,status,due_at,escalated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [t.id, t.kind, t.assigneeId, t.draftId, t.draftRevision, t.step, t.status, t.dueAt, t.escalated]); } catch (e: unknown) { if ((e as { code?: string }).code === '23505') throw conflict('One current task per step and revision'); throw e; } return t; }
  async getTask(id: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM tasks WHERE id=$1', [id]); return rows[0] ? toTask(rows[0]) : null; }
  async updateTask(id: string, patch: Partial<Task>) { const cur = await this.getTask(id); if (!cur) throw notFound('Task not found'); const next = { ...cur, ...patch, updatedAt: new Date().toISOString() }; await this.pool.query('UPDATE tasks SET kind=$2,assignee_id=$3,draft_id=$4,draft_revision=$5,step=$6,status=$7,due_at=$8,escalated=$9,updated_at=now() WHERE id=$1', [next.id, next.kind, next.assigneeId, next.draftId, next.draftRevision, next.step, next.status, next.dueAt, next.escalated]); return next; }
  async tasksForDraft(draftId: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM tasks WHERE draft_id=$1', [draftId]); return rows.map(toTask); }
  async openTasksFor(accountId: string) { const { rows } = await this.pool.query<Row>("SELECT * FROM tasks WHERE assignee_id=$1 AND status IN ('open','pending')", [accountId]); return rows.map(toTask); }
  async allOpenTasks() { const { rows } = await this.pool.query<Row>("SELECT * FROM tasks WHERE status IN ('open','pending')"); return rows.map(toTask); }
  async addComment(c: TaskComment) { await this.pool.query('INSERT INTO task_comments (id,task_id,author_id,body) VALUES ($1,$2,$3,$4)', [c.id, c.taskId, c.authorId, c.body]); return c; }
  async commentsFor(taskId: string) { const { rows } = await this.pool.query<Row>('SELECT * FROM task_comments WHERE task_id=$1 ORDER BY created_at', [taskId]); return rows.map((r) => ({ id: r.id as string, taskId: r.task_id as string, authorId: r.author_id as string, body: r.body as string, createdAt: ts(r.created_at) })); }
}
export interface ChainStep { step: string; role: string; decision: string }
export function chainFor(policy: AccessPolicy, chainName: string): ChainStep[] {
  const chains = (policy as AccessPolicy & { approval_chains?: Record<string, ChainStep[]> }).approval_chains;
  const c = chains?.[chainName]; if (!c?.length) throw new AppError('unavailable', `Approval chain not configured: ${chainName}`); return c;
}
export function hasRole(binding: ServerBinding, role: string, workstream?: string): boolean {
  return binding.roles.some((g) => g.role === role && (!workstream || g.workstream === workstream));
}
export async function createStepTask(store: ApprovalStore, draft: DecisionDraft, step: ChainStep, assigneeId: string | null, kind = 'approval', events?: EventBus): Promise<Task> {
  const now = new Date().toISOString();
  const t = await store.createTask({ id: randomUUID(), kind, assigneeId, draftId: draft.id, draftRevision: draft.revision, step: step.step, status: assigneeId ? 'open' : 'pending', dueAt: null, escalated: false, createdAt: now, updatedAt: now });
  emitTask(events, 'task.created', t); return t;
}
export interface BindingLookup { listDecisionApprovers(workstream: string): Promise<ServerBinding[]>; listDecisionApproversTx?(client: unknown, workstream: string): Promise<ServerBinding[]>; }
export interface DecideInput { taskId: string; actorId: string; decision: string; expectedRevision: number; comment: string; idempotencyKey: string; workstream?: string; documentType?: string; }
export interface DecideResult { task: Task; draft: DecisionDraft; approval: Approval; nextTask: Task | null }
export function isDecisionApproverEligible(b: ServerBinding): boolean {
  return b.active && b.emailVerified === true && !!b.issuer && !!b.subject && !!b.approvalRecord && !b.suspendedAt;
}
export function appointedDecisionApprover(approvers: ServerBinding[], workstream: string, documentType: string): string | null {
  const eligible = approvers.filter((b) => isDecisionApproverEligible(b) && b.roles.some((g) => g.role === 'decision_approver' && g.workstream === workstream && g.documentType === documentType));
  const distinct = [...new Set(eligible.map((b) => b.accountId))];
  return distinct.length === 1 ? distinct[0]! : null;
}
export async function decideOnTask(deps: { store: ApprovalStore; policy: AccessPolicy; loadBinding: (id: string) => Promise<ServerBinding>; resolveApprover: (role: string, workstream: string) => Promise<string | null>; bindingLookup?: BindingLookup; onApprovedForPublication?: (draft: DecisionDraft) => Promise<void>; events?: EventBus | undefined }, input: DecideInput): Promise<DecideResult> {
  if (!input.idempotencyKey || !input.decision) throw validationError('Idempotency key and decision are required');
  const task = await deps.store.getTask(input.taskId); if (!task || !task.draftId) throw notFound('Task not found');
  const draft = await deps.store.getDraft(task.draftId); if (!draft) throw notFound('Draft not found');
  // Replay check only AFTER assignee/status/revision checks.
  if (task.status === 'completed' || task.status === 'rejected' || task.status === 'closed') throw conflict('Task already resolved');
  if (!task.assigneeId || task.assigneeId !== input.actorId) throw forbidden('Only the assigned assignee may decide');
  if (input.expectedRevision !== draft.revision || task.draftRevision !== draft.revision) throw new AppError('stale_revision', 'Draft revision is stale');
  if (input.actorId === draft.requesterId || input.actorId === draft.editorId) throw forbidden('Requester and editor cannot approve');
  const replay = await deps.store.findApprovalByIdempotency(draft.id, input.idempotencyKey);
  if (replay) return { task, draft, approval: replay, nextTask: null };
  const chain = chainFor(deps.policy, draft.chain); const step = chain.find((s) => s.step === task.step); if (!step) throw conflict('Task step is not in the approval chain');
  if (input.decision !== step.decision && input.decision !== 'reject') throw validationError(`Decision must be ${step.decision} or reject`);
  const prior = await deps.store.approvalsFor(draft.id, draft.revision);
  if (prior.some((a) => a.actorId === input.actorId)) throw forbidden('Reviewers must be distinct');
  const binding = await deps.loadBinding(input.actorId);
  if (!binding.active || binding.roleVersion !== binding.currentRoleVersion) throw forbidden('Stale or inactive binding');
  if (!hasRole(binding, step.role, draft.workstream)) throw forbidden(`Actor lacks role ${step.role} for ${draft.workstream}`);
  let authorityRecord: string | null = null;
  if (step.role === 'decision_approver') {
    const authRec = (deps.policy.decision_authorities?.['first_release_decision_authority'] as { authority_record?: string } | undefined)?.authority_record;
    if (!authRec) throw unavailable('Decision authority record is missing; failing closed');
    if (!deps.bindingLookup) throw unavailable('Decision approver binding lookup is missing; failing closed');
    const approvers = await deps.bindingLookup.listDecisionApprovers(draft.workstream);
    const appointed = appointedDecisionApprover(approvers, draft.workstream, draft.documentType);
    if (!appointed || appointed !== input.actorId) throw forbidden('Final approval requires the sole active decision approver (appointed Decision 0004 account)');
    if (!binding.roles.some((g) => g.role === 'decision_approver' && g.workstream === draft.workstream && g.documentType === draft.documentType)) throw forbidden('Decision approver grant document type does not match draft');
    authorityRecord = authRec;
  }
  const approval: Approval = { id: randomUUID(), draftId: draft.id, draftRevision: draft.revision, revisionHash: draft.revisionHash, step: step.step, actorId: input.actorId, decision: input.decision, authorityRecord, policyVersion: deps.policy.version, comment: input.comment ?? '', idempotencyKey: input.idempotencyKey, createdAt: new Date().toISOString() };
  const mutate = async (tx: ApprovalStore): Promise<DecideResult> => {
    // Lock order (common/lock-order.ts): approver (904004) -> session -> draft.
    await (tx as { takeApproverLock?: () => Promise<void> }).takeApproverLock?.();
    await (tx as { takeSessionLock?: (id: string) => Promise<void> }).takeSessionLock?.(input.actorId);
    await (tx as { takeDraftLock?: (id: string) => Promise<void> }).takeDraftLock?.(draft.id);
    const loadBindingTx = async (id: string) => { const m = (tx as { loadBindingTx?: (id: string) => Promise<ServerBinding> }).loadBindingTx; return m ? m.call(tx, id) : deps.loadBinding(id); };
    const approversTx = async (ws: string) => { const m = (tx as { listDecisionApproversTx?: (ws: string) => Promise<ServerBinding[]> }).listDecisionApproversTx; return m ? m.call(tx, ws) : deps.bindingLookup!.listDecisionApprovers(ws); };
    // Decision 0004: re-validate inside the transaction against fresh state.
    const curTask = await tx.getTask(input.taskId);
    const curDraft = curTask?.draftId ? await tx.getDraft(curTask.draftId) : null;
    if (!curTask || !curDraft || curTask.draftId !== draft.id) throw notFound('Task not found');
    if (curTask.status === 'completed' || curTask.status === 'rejected' || curTask.status === 'closed') throw conflict('Task already resolved');
    if (!curTask.assigneeId || curTask.assigneeId !== input.actorId) throw forbidden('Only the assigned assignee may decide');
    if (input.expectedRevision !== curDraft.revision || curTask.draftRevision !== curDraft.revision) throw new AppError('stale_revision', 'Draft revision is stale');
    if (input.actorId === curDraft.requesterId || input.actorId === curDraft.editorId) throw forbidden('Requester and editor cannot approve');
    if (input.workstream !== undefined && input.workstream !== curDraft.workstream) throw validationError('Workstream does not match draft');
    if (input.documentType !== undefined && input.documentType !== curDraft.documentType) throw validationError('Document type does not match draft');
    const curChain = chainFor(deps.policy, curDraft.chain);
    const priorTx = await tx.approvalsFor(curDraft.id, curDraft.revision);
    const expectedStep = curChain[priorTx.length];
    if (!expectedStep || expectedStep.step !== curTask.step) throw conflict('Task step is not the next step in the approval chain');
    if (input.decision !== expectedStep.decision && input.decision !== 'reject') throw validationError(`Decision must be ${expectedStep.decision} or reject`);
    if (priorTx.some((a) => a.actorId === input.actorId)) throw forbidden('Reviewers must be distinct');
    const curBinding = await loadBindingTx(input.actorId);
    if (!curBinding.active || curBinding.roleVersion !== curBinding.currentRoleVersion) throw forbidden('Stale or inactive binding');
    if (!hasRole(curBinding, expectedStep.role, curDraft.workstream)) throw forbidden(`Actor lacks role ${expectedStep.role} for ${curDraft.workstream}`);
    let txAuthority: string | null = null;
    if (expectedStep.role === 'decision_approver') {
      const authRec = (deps.policy.decision_authorities?.['first_release_decision_authority'] as { authority_record?: string } | undefined)?.authority_record;
      if (!authRec) throw unavailable('Decision authority record is missing; failing closed');
      if (!deps.bindingLookup && !(tx as { listDecisionApproversTx?: unknown }).listDecisionApproversTx) throw unavailable('Decision approver binding lookup is missing; failing closed');
      const approvers = await approversTx(curDraft.workstream);
      const appointed = appointedDecisionApprover(approvers, curDraft.workstream, curDraft.documentType);
      if (!appointed || appointed !== input.actorId) throw forbidden('Final approval requires the sole active decision approver (appointed Decision 0004 account)');
      const actorGrants = curBinding.roles.filter((g) => g.role === 'decision_approver' && g.workstream === curDraft.workstream);
      if (!actorGrants.some((g) => g.documentType === curDraft.documentType)) throw forbidden('Decision approver grant document type does not match draft');
      txAuthority = authRec;
    }
    approval.draftRevision = curDraft.revision; approval.revisionHash = curDraft.revisionHash; approval.step = expectedStep.step; approval.authorityRecord = txAuthority;
    await tx.addApproval(approval);
    if (input.decision === 'reject') {
      const done = await (tx.updateTaskIfStatus ? tx.updateTaskIfStatus(curTask.id, { status: 'rejected' }, ['open', 'pending']) : tx.updateTask(curTask.id, { status: 'rejected' }));
      const d = await (tx.updateDraftIfRevision ? tx.updateDraftIfRevision(curDraft.id, { state: 'rejected' }, curDraft.revision) : tx.updateDraft(curDraft.id, { state: 'rejected' }));
      return { task: done, draft: d, approval, nextTask: null };
    }
    const done = await (tx.updateTaskIfStatus ? tx.updateTaskIfStatus(curTask.id, { status: 'completed' }, ['open', 'pending']) : tx.updateTask(curTask.id, { status: 'completed' }));
    const idx = curChain.indexOf(expectedStep);
    if (idx === curChain.length - 1) {
      const d = await (tx.updateDraftIfRevision ? tx.updateDraftIfRevision(curDraft.id, { state: 'approved_for_publication' }, curDraft.revision) : tx.updateDraft(curDraft.id, { state: 'approved_for_publication' }));
      return { task: done, draft: d, approval, nextTask: null };
    }
    const nextStep = curChain[idx + 1]!;
    const assignee = await deps.resolveApprover(nextStep.role, curDraft.workstream);
    const nextTask = await createStepTask(tx, curDraft, nextStep, assignee);
    const d = await (tx.updateDraftIfRevision ? tx.updateDraftIfRevision(curDraft.id, { state: nextStep.step === 'decision_approval' ? 'pending_approval' : 'pending_review' }, curDraft.revision) : tx.updateDraft(curDraft.id, { state: nextStep.step === 'decision_approval' ? 'pending_approval' : 'pending_review' }));
    return { task: done, draft: d, approval, nextTask };
  };
  const result = deps.store.withTransaction ? await deps.store.withTransaction(mutate) : await mutate(deps.store);
  // onApprovedForPublication (enqueues publication job) runs only after COMMIT and only when the decision succeeded above.
  if (result.draft.state === 'approved_for_publication' && deps.onApprovedForPublication) await deps.onApprovedForPublication(result.draft);
  emitTask(deps.events, 'task.updated', result.task); if (result.nextTask) emitTask(deps.events, 'task.created', result.nextTask);
  return result;
}
export async function reviseDraft(deps: { store: ApprovalStore; resolveApprover: (role: string, workstream: string) => Promise<string | null>; events?: EventBus | undefined; verifyRevisionHash?: ((hash: string) => Promise<boolean>) | undefined; verifyDraftRevision?: ((draft: DecisionDraft, hash: string) => Promise<boolean>) | undefined }, draftId: string, editorId: string, revisionHash: string): Promise<{ draft: DecisionDraft; nextTask: Task | null }> {
  if (deps.verifyRevisionHash && !(await deps.verifyRevisionHash(revisionHash))) throw validationError('revisionHash is not verifiable in Git');
  const doRevise = async (store: ApprovalStore): Promise<{ draft: DecisionDraft; nextTask: Task | null }> => {
    // Lock order: session (editor) -> draft. No approver/global lock relevant.
    await store.takeSessionLock?.(editorId);
    await store.takeDraftLock?.(draftId);
    const draft = await store.getDraft(draftId); if (!draft) throw notFound('Draft not found');
    if (draft.state === 'authoritative' || draft.state === 'rejected') throw conflict('Draft cannot be revised in state ' + draft.state);
    if (editorId !== draft.requesterId && editorId !== draft.editorId) throw forbidden('Only requester or editor may revise');
    if (deps.verifyDraftRevision && !(await deps.verifyDraftRevision(draft, revisionHash))) throw validationError('Revision hash does not match the draft branch tip for the target path');
    const next = await (store.updateDraftIfRevision ? store.updateDraftIfRevision(draftId, { revision: draft.revision + 1, revisionHash, state: 'pending_review', editorId }, draft.revision) : store.updateDraft(draftId, { revision: draft.revision + 1, revisionHash, state: 'pending_review', editorId }));
    const open = (await store.tasksForDraft(draftId)).filter((t) => t.status === 'open' || t.status === 'pending');
    const closedTasks: Task[] = [];
    for (const t of open) { const closed = await (store.updateTaskIfStatus ? store.updateTaskIfStatus(t.id, { status: 'closed' }, ['open', 'pending']) : store.updateTask(t.id, { status: 'closed' })); closedTasks.push(closed); }
    const first = { step: 'workstream_review', role: 'workstream_lead', decision: 'recommend' };
    const assignee = await deps.resolveApprover(first.role, next.workstream);
    const nextTask = await createStepTask(store, next, first, assignee, 'approval');
    (doRevise as { pendingEvents?: Task[] }).pendingEvents = closedTasks;
    return { draft: next, nextTask };
  };
  const result = deps.store.withTransaction ? await deps.store.withTransaction(doRevise) : await doRevise(deps.store);
  for (const t of ((doRevise as { pendingEvents?: Task[] }).pendingEvents ?? [])) emitTask(deps.events, 'task.updated', t);
  if (result.nextTask) emitTask(deps.events, 'task.created', result.nextTask);
  return result;
}
