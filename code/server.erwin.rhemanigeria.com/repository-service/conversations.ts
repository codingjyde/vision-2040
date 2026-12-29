// T027: private conversation ownership, Request IDs, Responses, operations.
// Owner-only access; idempotency by (conversation, key). PG store is a gated
// sketch over migration 005; InMemoryConversationStore serves fixtures/tests.
import { randomUUID } from 'node:crypto';
import { notFound, conflict, validationError } from '../common/errors.js';
import { hashDetail } from '../common/audit.js';
import type { JobStore } from '../worker/jobs.js';
import { enqueueJob } from '../worker/jobs.js';

export interface ConversationGroup { id: string; ownerId: string; name: string; createdAt: string; updatedAt: string }
export interface Conversation { id: string; ownerId: string; title: string; groupId?: string | null; parentConversationId?: string | null; branchedFromRequestId?: string | null; archivedAt?: string | null; createdAt: string }
export function assertConversationNotArchived(conv: Pick<Conversation, 'archivedAt'>): void {
  if (conv.archivedAt) throw conflict('Conversation is archived; unarchive it to make changes');
}
export interface ConversationCompaction {
  id: string;
  conversationId: string;
  ownerId: string;
  throughRequestId: string;
  summaryText: string;
  servingModel: string;
  sourceDocumentIds: string[];
  contentClasses?: string[];
  createdAt: string;
}
export type AttachmentClassification = 'team' | 'workstream';
export interface ConversationAttachment {
  id: string;
  conversationId: string;
  ownerId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  classification: AttachmentClassification;
  textContent: string;
  createdAt: string;
}
export interface ConversationAttachmentMeta {
  id: string;
  conversationId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  classification: AttachmentClassification;
  createdAt: string;
}
export const MAX_ATTACHMENT_BYTES = 256 * 1024;
export const MAX_ATTACHMENTS_PER_CONVERSATION = 10;
const ALLOWED_ATTACHMENT_CLASSES = new Set<string>(['team', 'workstream']);
const ALLOWED_ATTACHMENT_EXT_RE = /\.(txt|md|markdown|csv|tsv|json|xml|ya?ml|ts|tsx|js|jsx|mjs|cjs|py|sql|sh|css|html|log)$/i;
function isSupportedAttachmentType(filename: string, mimeType: string): boolean {
  const m = mimeType.toLowerCase();
  if (m.startsWith('text/') || m === 'application/json' || m === 'application/xml' || m === 'application/javascript') {
    return true;
  }
  return ALLOWED_ATTACHMENT_EXT_RE.test(filename);
}
export function normalizeAttachmentInput(input: { filename?: unknown; mimeType?: unknown; content?: unknown; classification?: unknown }): { filename: string; mimeType: string; textContent: string; byteSize: number; classification: AttachmentClassification } {
  const filename = typeof input.filename === 'string' ? input.filename.trim() : '';
  if (!filename || filename.length > 200) throw validationError('filename must be between 1 and 200 characters');
  if (typeof input.content !== 'string') throw validationError('content must be a UTF-8 string');
  const byteSize = Buffer.byteLength(input.content, 'utf8');
  if (byteSize === 0) throw validationError('Attachment content cannot be empty');
  if (byteSize > MAX_ATTACHMENT_BYTES) throw validationError('Attachment exceeds 256 KiB limit');
  const classification = typeof input.classification === 'string' ? input.classification.trim() : '';
  if (!ALLOWED_ATTACHMENT_CLASSES.has(classification)) throw validationError("classification must be 'team' or 'workstream'");
  const mimeType = typeof input.mimeType === 'string' && input.mimeType.trim() ? input.mimeType.trim().slice(0, 120) : 'text/plain';
  if (!isSupportedAttachmentType(filename, mimeType)) {
    throw validationError('Only UTF-8 text files (txt, md, csv, json, xml, yaml, code) are supported');
  }
  return { filename, mimeType, textContent: input.content, byteSize, classification: classification as AttachmentClassification };
}
export function toAttachmentMeta(a: ConversationAttachment): ConversationAttachmentMeta {
  return { id: a.id, conversationId: a.conversationId, filename: a.filename, mimeType: a.mimeType, byteSize: a.byteSize, classification: a.classification, createdAt: a.createdAt };
}
const MAX_GROUP_NAME_LENGTH = 80;
const MAX_CONVERSATION_TITLE_LENGTH = 120;
const BRANCH_SUFFIX_RE = / \(Branch(?: \d+)?\)$/;
function defaultBranchTitle(parentTitle: string, requested?: string, existingTitles: Iterable<string> = []): string {
  if (typeof requested === 'string' && requested.trim()) {
    return requested.trim().slice(0, MAX_CONVERSATION_TITLE_LENGTH);
  }
  const base = (parentTitle.trim() || 'Conversation').replace(BRANCH_SUFFIX_RE, '').trim() || 'Conversation';
  const taken = new Set<string>();
  for (const t of existingTitles) taken.add(t.trim());
  for (let n = 1; n < 1000; n++) {
    const suffix = n === 1 ? ' (Branch)' : ` (Branch ${n})`;
    const candidate = `${base.slice(0, MAX_CONVERSATION_TITLE_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, MAX_CONVERSATION_TITLE_LENGTH - 10)} (Branch)`;
}
function normalizeTitlePatch(title: unknown): string {
  if (typeof title !== 'string') throw validationError('title must be a string');
  const trimmed = title.trim();
  if (trimmed.length > MAX_CONVERSATION_TITLE_LENGTH) {
    throw validationError(`title must be at most ${MAX_CONVERSATION_TITLE_LENGTH} characters`);
  }
  return trimmed;
}
function normalizeGroupName(name: unknown): string {
  if (typeof name !== 'string') throw validationError('Group name must be a string');
  const trimmed = name.trim();
  if (!trimmed) throw validationError('Group name is required');
  if (trimmed.length > MAX_GROUP_NAME_LENGTH) throw validationError(`Group name must be at most ${MAX_GROUP_NAME_LENGTH} characters`);
  return trimmed;
}
function normalizeGroupIdPatch(groupId: unknown): string | null {
  if (groupId === null) return null;
  if (typeof groupId !== 'string' || !groupId.trim()) throw validationError('groupId must be a non-empty string or null');
  return requireUuid(groupId.trim(), 'groupId');
}
export interface CitedSource { documentId: string; workstream?: string | null; classification?: string | null }
export interface WebSourceRecord { title: string; url: string; snippet?: string }
export interface RequestRecord { id: string; conversationId: string; ownerId?: string; idempotencyKey: string; text: string; createdAt: string; sources?: string[]; webSearch?: boolean }
export interface ResponseRecord { id: string; requestId: string; conversationId: string; text: string; servingModel: string; citations: unknown[]; webSources?: WebSourceRecord[]; contentClasses?: string[]; degraded: boolean; createdAt: string; servingTier?: 'default' | 'trusted' | 'unverified' | 'none' | null; whitelistRevision?: string | null }
export interface OperationRecord { id: string; ownerId: string; conversationId: string; requestId: string; status: 'queued' | 'running' | 'completed' | 'failed'; errorCategory?: string; responseId?: string; operationKey?: string }
export interface WriteFence { attemptToken?: string; jobStore?: JobStore }
export interface SettlementAudit { actorAccountId: string; action: string; subjectType: string; correlationId: string; detail: unknown }
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export function isUuid(v: unknown): v is string { return typeof v === 'string' && UUID_RE.test(v); }
export function requireUuid(v: unknown, field: string): string { if (!isUuid(v)) throw validationError(`${field} must be a valid UUID`); return v; }
export function assertNonTerminalTransition(current: OperationRecord['status'], next: OperationRecord['status'] | undefined): void {
  if (next && (current === 'completed' || current === 'failed') && next !== current) throw conflict(`Operation is already ${current} and cannot move to ${next}`);
}
export interface ConversationStore {
  create(ownerId: string, title: string): Promise<Conversation>;
  getOwned(id: string, ownerId: string): Promise<Conversation>;
  createRequest(conversationId: string, ownerId: string, idempotencyKey: string, text: string, sources?: string[], webSearch?: boolean): Promise<{ request: RequestRecord; replay: boolean }>;
  submitRequest?(args: { conversationId: string; ownerId: string; idempotencyKey: string; text: string; correlationId: string; sources?: string[]; webSearch?: boolean }): Promise<{ request: RequestRecord; replay: boolean; operation: OperationRecord }>;
  regenerateRequest?(args: { conversationId: string; ownerId: string; requestId: string; correlationId: string }): Promise<{ request: RequestRecord; operation: OperationRecord }>;
  completeResponse?(operationId: string, response: ResponseRecord, fence?: WriteFence, audit?: SettlementAudit): Promise<void>;
  getRequestById(requestId: string): Promise<RequestRecord | null>;
  listOwned(ownerId: string): Promise<Conversation[]>;
  recordResponse(r: ResponseRecord, fence?: WriteFence): Promise<void>;
  responseForRequest(requestId: string): Promise<ResponseRecord | null>;
  responseById?(responseId: string): Promise<ResponseRecord | null>;
  createOperation(o: OperationRecord): Promise<void>;
  getOperation(id: string, ownerId: string): Promise<OperationRecord>;
  getOperationById(id: string): Promise<OperationRecord | null>;
  operationForRequest?(requestId: string): Promise<OperationRecord | null>;
  updateOperation(id: string, patch: Partial<OperationRecord>, fence?: WriteFence): Promise<void>;
  cancelOperation?(id: string, ownerId: string): Promise<OperationRecord>;
  listResponses(conversationId: string, ownerId: string): Promise<ResponseRecord[]>;
  listRequests?(conversationId: string, ownerId: string): Promise<(RequestRecord & { status?: OperationRecord['status']; errorCategory?: string | null })[]>;
  deleteConversation(id: string, ownerId: string): Promise<void>;
  listGroups(ownerId: string): Promise<ConversationGroup[]>;
  createGroup(ownerId: string, name: string): Promise<ConversationGroup>;
  renameGroup(id: string, ownerId: string, name: string): Promise<ConversationGroup>;
  deleteGroup(id: string, ownerId: string): Promise<void>;
  updateConversation(id: string, ownerId: string, patch: { groupId?: string | null; title?: string; archived?: boolean }): Promise<Conversation>;
  updateConversationTitleIfMatches?(id: string, ownerId: string, expectedTitle: string, nextTitle: string): Promise<boolean>;
  branchConversation?(args: {
    sourceConversationId: string;
    ownerId: string;
    fromRequestId: string;
    mode: 'inclusive' | 'before';
    title?: string;
    readableResponses: Map<string, { text: string; citations: unknown[]; webSources: WebSourceRecord[]; contentClasses?: string[] }>;
    compactionId?: string | null;
  }): Promise<Conversation>;
  getLatestCompaction?(conversationId: string, ownerId: string): Promise<ConversationCompaction | null>;
  createCompaction?(c: Omit<ConversationCompaction, 'id' | 'createdAt'>): Promise<ConversationCompaction>;
  listAttachments?(conversationId: string, ownerId: string): Promise<ConversationAttachment[]>;
  createAttachment?(a: Omit<ConversationAttachment, 'id' | 'createdAt'>): Promise<ConversationAttachment>;
  deleteAttachment?(conversationId: string, ownerId: string, attachmentId: string): Promise<void>;
}
export class InMemoryConversationStore implements ConversationStore {
  conversations = new Map<string, Conversation>();
  groups = new Map<string, ConversationGroup>();
  requests = new Map<string, RequestRecord>();
  responses = new Map<string, ResponseRecord>();
  operations = new Map<string, OperationRecord>();
  compactions = new Map<string, ConversationCompaction>();
  attachments = new Map<string, ConversationAttachment>();
  async create(ownerId: string, title: string): Promise<Conversation> { const c: Conversation = { id: randomUUID(), ownerId, title, groupId: null, createdAt: new Date().toISOString() }; this.conversations.set(c.id, c); return { ...c, groupId: null }; }
  async getOwned(id: string, ownerId: string): Promise<Conversation> { const c = this.conversations.get(id); if (!c || c.ownerId !== ownerId) throw notFound('Conversation not found'); return { ...c, groupId: c.groupId ?? null }; }
  async createRequest(conversationId: string, ownerId: string, idempotencyKey: string, text: string, sources?: string[], webSearch?: boolean) {
    await this.getOwned(conversationId, ownerId);
    for (const r of this.requests.values()) if (r.conversationId === conversationId && r.idempotencyKey === idempotencyKey) return { request: r, replay: true };
    const req: RequestRecord = { id: randomUUID(), conversationId, ownerId, idempotencyKey, text, createdAt: new Date().toISOString(), ...(sources ? { sources } : {}), ...(webSearch ? { webSearch: true } : {}) };
    this.requests.set(req.id, req); return { request: req, replay: false };
  }
  async submitRequest(args: { conversationId: string; ownerId: string; idempotencyKey: string; text: string; correlationId: string; sources?: string[]; webSearch?: boolean }) {
    requireUuid(args.conversationId, 'conversationId');
    const key = `answer:${args.conversationId}:${args.idempotencyKey}`;
    for (const r of this.requests.values()) if (r.conversationId === args.conversationId && r.idempotencyKey === args.idempotencyKey) { const op = [...this.operations.values()].find((o) => o.requestId === r.id); if (op) return { request: r, replay: true, operation: op }; }
    await this.getOwned(args.conversationId, args.ownerId);
    const req: RequestRecord = { id: randomUUID(), conversationId: args.conversationId, ownerId: args.ownerId, idempotencyKey: args.idempotencyKey, text: args.text, createdAt: new Date().toISOString(), ...(args.sources ? { sources: args.sources } : {}), ...(args.webSearch ? { webSearch: true } : {}) };
    const op: OperationRecord = { id: randomUUID(), ownerId: args.ownerId, conversationId: args.conversationId, requestId: req.id, status: 'queued', operationKey: key };
    this.requests.set(req.id, req); this.operations.set(op.id, op); return { request: req, replay: false, operation: op };
  }
  private async checkFence(operationId: string, fence?: WriteFence) { if (!fence?.attemptToken || !fence.jobStore) return; const op = this.operations.get(operationId); if (!op?.operationKey) return; const job = await fence.jobStore.findByOperationKey(op.operationKey); if (!job || job.status !== 'claimed' || job.attemptToken !== fence.attemptToken || !job.leaseExpiresAt || job.leaseExpiresAt <= new Date().toISOString()) throw conflict('Stale attempt token: job lease is no longer active'); }
  async completeResponse(operationId: string, response: ResponseRecord, fence?: WriteFence) {
    requireUuid(operationId, 'operationId'); requireUuid(response.id, 'response id'); requireUuid(response.requestId, 'requestId'); requireUuid(response.conversationId, 'conversationId');
    const existing = this.operations.get(operationId); if (existing) assertNonTerminalTransition(existing.status, 'completed');
    if (existing && (existing.requestId !== response.requestId || existing.conversationId !== response.conversationId)) throw validationError('Response request/conversation do not match the operation');
    if (existing?.status === 'completed' && existing.responseId && existing.responseId !== response.id) throw conflict('Operation is already completed with a different response');
    await this.checkFence(operationId, fence); await this.recordResponse(response);
    const req = this.requests.get(response.requestId); if (req) req.sources = [...new Set(response.citations.map((c) => (c as { documentId?: unknown })?.documentId).filter((v): v is string => typeof v === 'string'))];
    await this.updateOperation(operationId, { status: 'completed', responseId: response.id }, fence);
    // Settle the locked job in the same unit of work as response + operation.
    if (fence?.attemptToken && fence.jobStore) { const op = this.operations.get(operationId); const job = op?.operationKey ? await fence.jobStore.findByOperationKey(op.operationKey) : null; if (job) await fence.jobStore.complete(job.id, fence.attemptToken); } // propagate: a failed settle must not silently report completion
  }
  async getRequestById(requestId: string) { return this.requests.get(requestId) ?? null; }
  async listOwned(ownerId: string) { return [...this.conversations.values()].filter((c) => c.ownerId === ownerId).map((c) => ({ ...c, groupId: c.groupId ?? null })); }
  async recordResponse(r: ResponseRecord) { this.responses.set(r.id, r); }
  async responseForRequest(requestId: string) { return [...this.responses.values()].find((r) => r.requestId === requestId) ?? null; }
  async responseById(responseId: string) { return this.responses.get(responseId) ?? null; }
  async createOperation(o: OperationRecord) { this.operations.set(o.id, o); }
  async getOperation(id: string, ownerId: string) { const o = this.operations.get(id); if (!o || o.ownerId !== ownerId) throw notFound('Operation not found'); return o; }
  async getOperationById(id: string) { return this.operations.get(id) ?? null; }
  async operationForRequest(requestId: string) { return [...this.operations.values()].find((o) => o.requestId === requestId) ?? null; }
  async updateOperation(id: string, patch: Partial<OperationRecord>, fence?: WriteFence) { await this.checkFence(id, fence); const o = this.operations.get(id); if (!o) throw notFound('Operation not found'); assertNonTerminalTransition(o.status, patch.status); Object.assign(o, patch); }
  async cancelOperation(id: string, ownerId: string): Promise<OperationRecord> {
    const o = this.operations.get(id);
    if (!o || o.ownerId !== ownerId) throw notFound('Operation not found');
    if (o.status === 'completed' || o.status === 'failed') throw conflict(`Operation is already ${o.status} and cannot be cancelled`);
    o.status = 'failed';
    o.errorCategory = 'cancelled';
    return { ...o };
  }
  async listResponses(conversationId: string, ownerId: string) { await this.getOwned(conversationId, ownerId); return [...this.responses.values()].filter((r) => r.conversationId === conversationId); }
  async listRequests(conversationId: string, ownerId: string) {
    await this.getOwned(conversationId, ownerId);
    const reqs = [...this.requests.values()].filter((r) => r.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return reqs.map((req) => {
      const op = [...this.operations.values()].find((o) => o.requestId === req.id);
      return { ...req, ...(op ? { status: op.status, errorCategory: op.errorCategory ?? null } : {}) };
    });
  }
  async deleteConversation(id: string, ownerId: string) {
    const conv = await this.getOwned(id, ownerId);
    if (!conv.archivedAt) throw conflict('Archive the conversation before deleting it');
    for (const c of this.conversations.values()) {
      if (c.parentConversationId === id) throw conflict('Cannot delete a conversation that has branched conversations');
    }
    this.conversations.delete(id);
    for (const [k, r] of this.requests) if (r.conversationId === id) this.requests.delete(k);
    for (const [k, r] of this.responses) if (r.conversationId === id) this.responses.delete(k);
    for (const [k, o] of this.operations) if (o.conversationId === id) this.operations.delete(k);
  }
  async listGroups(ownerId: string): Promise<ConversationGroup[]> {
    return [...this.groups.values()]
      .filter((g) => g.ownerId === ownerId)
      .sort((a, b) => {
        const al = a.name.toLowerCase(), bl = b.name.toLowerCase();
        return al < bl ? -1 : al > bl ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      })
      .map((g) => ({ ...g }));
  }
  async createGroup(ownerId: string, name: string): Promise<ConversationGroup> {
    const clean = normalizeGroupName(name);
    const lower = clean.toLowerCase();
    for (const g of this.groups.values()) {
      if (g.ownerId === ownerId && g.name.toLowerCase() === lower) throw conflict('A conversation group with that name already exists');
    }
    const now = new Date().toISOString();
    const group: ConversationGroup = { id: randomUUID(), ownerId, name: clean, createdAt: now, updatedAt: now };
    this.groups.set(group.id, group);
    return { ...group };
  }
  async renameGroup(id: string, ownerId: string, name: string): Promise<ConversationGroup> {
    const clean = normalizeGroupName(name);
    const group = this.groups.get(id);
    if (!group || group.ownerId !== ownerId) throw notFound('Conversation group not found');
    const lower = clean.toLowerCase();
    for (const g of this.groups.values()) {
      if (g.id !== id && g.ownerId === ownerId && g.name.toLowerCase() === lower) throw conflict('A conversation group with that name already exists');
    }
    group.name = clean;
    group.updatedAt = new Date().toISOString();
    return { ...group };
  }
  async deleteGroup(id: string, ownerId: string): Promise<void> {
    const group = this.groups.get(id);
    if (!group || group.ownerId !== ownerId) throw notFound('Conversation group not found');
    this.groups.delete(id);
    for (const c of this.conversations.values()) {
      if (c.ownerId === ownerId && c.groupId === id) c.groupId = null;
    }
  }
  async updateConversation(id: string, ownerId: string, patch: { groupId?: string | null; title?: string; archived?: boolean }): Promise<Conversation> {
    const conv = this.conversations.get(id);
    if (!conv || conv.ownerId !== ownerId) throw notFound('Conversation not found');
    const nextTitle = patch.title !== undefined ? normalizeTitlePatch(patch.title) : undefined;
    let nextGroupId: string | null | undefined;
    if (patch.groupId !== undefined) {
      nextGroupId = normalizeGroupIdPatch(patch.groupId);
      if (nextGroupId !== null) {
        const group = this.groups.get(nextGroupId);
        if (!group || group.ownerId !== ownerId) throw notFound('Conversation group not found');
      }
    }
    if (nextTitle !== undefined) conv.title = nextTitle;
    if (nextGroupId !== undefined) conv.groupId = nextGroupId;
    if (patch.archived !== undefined) conv.archivedAt = patch.archived ? new Date().toISOString() : null;
    return { ...conv, groupId: conv.groupId ?? null, archivedAt: conv.archivedAt ?? null };
  }
  async updateConversationTitleIfMatches(id: string, ownerId: string, expectedTitle: string, nextTitle: string): Promise<boolean> {
    const conv = this.conversations.get(id);
    if (!conv || conv.ownerId !== ownerId) return false;
    const normalized = normalizeTitlePatch(nextTitle);
    if (conv.title !== expectedTitle) return false;
    conv.title = normalized;
    return true;
  }
  async getLatestCompaction(conversationId: string, ownerId: string): Promise<ConversationCompaction | null> {
    await this.getOwned(conversationId, ownerId);
    const list = [...this.compactions.values()].filter((c) => c.conversationId === conversationId && c.ownerId === ownerId);
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return list.length > 0 ? { ...list[list.length - 1]! } : null;
  }
  async createCompaction(c: Omit<ConversationCompaction, 'id' | 'createdAt'>): Promise<ConversationCompaction> {
    await this.getOwned(c.conversationId, c.ownerId);
    const rec: ConversationCompaction = { ...c, id: randomUUID(), createdAt: new Date().toISOString() };
    this.compactions.set(rec.id, rec);
    return { ...rec };
  }
  async listAttachments(conversationId: string, ownerId: string): Promise<ConversationAttachment[]> {
    await this.getOwned(conversationId, ownerId);
    return [...this.attachments.values()].filter((a) => a.conversationId === conversationId && a.ownerId === ownerId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((a) => ({ ...a }));
  }
  async createAttachment(a: Omit<ConversationAttachment, 'id' | 'createdAt'>): Promise<ConversationAttachment> {
    await this.getOwned(a.conversationId, a.ownerId);
    const existing = await this.listAttachments(a.conversationId, a.ownerId);
    if (existing.length >= MAX_ATTACHMENTS_PER_CONVERSATION) throw validationError(`At most ${MAX_ATTACHMENTS_PER_CONVERSATION} attachments are allowed per conversation`);
    const rec: ConversationAttachment = { ...a, id: randomUUID(), createdAt: new Date().toISOString() };
    this.attachments.set(rec.id, rec);
    return { ...rec };
  }
  async deleteAttachment(conversationId: string, ownerId: string, attachmentId: string): Promise<void> {
    await this.getOwned(conversationId, ownerId);
    const a = this.attachments.get(attachmentId);
    if (!a || a.conversationId !== conversationId || a.ownerId !== ownerId) throw notFound('Attachment not found');
    this.attachments.delete(attachmentId);
  }
  async regenerateRequest(args: { conversationId: string; ownerId: string; requestId: string; correlationId: string }): Promise<{ request: RequestRecord; operation: OperationRecord }> {
    await this.getOwned(args.conversationId, args.ownerId);
    const reqs = [...this.requests.values()]
      .filter((r) => r.conversationId === args.conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const latest = reqs[reqs.length - 1];
    if (!latest || latest.id !== args.requestId) {
      throw conflict('Only the latest request in a conversation can be regenerated');
    }
    for (const [respId, resp] of this.responses.entries()) {
      if (resp.requestId === args.requestId) this.responses.delete(respId);
    }
    const existingOp = [...this.operations.values()].find((o) => o.requestId === args.requestId);
    const op: OperationRecord = {
      id: existingOp ? existingOp.id : randomUUID(),
      ownerId: args.ownerId,
      conversationId: args.conversationId,
      requestId: args.requestId,
      status: 'queued',
      operationKey: `regenerate:${args.requestId}:${randomUUID()}`,
    };
    this.operations.set(op.id, op);
    return { request: latest, operation: op };
  }
  async branchConversation(args: {
    sourceConversationId: string;
    ownerId: string;
    fromRequestId: string;
    mode: 'inclusive' | 'before';
    title?: string;
    readableResponses: Map<string, { text: string; citations: unknown[]; webSources: WebSourceRecord[]; contentClasses?: string[] }>;
    compactionId?: string | null;
  }): Promise<Conversation> {
    const parent = await this.getOwned(args.sourceConversationId, args.ownerId);
    const reqs = [...this.requests.values()]
      .filter((r) => r.conversationId === parent.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const idx = reqs.findIndex((r) => r.id === args.fromRequestId);
    if (idx < 0) throw notFound('Request not found');
    const copiedRequests = args.mode === 'before' ? reqs.slice(0, idx) : reqs.slice(0, idx + 1);
    const existingTitles = [...this.conversations.values()].filter((c) => c.ownerId === args.ownerId).map((c) => c.title);
    const title = defaultBranchTitle(parent.title, args.title, existingTitles);
    const conv: Conversation = {
      id: randomUUID(),
      ownerId: args.ownerId,
      title,
      groupId: parent.groupId ?? null,
      parentConversationId: parent.id,
      branchedFromRequestId: args.fromRequestId,
      createdAt: new Date().toISOString(),
    };
    this.conversations.set(conv.id, conv);
    const reqIdMap = new Map<string, string>();
    for (const orig of copiedRequests) {
      const origResp = [...this.responses.values()].find((r) => r.requestId === orig.id);
      const filtered = origResp ? args.readableResponses.get(origResp.id) : undefined;
      const newReqId = randomUUID();
      reqIdMap.set(orig.id, newReqId);
      const newReq: RequestRecord = {
        ...orig,
        id: newReqId,
        conversationId: conv.id,
        idempotencyKey: `branch:${randomUUID()}`,
        sources: filtered ? citationDocumentIds(filtered.citations) : [],
      };
      this.requests.set(newReq.id, newReq);
      if (origResp && filtered) {
        const newRespId = randomUUID();
        this.responses.set(newRespId, {
          ...origResp,
          id: newRespId,
          requestId: newReqId,
          conversationId: conv.id,
          text: filtered.text,
          citations: filtered.citations,
          webSources: filtered.webSources,
          ...(filtered.contentClasses ? { contentClasses: filtered.contentClasses } : {}),
        });
        const opId = randomUUID();
        this.operations.set(opId, { id: opId, ownerId: args.ownerId, conversationId: conv.id, requestId: newReqId, status: 'completed', responseId: newRespId });
      }
    }
    for (const att of this.attachments.values()) {
      if (att.conversationId !== parent.id || att.ownerId !== args.ownerId) continue;
      const id = randomUUID();
      this.attachments.set(id, { ...att, id, conversationId: conv.id });
    }
    if (args.compactionId) {
      const comp = this.compactions.get(args.compactionId);
      const mappedThrough = comp && comp.conversationId === parent.id && comp.ownerId === args.ownerId
        ? reqIdMap.get(comp.throughRequestId)
        : undefined;
      if (comp && mappedThrough) {
        const id = randomUUID();
        this.compactions.set(id, { ...comp, id, conversationId: conv.id, throughRequestId: mappedThrough });
      }
    }
    return { ...conv };
  }
}
// PG-gated sketch (migration 005). Used only with a real pool.
type Row = Record<string, unknown>;
const ts = (v: unknown): string => v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '';
const str = (v: unknown): string => typeof v === 'string' ? v : '';
const mapConversation = (r: Row): Conversation => ({
  id: str(r.id),
  ownerId: str(r.owner_id),
  title: str(r.title),
  groupId: typeof r.group_id === 'string' && r.group_id ? r.group_id : null,
  parentConversationId: typeof r.parent_conversation_id === 'string' && r.parent_conversation_id ? r.parent_conversation_id : null,
  branchedFromRequestId: typeof r.branched_from_request_id === 'string' && r.branched_from_request_id ? r.branched_from_request_id : null,
  archivedAt: typeof r.archived_at === 'string' || r.archived_at instanceof Date ? ts(r.archived_at) : null,
  createdAt: ts(r.created_at),
});
const mapConversationGroup = (r: Row): ConversationGroup => ({ id: str(r.id), ownerId: str(r.owner_id), name: str(r.name), createdAt: ts(r.created_at), updatedAt: ts(r.updated_at) });
const citationDocumentIds = (v: unknown): string[] => { if (!Array.isArray(v)) return []; const ids: string[] = []; for (const c of v) { if (typeof c === 'string') ids.push(c); else if (c && typeof c === 'object' && typeof (c as { documentId?: unknown }).documentId === 'string') ids.push((c as { documentId: string }).documentId); } return [...new Set(ids)]; };
const mapRequest = (r: Row): RequestRecord => ({ id: str(r.id), conversationId: str(r.conversation_id), ...(typeof r.owner_id === 'string' ? { ownerId: str(r.owner_id) } : {}), idempotencyKey: str(r.idempotency_key), text: str(r.text), createdAt: ts(r.created_at), sources: citationDocumentIds(r.citations ?? r.response_citations), ...(r.web_search === true ? { webSearch: true } : {}) });
const mapWebSources = (v: unknown): WebSourceRecord[] => {
  if (!Array.isArray(v)) return [];
  const out: WebSourceRecord[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.url !== 'string' || !rec.url) continue;
    const title = typeof rec.title === 'string' && rec.title ? rec.title : rec.url;
    const snippet = typeof rec.snippet === 'string' && rec.snippet ? rec.snippet : undefined;
    out.push({ title, url: rec.url, ...(snippet ? { snippet } : {}) });
  }
  return out;
};
const mapResponse = (r: Row): ResponseRecord => ({ id: str(r.id), requestId: str(r.request_id), conversationId: str(r.conversation_id), text: str(r.text), servingModel: str(r.serving_model), citations: Array.isArray(r.citations) ? r.citations : [], webSources: mapWebSources(r.web_sources), contentClasses: Array.isArray(r.content_classes) ? (r.content_classes as unknown[]).filter((v): v is string => typeof v === 'string' && v.length > 0) : [], degraded: r.degraded === true, createdAt: ts(r.created_at), servingTier: (typeof r.serving_tier === 'string' && r.serving_tier ? r.serving_tier as NonNullable<ResponseRecord['servingTier']> : null), whitelistRevision: typeof r.whitelist_revision === 'string' && r.whitelist_revision ? r.whitelist_revision : null });
const mapOperation = (r: Row): OperationRecord => {
  const op: OperationRecord = { id: str(r.id), ownerId: str(r.owner_id), conversationId: str(r.conversation_id), requestId: str(r.request_id), status: (r.status as OperationRecord['status']) ?? 'queued' };
  if (typeof r.error_category === 'string' && r.error_category) op.errorCategory = r.error_category;
  if (typeof r.response_id === 'string' && r.response_id) op.responseId = r.response_id;
  return op;
};
export class PgConversationStore implements ConversationStore {
  constructor(private readonly pool: { query(sql: string, params?: unknown[]): Promise<{ rows: Row[]; rowCount?: number | null }> }) {}
  async create(ownerId: string, title: string) { const id = randomUUID(); await this.pool.query('INSERT INTO conversations (id, owner_id, title) VALUES ($1,$2,$3)', [id, ownerId, title]); return { id, ownerId, title, groupId: null, createdAt: new Date().toISOString() }; }
  async getOwned(id: string, ownerId: string): Promise<Conversation> { const { rows } = await this.pool.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2', [id, ownerId]); if (!rows[0]) throw notFound('Conversation not found'); return mapConversation(rows[0]); }
  async createRequest(conversationId: string, ownerId: string, idempotencyKey: string, text: string, sources?: string[], webSearch?: boolean) {
    await this.getOwned(conversationId, ownerId);
    const { rows } = await this.pool.query('SELECT * FROM requests WHERE conversation_id=$1 AND idempotency_key=$2', [conversationId, idempotencyKey]);
    if (rows[0]) return { request: mapRequest(rows[0]), replay: true };
    const request: RequestRecord = { id: randomUUID(), conversationId, ownerId, idempotencyKey, text, createdAt: new Date().toISOString(), ...(sources ? { sources } : {}), ...(webSearch ? { webSearch: true } : {}) };
    try {
      await this.pool.query('INSERT INTO requests (id, conversation_id, idempotency_key, text, citations, web_search) VALUES ($1,$2,$3,$4,$5,$6)', [request.id, conversationId, idempotencyKey, text, JSON.stringify(sources ?? []), webSearch === true]);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        const again = await this.pool.query('SELECT * FROM requests WHERE conversation_id=$1 AND idempotency_key=$2', [conversationId, idempotencyKey]);
        if (again.rows[0]) return { request: mapRequest(again.rows[0]), replay: true };
      }
      throw e;
    }
    return { request, replay: false };
  }
  async submitRequest(args: { conversationId: string; ownerId: string; idempotencyKey: string; text: string; correlationId: string; sources?: string[]; webSearch?: boolean }) {
    requireUuid(args.conversationId, 'conversationId');
    const connect = (this.pool as unknown as { connect?: () => Promise<{ query: (s: string, p?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }>; release: () => void }> }).connect;
    if (typeof connect !== 'function') { const { request, replay } = await this.createRequest(args.conversationId, args.ownerId, args.idempotencyKey, args.text, args.sources, args.webSearch); const op: OperationRecord = { id: randomUUID(), ownerId: args.ownerId, conversationId: args.conversationId, requestId: request.id, status: 'queued', operationKey: `answer:${args.conversationId}:${args.idempotencyKey}` }; await this.createOperation(op); return { request, replay, operation: op }; }
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      const owned = await tx.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE', [args.conversationId, args.ownerId]);
      if (!owned.rows[0]) throw notFound('Conversation not found');
      assertConversationNotArchived(mapConversation(owned.rows[0]));
      const existing = await tx.query('SELECT * FROM requests WHERE conversation_id=$1 AND idempotency_key=$2', [args.conversationId, args.idempotencyKey]);
      if (existing.rows[0]) { const req = mapRequest(existing.rows[0]); const ops = await tx.query('SELECT * FROM operations WHERE request_id=$1', [req.id]); await tx.query('COMMIT'); return { request: req, replay: true, operation: ops.rows[0] ? mapOperation(ops.rows[0]) : { id: '', ownerId: args.ownerId, conversationId: args.conversationId, requestId: req.id, status: 'queued' as const } }; }
      const req: RequestRecord = { id: randomUUID(), conversationId: args.conversationId, ownerId: args.ownerId, idempotencyKey: args.idempotencyKey, text: args.text, createdAt: new Date().toISOString(), ...(args.sources ? { sources: args.sources } : {}), ...(args.webSearch ? { webSearch: true } : {}) };
      const op: OperationRecord = { id: randomUUID(), ownerId: args.ownerId, conversationId: args.conversationId, requestId: req.id, status: 'queued', operationKey: `answer:${args.conversationId}:${args.idempotencyKey}` };
      await tx.query('INSERT INTO requests (id, conversation_id, idempotency_key, text, citations, web_search) VALUES ($1,$2,$3,$4,$5,$6)', [req.id, args.conversationId, args.idempotencyKey, args.text, JSON.stringify(args.sources ?? []), args.webSearch === true]);
      await tx.query('INSERT INTO operations (id, owner_id, conversation_id, request_id, status) VALUES ($1,$2,$3,$4,$5)', [op.id, op.ownerId, op.conversationId, op.requestId, op.status]);
      await tx.query('INSERT INTO worker_jobs (id, operation_key, kind, payload, status, attempt_token, claimed_by, lease_expires_at, attempts, max_attempts, available_at, correlation_id) VALUES ($1,$2,$3,$4,$5,NULL,NULL,NULL,0,3,NULL,$6)', [randomUUID(), op.operationKey, 'answer-request', JSON.stringify({ conversationId: args.conversationId, requestId: req.id, operationId: op.id }), 'pending', args.correlationId]);
      await tx.query('COMMIT'); return { request: req, replay: false, operation: op };
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => undefined);
      if ((e as { code?: string }).code === '23505') {
        const existing = await this.pool.query('SELECT * FROM requests WHERE conversation_id=$1 AND idempotency_key=$2', [args.conversationId, args.idempotencyKey]);
        if (existing.rows[0]) { const req = mapRequest(existing.rows[0]); const ops = await this.pool.query('SELECT * FROM operations WHERE request_id=$1', [req.id]); if (ops.rows[0]) return { request: req, replay: true, operation: mapOperation(ops.rows[0]) }; }
      }
      throw e;
    } finally { tx.release(); }
  }
  async getRequestById(requestId: string) { const { rows } = await this.pool.query('SELECT r.*, c.owner_id, resp.citations AS response_citations FROM requests r JOIN conversations c ON c.id = r.conversation_id LEFT JOIN responses resp ON resp.request_id = r.id AND resp.id = (SELECT id FROM responses WHERE request_id = r.id ORDER BY created_at DESC LIMIT 1) WHERE r.id=$1', [requestId]); if (!rows[0]) return null; const rec = mapRequest(rows[0]); if (!rec.sources?.length && Array.isArray(rows[0].response_citations)) rec.sources = citationDocumentIds(rows[0].response_citations); return rec; }
  async listOwned(ownerId: string) { const { rows } = await this.pool.query('SELECT * FROM conversations WHERE owner_id=$1 ORDER BY created_at', [ownerId]); return rows.map(mapConversation); }
  private async checkFence(operationId: string, fence?: WriteFence) { if (!fence?.attemptToken) return; const { rows } = await this.pool.query("SELECT * FROM worker_jobs WHERE payload->>'operationId'=$1 AND attempt_token=$2 AND status='claimed' AND lease_expires_at > now()", [operationId, fence.attemptToken]); if (!rows[0]) throw conflict('Stale attempt token: job lease is no longer active'); }
  async completeResponse(operationId: string, response: ResponseRecord, fence?: WriteFence, audit?: SettlementAudit) {
    const connect = (this.pool as unknown as { connect?: () => Promise<{ query: (s: string, p?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }>; release: () => void }> }).connect;
    if (typeof connect !== 'function') { const op0 = await this.getOperationById(operationId); if (!op0) throw notFound('Operation not found'); if (op0.requestId !== response.requestId || op0.conversationId !== response.conversationId) throw validationError('Response request/conversation do not match the operation'); await this.checkFence(operationId, fence); await this.recordResponse(response); const existing = await this.responseForRequest(response.requestId); await this.updateOperation(operationId, { status: 'completed', responseId: existing?.id ?? response.id }, fence); if (fence?.attemptToken && fence.jobStore) { const job = op0.operationKey ? await fence.jobStore.findByOperationKey(op0.operationKey) : null; if (job) await fence.jobStore.complete(job.id, fence.attemptToken); } return; }
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      requireUuid(operationId, 'operationId'); requireUuid(response.id, 'response id'); requireUuid(response.requestId, 'requestId'); requireUuid(response.conversationId, 'conversationId');
      const opRows = await tx.query('SELECT * FROM operations WHERE id=$1 FOR UPDATE', [operationId]);
      if (!opRows.rows[0]) throw notFound('Operation not found');
      const op = opRows.rows[0];
      if (op.status === 'failed') throw conflict('Operation is already failed and cannot be completed');
      if (op.status === 'completed' && op.response_id && op.response_id !== response.id) throw conflict('Operation is already completed with a different response');
      if (op.request_id !== response.requestId || op.conversation_id !== response.conversationId) throw validationError('Response request/conversation do not match the operation');
      // Lock the active job row FIRST (before any insert), then fence on it.
      const jobRows = await tx.query("SELECT * FROM worker_jobs WHERE payload->>'operationId'=$1 FOR UPDATE", [operationId]);
      if (fence?.attemptToken) {
        const job = jobRows.rows[0];
        if (!job || job.attempt_token !== fence.attemptToken || job.status !== 'claimed' || !job.lease_expires_at || new Date(job.lease_expires_at as string).getTime() <= Date.now()) throw conflict('Stale attempt token: job lease is no longer active');
      }
      const settleJob = async () => { if (fence?.attemptToken) { const settled = await tx.query("UPDATE worker_jobs SET status='completed', lease_expires_at=NULL, attempt_token=NULL, updated_at=now() WHERE payload->>'operationId'=$1 AND attempt_token=$2 AND status='claimed' AND lease_expires_at > now()", [operationId, fence.attemptToken]); if ((settled.rowCount ?? 0) !== 1) throw conflict('Stale attempt token: job lease is no longer active'); } };
      const existing = await tx.query('SELECT * FROM responses WHERE request_id=$1 ORDER BY created_at LIMIT 1', [response.requestId]);
      if (existing.rows[0]) { await tx.query('UPDATE operations SET status=$2, error_category=$3, response_id=COALESCE($4, response_id), updated_at=now() WHERE id=$1', [operationId, 'completed', null, existing.rows[0].id]); await settleJob(); await tx.query('COMMIT'); return; }
      const ins = await tx.query('INSERT INTO responses (id, request_id, conversation_id, text, serving_model, citations, web_sources, content_classes, degraded, serving_tier, whitelist_revision) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (request_id) DO NOTHING RETURNING id', [response.id, response.requestId, response.conversationId, response.text, response.servingModel, JSON.stringify(response.citations), JSON.stringify(response.webSources ?? []), JSON.stringify(response.contentClasses ?? []), response.degraded, response.servingTier ?? null, response.whitelistRevision ?? null]);
      if (!ins.rows[0]) {
        const winner = await tx.query('SELECT * FROM responses WHERE request_id=$1 ORDER BY created_at LIMIT 1', [response.requestId]);
        if (winner.rows[0]) { await tx.query('UPDATE operations SET status=$2, error_category=$3, response_id=COALESCE($4, response_id), updated_at=now() WHERE id=$1', [operationId, 'completed', null, winner.rows[0].id]); await settleJob(); await tx.query('COMMIT'); return; }
      }
      await tx.query('UPDATE requests SET citations=$2 WHERE id=$1', [response.requestId, JSON.stringify(citationDocumentIds(response.citations))]);
      await tx.query('UPDATE operations SET status=$2, error_category=$3, response_id=COALESCE($4, response_id), updated_at=now() WHERE id=$1 AND status NOT IN ($5, $6)', [operationId, 'completed', null, response.id, 'failed', 'completed']);
      // Settle the locked job and optional routing audit atomically in the SAME transaction.
      await settleJob();
      if (audit) {
        await tx.query(
          `INSERT INTO audit_events (id, actor_account_id, actor_kind, action, subject_type, subject_id, workstream, correlation_id, detail_hash)
           VALUES ($1, $2, 'system', $3, $4, $5, NULL, $6, $7)`,
          [randomUUID(), audit.actorAccountId, audit.action, audit.subjectType, response.id, audit.correlationId, hashDetail(audit.detail)],
        );
      }
      await tx.query('COMMIT');
    } catch (e) { await tx.query('ROLLBACK').catch(() => undefined); throw e; } finally { tx.release(); }
  }
  async recordResponse(r: ResponseRecord) { await this.pool.query('INSERT INTO responses (id, request_id, conversation_id, text, serving_model, citations, web_sources, content_classes, degraded, serving_tier, whitelist_revision) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (request_id) DO NOTHING', [r.id, r.requestId, r.conversationId, r.text, r.servingModel, JSON.stringify(r.citations), JSON.stringify(r.webSources ?? []), JSON.stringify(r.contentClasses ?? []), r.degraded, r.servingTier ?? null, r.whitelistRevision ?? null]); }
  async responseForRequest(requestId: string) { const { rows } = await this.pool.query('SELECT * FROM responses WHERE request_id=$1', [requestId]); return rows[0] ? mapResponse(rows[0]) : null; }
  async responseById(responseId: string) { const { rows } = await this.pool.query('SELECT * FROM responses WHERE id=$1', [responseId]); return rows[0] ? mapResponse(rows[0]) : null; }
  async createOperation(o: OperationRecord) { await this.pool.query('INSERT INTO operations (id, owner_id, conversation_id, request_id, status) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING', [o.id, o.ownerId, o.conversationId, o.requestId, o.status]); }
  async getOperation(id: string, ownerId: string): Promise<OperationRecord> { const { rows } = await this.pool.query('SELECT * FROM operations WHERE id=$1 AND owner_id=$2', [id, ownerId]); if (!rows[0]) throw notFound('Operation not found'); return mapOperation(rows[0]); }
  async getOperationById(id: string): Promise<OperationRecord | null> { const { rows } = await this.pool.query('SELECT * FROM operations WHERE id=$1', [id]); return rows[0] ? mapOperation(rows[0]) : null; }
  async operationForRequest(requestId: string): Promise<OperationRecord | null> { const { rows } = await this.pool.query('SELECT * FROM operations WHERE request_id=$1', [requestId]); return rows[0] ? mapOperation(rows[0]) : null; }
  async updateOperation(id: string, patch: Partial<OperationRecord>, fence?: WriteFence) {
    const next = patch.status ?? 'queued';
    const nonTerminal = next !== 'completed' && next !== 'failed';
    if (fence?.attemptToken) {
      const sql = nonTerminal
        ? "UPDATE operations o SET status=$2, error_category=$3, response_id=COALESCE($4, o.response_id), updated_at=now() FROM worker_jobs j WHERE o.id=$1 AND j.payload->>'operationId' = o.id AND j.attempt_token=$5 AND j.status='claimed' AND j.lease_expires_at > now() AND o.status NOT IN ('completed','failed')"
        : "UPDATE operations o SET status=$2, error_category=$3, response_id=COALESCE($4, o.response_id), updated_at=now() FROM worker_jobs j WHERE o.id=$1 AND j.payload->>'operationId' = o.id AND j.attempt_token=$5 AND j.status='claimed' AND j.lease_expires_at > now() AND (o.status NOT IN ('completed','failed') OR o.status = $2)";
      const res = await this.pool.query(sql, [id, next, patch.errorCategory ?? null, patch.responseId ?? null, fence.attemptToken]);
      if (res.rowCount === 0) throw conflict('Stale attempt token, or operation already terminal');
      return;
    }
    const res = await this.pool.query(nonTerminal ? 'UPDATE operations SET status=$2, error_category=$3, response_id=COALESCE($4, response_id), updated_at=now() WHERE id=$1 AND status NOT IN (\'completed\',\'failed\')' : 'UPDATE operations SET status=$2, error_category=$3, response_id=COALESCE($4, response_id), updated_at=now() WHERE id=$1 AND (status NOT IN (\'completed\',\'failed\') OR status = $2)', [id, next, patch.errorCategory ?? null, patch.responseId ?? null]);
    if (res.rowCount === 0) { const { rows: ex } = await this.pool.query('SELECT id FROM operations WHERE id=$1', [id]); throw ex[0] ? conflict(`Operation is already terminal and cannot move to ${next}`) : notFound('Operation not found'); }
  }
  async cancelOperation(id: string, ownerId: string): Promise<OperationRecord> {
    const { rows } = await this.pool.query(
      "UPDATE operations SET status='failed', error_category='cancelled', updated_at=now() WHERE id=$1 AND owner_id=$2 AND status NOT IN ('completed','failed') RETURNING *",
      [id, ownerId],
    );
    if (rows[0]) return mapOperation(rows[0]);
    const { rows: ex } = await this.pool.query('SELECT status FROM operations WHERE id=$1 AND owner_id=$2', [id, ownerId]);
    if (!ex[0]) throw notFound('Operation not found');
    throw conflict(`Operation is already ${String(ex[0].status)} and cannot be cancelled`);
  }
  async listResponses(conversationId: string, ownerId: string) { await this.getOwned(conversationId, ownerId); const { rows } = await this.pool.query('SELECT * FROM responses WHERE conversation_id=$1 ORDER BY created_at', [conversationId]); return rows.map(mapResponse); }
  async listRequests(conversationId: string, ownerId: string) {
    await this.getOwned(conversationId, ownerId);
    const { rows } = await this.pool.query(
      `SELECT r.*, o.status AS op_status, o.error_category AS op_error_category
       FROM requests r
       LEFT JOIN operations o ON o.request_id = r.id
       WHERE r.conversation_id = $1
       ORDER BY r.created_at, r.id`,
      [conversationId],
    );
    return rows.map((r) => ({
      ...mapRequest(r),
      ...(typeof r.op_status === 'string' && r.op_status ? { status: r.op_status as OperationRecord['status'] } : {}),
      errorCategory: typeof r.op_error_category === 'string' && r.op_error_category ? r.op_error_category : null,
    }));
  }
  async deleteConversation(id: string, ownerId: string) {
    const connect = (this.pool as { connect?: () => Promise<{ query(t: string, v?: unknown[]): Promise<{ rows: Row[] }>; release(): void }> }).connect;
    if (typeof connect !== 'function') {
      const conv = await this.getOwned(id, ownerId);
      if (!conv.archivedAt) throw conflict('Archive the conversation before deleting it');
      const drafts = await this.pool.query('SELECT id FROM decision_drafts WHERE conversation_id=$1 LIMIT 1', [id]);
      if (drafts.rows[0]) throw conflict('Cannot delete a conversation linked to a Decision Draft');
      const children = await this.pool.query('SELECT id FROM conversations WHERE parent_conversation_id=$1 LIMIT 1', [id]);
      if (children.rows[0]) throw conflict('Cannot delete a conversation that has branched conversations');
      await this.pool.query('DELETE FROM conversations WHERE id=$1 AND owner_id=$2', [id, ownerId]);
      return;
    }
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      const { rows } = await tx.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE', [id, ownerId]);
      if (!rows[0]) throw notFound('Conversation not found');
      const conv = mapConversation(rows[0]);
      if (!conv.archivedAt) throw conflict('Archive the conversation before deleting it');
      const drafts = await tx.query('SELECT id FROM decision_drafts WHERE conversation_id=$1 LIMIT 1', [id]);
      if (drafts.rows[0]) throw conflict('Cannot delete a conversation linked to a Decision Draft');
      const children = await tx.query('SELECT id FROM conversations WHERE parent_conversation_id=$1 LIMIT 1', [id]);
      if (children.rows[0]) throw conflict('Cannot delete a conversation that has branched conversations');
      await tx.query('DELETE FROM conversations WHERE id=$1 AND owner_id=$2', [id, ownerId]);
      await tx.query('COMMIT');
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => undefined);
      if ((e as { code?: string }).code === '23503') throw conflict('Cannot delete a conversation referenced by a Decision Draft or branch');
      throw e;
    } finally {
      tx.release();
    }
  }
  async listGroups(ownerId: string): Promise<ConversationGroup[]> {
    const { rows } = await this.pool.query('SELECT * FROM conversation_groups WHERE owner_id=$1 ORDER BY lower(name), id', [ownerId]);
    return rows.map(mapConversationGroup);
  }
  async createGroup(ownerId: string, name: string): Promise<ConversationGroup> {
    const clean = normalizeGroupName(name);
    const id = randomUUID();
    try {
      const { rows } = await this.pool.query(
        'INSERT INTO conversation_groups (id, owner_id, name) VALUES ($1,$2,$3) RETURNING *',
        [id, ownerId, clean],
      );
      if (rows[0]) return mapConversationGroup(rows[0]);
      const now = new Date().toISOString();
      return { id, ownerId, name: clean, createdAt: now, updatedAt: now };
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw conflict('A conversation group with that name already exists');
      throw e;
    }
  }
  async renameGroup(id: string, ownerId: string, name: string): Promise<ConversationGroup> {
    const clean = normalizeGroupName(name);
    try {
      const { rows } = await this.pool.query(
        'UPDATE conversation_groups SET name=$3, updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *',
        [id, ownerId, clean],
      );
      if (!rows[0]) throw notFound('Conversation group not found');
      return mapConversationGroup(rows[0]);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw conflict('A conversation group with that name already exists');
      throw e;
    }
  }
  async deleteGroup(id: string, ownerId: string): Promise<void> {
    const res = await this.pool.query('DELETE FROM conversation_groups WHERE id=$1 AND owner_id=$2', [id, ownerId]);
    if ((res.rowCount ?? 0) === 0) throw notFound('Conversation group not found');
  }
  async updateConversation(id: string, ownerId: string, patch: { groupId?: string | null; title?: string; archived?: boolean }): Promise<Conversation> {
    const existing = await this.getOwned(id, ownerId);
    const nextTitle = patch.title !== undefined ? normalizeTitlePatch(patch.title) : undefined;
    const nextGroupId = patch.groupId !== undefined ? normalizeGroupIdPatch(patch.groupId) : undefined;
    if (typeof nextGroupId === 'string') {
      const { rows: groupRows } = await this.pool.query('SELECT id FROM conversation_groups WHERE id=$1 AND owner_id=$2', [nextGroupId, ownerId]);
      if (!groupRows[0]) throw notFound('Conversation group not found');
    }
    const sets: string[] = [];
    const params: unknown[] = [id, ownerId];
    if (nextTitle !== undefined) {
      params.push(nextTitle);
      sets.push(`title=$${params.length}`);
    }
    if (nextGroupId !== undefined) {
      params.push(nextGroupId);
      sets.push(`group_id=$${params.length}`);
    }
    if (patch.archived !== undefined) {
      sets.push(`archived_at=${patch.archived ? 'now()' : 'NULL'}`);
    }
    if (sets.length === 0) return existing;
    sets.push('updated_at=now()');
    try {
      const { rows } = await this.pool.query(
        `UPDATE conversations SET ${sets.join(', ')} WHERE id=$1 AND owner_id=$2 RETURNING *`,
        params,
      );
      if (!rows[0]) throw notFound('Conversation not found');
      return mapConversation(rows[0]);
    } catch (e) {
      if ((e as { code?: string }).code === '23503') throw notFound('Conversation group not found');
      throw e;
    }
  }
  async updateConversationTitleIfMatches(id: string, ownerId: string, expectedTitle: string, nextTitle: string): Promise<boolean> {
    const normalized = normalizeTitlePatch(nextTitle);
    const res = await this.pool.query(
      'UPDATE conversations SET title=$3, updated_at=now() WHERE id=$1 AND owner_id=$2 AND title=$4',
      [id, ownerId, normalized, expectedTitle],
    );
    return (res.rowCount ?? 0) === 1;
  }
  async getLatestCompaction(conversationId: string, ownerId: string): Promise<ConversationCompaction | null> {
    await this.getOwned(conversationId, ownerId);
    const { rows } = await this.pool.query(
      'SELECT * FROM conversation_compactions WHERE conversation_id=$1 AND owner_id=$2 ORDER BY created_at DESC LIMIT 1',
      [conversationId, ownerId],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: str(r.id),
      conversationId: str(r.conversation_id),
      ownerId: str(r.owner_id),
      throughRequestId: str(r.through_request_id),
      summaryText: str(r.summary_text),
      servingModel: str(r.serving_model),
      sourceDocumentIds: Array.isArray(r.source_document_ids) ? (r.source_document_ids as unknown[]).filter((v): v is string => typeof v === 'string') : [],
      contentClasses: Array.isArray(r.content_classes) ? (r.content_classes as unknown[]).filter((v): v is string => typeof v === 'string' && v.length > 0) : [],
      createdAt: ts(r.created_at),
    };
  }
  async createCompaction(c: Omit<ConversationCompaction, 'id' | 'createdAt'>): Promise<ConversationCompaction> {
    const connect = (this.pool as { connect?: () => Promise<{ query(t: string, v?: unknown[]): Promise<{ rows: Row[] }>; release(): void }> }).connect;
    const id = randomUUID();
    let r: Row;
    if (typeof connect !== 'function') {
      const conv = await this.getOwned(c.conversationId, c.ownerId);
      assertConversationNotArchived(conv);
      const { rows } = await this.pool.query(
        'INSERT INTO conversation_compactions (id, conversation_id, owner_id, through_request_id, summary_text, serving_model, source_document_ids, content_classes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [id, c.conversationId, c.ownerId, c.throughRequestId, c.summaryText, c.servingModel, JSON.stringify(c.sourceDocumentIds), JSON.stringify(c.contentClasses ?? [])],
      );
      r = rows[0]!;
    } else {
      const tx = await connect.call(this.pool);
      try {
        await tx.query('BEGIN');
        const { rows: convRows } = await tx.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE', [c.conversationId, c.ownerId]);
        if (!convRows[0]) throw notFound('Conversation not found');
        assertConversationNotArchived(mapConversation(convRows[0]));
        const { rows } = await tx.query(
          'INSERT INTO conversation_compactions (id, conversation_id, owner_id, through_request_id, summary_text, serving_model, source_document_ids, content_classes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
          [id, c.conversationId, c.ownerId, c.throughRequestId, c.summaryText, c.servingModel, JSON.stringify(c.sourceDocumentIds), JSON.stringify(c.contentClasses ?? [])],
        );
        await tx.query('COMMIT');
        r = rows[0]!;
      } catch (e) {
        await tx.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        tx.release();
      }
    }
    return {
      id: str(r.id),
      conversationId: str(r.conversation_id),
      ownerId: str(r.owner_id),
      throughRequestId: str(r.through_request_id),
      summaryText: str(r.summary_text),
      servingModel: str(r.serving_model),
      sourceDocumentIds: Array.isArray(r.source_document_ids) ? (r.source_document_ids as unknown[]).filter((v): v is string => typeof v === 'string') : [],
      contentClasses: Array.isArray(r.content_classes) ? (r.content_classes as unknown[]).filter((v): v is string => typeof v === 'string' && v.length > 0) : [],
      createdAt: ts(r.created_at),
    };
  }
  async listAttachments(conversationId: string, ownerId: string): Promise<ConversationAttachment[]> {
    await this.getOwned(conversationId, ownerId);
    const { rows } = await this.pool.query(
      'SELECT * FROM conversation_attachments WHERE conversation_id=$1 AND owner_id=$2 ORDER BY created_at ASC',
      [conversationId, ownerId],
    );
    return rows.map((r) => ({
      id: str(r.id),
      conversationId: str(r.conversation_id),
      ownerId: str(r.owner_id),
      filename: str(r.filename),
      mimeType: str(r.mime_type),
      byteSize: Number(r.byte_size),
      classification: (r.classification === 'workstream' ? 'workstream' : 'team') as AttachmentClassification,
      textContent: str(r.text_content),
      createdAt: ts(r.created_at),
    }));
  }
  async createAttachment(a: Omit<ConversationAttachment, 'id' | 'createdAt'>): Promise<ConversationAttachment> {
    const connect = (this.pool as { connect?: () => Promise<{ query(t: string, v?: unknown[]): Promise<{ rows: Row[] }>; release(): void }> }).connect;
    if (typeof connect !== 'function') {
      const conv = await this.getOwned(a.conversationId, a.ownerId);
      assertConversationNotArchived(conv);
      const { rows: countRows } = await this.pool.query(
        'SELECT count(*)::int AS cnt FROM conversation_attachments WHERE conversation_id=$1 AND owner_id=$2',
        [a.conversationId, a.ownerId],
      );
      if (Number(countRows[0]?.cnt ?? 0) >= MAX_ATTACHMENTS_PER_CONVERSATION) {
        throw validationError(`At most ${MAX_ATTACHMENTS_PER_CONVERSATION} attachments are allowed per conversation`);
      }
      const id = randomUUID();
      const { rows } = await this.pool.query(
        'INSERT INTO conversation_attachments (id, conversation_id, owner_id, filename, mime_type, byte_size, classification, text_content) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [id, a.conversationId, a.ownerId, a.filename, a.mimeType, a.byteSize, a.classification, a.textContent],
      );
      const r = rows[0]!;
      return { id: str(r.id), conversationId: str(r.conversation_id), ownerId: str(r.owner_id), filename: str(r.filename), mimeType: str(r.mime_type), byteSize: Number(r.byte_size), classification: (r.classification === 'workstream' ? 'workstream' : 'team') as AttachmentClassification, textContent: str(r.text_content), createdAt: ts(r.created_at) };
    }
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      // Lock the parent conversation row to serialize concurrent attachment uploads.
      const { rows: convRows } = await tx.query(
        'SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE',
        [a.conversationId, a.ownerId],
      );
      if (!convRows[0]) throw notFound('Conversation not found');
      assertConversationNotArchived(mapConversation(convRows[0]));
      const { rows: countRows } = await tx.query(
        'SELECT count(*)::int AS cnt FROM conversation_attachments WHERE conversation_id=$1 AND owner_id=$2',
        [a.conversationId, a.ownerId],
      );
      if (Number(countRows[0]?.cnt ?? 0) >= MAX_ATTACHMENTS_PER_CONVERSATION) {
        throw validationError(`At most ${MAX_ATTACHMENTS_PER_CONVERSATION} attachments are allowed per conversation`);
      }
      const id = randomUUID();
      const { rows } = await tx.query(
        'INSERT INTO conversation_attachments (id, conversation_id, owner_id, filename, mime_type, byte_size, classification, text_content) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [id, a.conversationId, a.ownerId, a.filename, a.mimeType, a.byteSize, a.classification, a.textContent],
      );
      await tx.query('COMMIT');
      const r = rows[0]!;
      return { id: str(r.id), conversationId: str(r.conversation_id), ownerId: str(r.owner_id), filename: str(r.filename), mimeType: str(r.mime_type), byteSize: Number(r.byte_size), classification: (r.classification === 'workstream' ? 'workstream' : 'team') as AttachmentClassification, textContent: str(r.text_content), createdAt: ts(r.created_at) };
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      tx.release();
    }
  }
  async deleteAttachment(conversationId: string, ownerId: string, attachmentId: string): Promise<void> {
    const connect = (this.pool as { connect?: () => Promise<{ query(t: string, v?: unknown[]): Promise<{ rows: Row[]; rowCount?: number | null }>; release(): void }> }).connect;
    if (typeof connect !== 'function') {
      const conv = await this.getOwned(conversationId, ownerId);
      assertConversationNotArchived(conv);
      const res = await this.pool.query(
        'DELETE FROM conversation_attachments WHERE id=$1 AND conversation_id=$2 AND owner_id=$3',
        [attachmentId, conversationId, ownerId],
      );
      if ((res.rowCount ?? 0) === 0) throw notFound('Attachment not found');
      return;
    }
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      const { rows: convRows } = await tx.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE', [conversationId, ownerId]);
      if (!convRows[0]) throw notFound('Conversation not found');
      assertConversationNotArchived(mapConversation(convRows[0]));
      const res = await tx.query(
        'DELETE FROM conversation_attachments WHERE id=$1 AND conversation_id=$2 AND owner_id=$3',
        [attachmentId, conversationId, ownerId],
      );
      if ((res.rowCount ?? 0) === 0) throw notFound('Attachment not found');
      await tx.query('COMMIT');
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      tx.release();
    }
  }
  async regenerateRequest(args: { conversationId: string; ownerId: string; requestId: string; correlationId: string }): Promise<{ request: RequestRecord; operation: OperationRecord }> {
    requireUuid(args.conversationId, 'conversationId');
    requireUuid(args.requestId, 'requestId');
    const connect = (this.pool as unknown as { connect?: () => Promise<{ query: (s: string, p?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }>; release: () => void }> }).connect;
    if (typeof connect !== 'function') throw validationError('Transactional regeneration requires a pooled PostgreSQL connection');
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      const owned = await tx.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE', [args.conversationId, args.ownerId]);
      if (!owned.rows[0]) throw notFound('Conversation not found');
      assertConversationNotArchived(mapConversation(owned.rows[0]));
      const latestRes = await tx.query('SELECT * FROM requests WHERE conversation_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1', [args.conversationId]);
      const latest = latestRes.rows[0];
      if (!latest || str(latest.id) !== args.requestId) {
        throw conflict('Only the latest request in a conversation can be regenerated');
      }
      const draftRes = await tx.query('SELECT id FROM decision_drafts WHERE request_id=$1 LIMIT 1', [args.requestId]);
      if (draftRes.rows[0]) {
        throw conflict('Cannot regenerate a response linked to a Decision Draft');
      }
      await tx.query('DELETE FROM responses WHERE request_id=$1', [args.requestId]);
      await tx.query('UPDATE requests SET citations=$2 WHERE id=$1', [args.requestId, JSON.stringify([])]);
      const opKey = `regenerate:${args.requestId}:${randomUUID()}`;
      const existingOp = await tx.query('SELECT * FROM operations WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1', [args.requestId]);
      let op: OperationRecord;
      if (existingOp.rows[0]) {
        const opId = str(existingOp.rows[0].id);
        await tx.query("UPDATE operations SET status='queued', error_category=NULL, response_id=NULL, updated_at=now() WHERE id=$1", [opId]);
        op = { id: opId, ownerId: args.ownerId, conversationId: args.conversationId, requestId: args.requestId, status: 'queued', operationKey: opKey };
      } else {
        const opId = randomUUID();
        await tx.query("INSERT INTO operations (id, owner_id, conversation_id, request_id, status) VALUES ($1,$2,$3,$4,'queued')", [opId, args.ownerId, args.conversationId, args.requestId]);
        op = { id: opId, ownerId: args.ownerId, conversationId: args.conversationId, requestId: args.requestId, status: 'queued', operationKey: opKey };
      }
      await tx.query(
        'INSERT INTO worker_jobs (id, operation_key, kind, payload, status, attempt_token, claimed_by, lease_expires_at, attempts, max_attempts, available_at, correlation_id) VALUES ($1,$2,$3,$4,$5,NULL,NULL,NULL,0,3,NULL,$6)',
        [randomUUID(), opKey, 'answer-request', JSON.stringify({ conversationId: args.conversationId, requestId: args.requestId, operationId: op.id }), 'pending', args.correlationId],
      );
      await tx.query('COMMIT');
      return { request: mapRequest(latest), operation: op };
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      tx.release();
    }
  }
  async branchConversation(args: {
    sourceConversationId: string;
    ownerId: string;
    fromRequestId: string;
    mode: 'inclusive' | 'before';
    title?: string;
    readableResponses: Map<string, { text: string; citations: unknown[]; webSources: WebSourceRecord[]; contentClasses?: string[] }>;
    compactionId?: string | null;
  }): Promise<Conversation> {
    requireUuid(args.sourceConversationId, 'conversationId');
    requireUuid(args.fromRequestId, 'fromRequestId');
    const connect = (this.pool as unknown as { connect?: () => Promise<{ query: (s: string, p?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }>; release: () => void }> }).connect;
    if (typeof connect !== 'function') throw validationError('Transactional branching requires a pooled PostgreSQL connection');
    const tx = await connect.call(this.pool);
    try {
      await tx.query('BEGIN');
      const parentRes = await tx.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2 FOR UPDATE', [args.sourceConversationId, args.ownerId]);
      const parent = parentRes.rows[0];
      if (!parent) throw notFound('Conversation not found');
      const reqRes = await tx.query('SELECT * FROM requests WHERE conversation_id=$1 ORDER BY created_at ASC, id ASC', [parent.id]);
      const idx = reqRes.rows.findIndex((r) => r.id === args.fromRequestId);
      if (idx < 0) throw notFound('Request not found');
      const copiedRequests = args.mode === 'before' ? reqRes.rows.slice(0, idx) : reqRes.rows.slice(0, idx + 1);
      const existingRes = await tx.query('SELECT title FROM conversations WHERE owner_id=$1', [args.ownerId]);
      const title = defaultBranchTitle(str(parent.title), args.title, existingRes.rows.map((r) => str(r.title)));
      const newConvId = randomUUID();
      const insertedConv = await tx.query(
        'INSERT INTO conversations (id, owner_id, title, group_id, parent_conversation_id, branched_from_request_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
        [newConvId, args.ownerId, title, typeof parent.group_id === 'string' && parent.group_id ? parent.group_id : null, parent.id, args.fromRequestId],
      );
      const reqIdMap = new Map<string, string>();
      if (copiedRequests.length > 0) {
        const copiedIds = copiedRequests.map((r) => str(r.id));
        const respRes = await tx.query('SELECT * FROM responses WHERE request_id = ANY($1::text[])', [copiedIds]);
        const respByReq = new Map<string, Row>();
        for (const row of respRes.rows) respByReq.set(str(row.request_id), row);
        for (const orig of copiedRequests) {
          const origId = str(orig.id);
          const origResp = respByReq.get(origId);
          const filtered = origResp ? args.readableResponses.get(str(origResp.id)) : undefined;
          const newReqId = randomUUID();
          reqIdMap.set(origId, newReqId);
          await tx.query(
            'INSERT INTO requests (id, conversation_id, idempotency_key, text, citations, web_search, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
            [newReqId, newConvId, `branch:${randomUUID()}`, str(orig.text), JSON.stringify(filtered ? citationDocumentIds(filtered.citations) : []), orig.web_search === true, orig.created_at],
          );
          if (origResp && filtered) {
            const newRespId = randomUUID();
            await tx.query(
              'INSERT INTO responses (id, request_id, conversation_id, text, serving_model, citations, web_sources, content_classes, degraded, serving_tier, whitelist_revision, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
              [newRespId, newReqId, newConvId, filtered.text, str(origResp.serving_model), JSON.stringify(filtered.citations), JSON.stringify(filtered.webSources), JSON.stringify(filtered.contentClasses ?? (Array.isArray(origResp.content_classes) ? origResp.content_classes : [])), origResp.degraded === true, origResp.serving_tier ?? null, origResp.whitelist_revision ?? null, origResp.created_at],
            );
            await tx.query(
              "INSERT INTO operations (id, owner_id, conversation_id, request_id, status, response_id) VALUES ($1,$2,$3,$4,'completed',$5)",
              [randomUUID(), args.ownerId, newConvId, newReqId, newRespId],
            );
          }
        }
      }
      const attRes = await tx.query('SELECT filename, mime_type, byte_size, classification, text_content FROM conversation_attachments WHERE conversation_id=$1 AND owner_id=$2 ORDER BY created_at ASC, id ASC', [parent.id, args.ownerId]);
      for (const att of attRes.rows) {
        await tx.query(
          'INSERT INTO conversation_attachments (id, conversation_id, owner_id, filename, mime_type, byte_size, classification, text_content) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [randomUUID(), newConvId, args.ownerId, str(att.filename), str(att.mime_type), Number(att.byte_size), str(att.classification), str(att.text_content)],
        );
      }
      if (args.compactionId) {
        const compRes = await tx.query('SELECT * FROM conversation_compactions WHERE id=$1 AND conversation_id=$2 AND owner_id=$3', [args.compactionId, parent.id, args.ownerId]);
        const origComp = compRes.rows[0];
        const mappedThrough = origComp ? reqIdMap.get(str(origComp.through_request_id)) : undefined;
        if (origComp && mappedThrough) {
          await tx.query(
            'INSERT INTO conversation_compactions (id, conversation_id, owner_id, through_request_id, summary_text, serving_model, source_document_ids, content_classes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
            [randomUUID(), newConvId, args.ownerId, mappedThrough, str(origComp.summary_text), str(origComp.serving_model), JSON.stringify(Array.isArray(origComp.source_document_ids) ? origComp.source_document_ids : []), JSON.stringify(Array.isArray(origComp.content_classes) ? origComp.content_classes : [])],
          );
        }
      }
      await tx.query('COMMIT');
      return mapConversation(insertedConv.rows[0]!);
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      tx.release();
    }
  }
}
// Enqueue a request for async answering; returns the operation id.
export async function enqueueRequest(store: ConversationStore, jobs: JobStore, args: { conversationId: string; ownerId: string; requestId: string; idempotencyKey: string; correlationId: string }): Promise<OperationRecord> {
  const key = `answer:${args.conversationId}:${args.idempotencyKey}`;
  const existing = await jobs.findByOperationKey(key);
  if (existing) {
    const prev = await store.getOperationById(existing.payload.operationId as string);
    if (prev) return prev;
  }
  const op: OperationRecord = { id: randomUUID(), ownerId: args.ownerId, conversationId: args.conversationId, requestId: args.requestId, status: 'queued' };
  await store.createOperation(op);
  await enqueueJob(jobs, 'answer-request', key, { operationId: op.id, conversationId: args.conversationId, requestId: args.requestId }, args.correlationId);
  return op;
}
export function assertOwner(resourceOwnerId: string, accountId: string): void { if (resourceOwnerId !== accountId) throw conflict('Owner mismatch'); }
