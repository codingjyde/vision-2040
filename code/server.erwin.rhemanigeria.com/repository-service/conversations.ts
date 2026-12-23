// T027: private conversation ownership, Request IDs, Responses, operations.
// Owner-only access; idempotency by (conversation, key). PG store is a gated
// sketch over migration 005; InMemoryConversationStore serves fixtures/tests.
import { randomUUID } from 'node:crypto';
import { notFound, conflict } from '../common/errors.js';
import type { JobStore } from '../worker/jobs.js';
import { enqueueJob } from '../worker/jobs.js';

export interface Conversation { id: string; ownerId: string; title: string; createdAt: string }
export interface RequestRecord { id: string; conversationId: string; idempotencyKey: string; text: string; createdAt: string }
export interface ResponseRecord { id: string; requestId: string; conversationId: string; text: string; servingModel: string; citations: unknown[]; degraded: boolean; createdAt: string }
export interface OperationRecord { id: string; ownerId: string; conversationId: string; requestId: string; status: 'queued' | 'running' | 'completed' | 'failed'; errorCategory?: string; responseId?: string }
export interface ConversationStore {
  create(ownerId: string, title: string): Promise<Conversation>;
  getOwned(id: string, ownerId: string): Promise<Conversation>;
  createRequest(conversationId: string, ownerId: string, idempotencyKey: string, text: string): Promise<{ request: RequestRecord; replay: boolean }>;
  getRequestById(requestId: string): Promise<RequestRecord | null>;
  listOwned(ownerId: string): Promise<Conversation[]>;
  recordResponse(r: ResponseRecord): Promise<void>;
  responseForRequest(requestId: string): Promise<ResponseRecord | null>;
  createOperation(o: OperationRecord): Promise<void>;
  getOperation(id: string, ownerId: string): Promise<OperationRecord>;
  getOperationById(id: string): Promise<OperationRecord | null>;
  operationForRequest?(requestId: string): Promise<OperationRecord | null>;
  updateOperation(id: string, patch: Partial<OperationRecord>): Promise<void>;
  listResponses(conversationId: string, ownerId: string): Promise<ResponseRecord[]>;
  deleteConversation(id: string, ownerId: string): Promise<void>;
}
export class InMemoryConversationStore implements ConversationStore {
  conversations = new Map<string, Conversation>();
  requests = new Map<string, RequestRecord>();
  responses = new Map<string, ResponseRecord>();
  operations = new Map<string, OperationRecord>();
  async create(ownerId: string, title: string): Promise<Conversation> { const c: Conversation = { id: randomUUID(), ownerId, title, createdAt: new Date().toISOString() }; this.conversations.set(c.id, c); return c; }
  async getOwned(id: string, ownerId: string): Promise<Conversation> { const c = this.conversations.get(id); if (!c || c.ownerId !== ownerId) throw notFound('Conversation not found'); return c; }
  async createRequest(conversationId: string, ownerId: string, idempotencyKey: string, text: string) {
    await this.getOwned(conversationId, ownerId);
    for (const r of this.requests.values()) if (r.conversationId === conversationId && r.idempotencyKey === idempotencyKey) return { request: r, replay: true };
    const req: RequestRecord = { id: randomUUID(), conversationId, idempotencyKey, text, createdAt: new Date().toISOString() };
    this.requests.set(req.id, req); return { request: req, replay: false };
  }
  async getRequestById(requestId: string) { return this.requests.get(requestId) ?? null; }
  async listOwned(ownerId: string) { return [...this.conversations.values()].filter((c) => c.ownerId === ownerId); }
  async recordResponse(r: ResponseRecord) { this.responses.set(r.id, r); }
  async responseForRequest(requestId: string) { return [...this.responses.values()].find((r) => r.requestId === requestId) ?? null; }
  async createOperation(o: OperationRecord) { this.operations.set(o.id, o); }
  async getOperation(id: string, ownerId: string) { const o = this.operations.get(id); if (!o || o.ownerId !== ownerId) throw notFound('Operation not found'); return o; }
  async getOperationById(id: string) { return this.operations.get(id) ?? null; }
  async operationForRequest(requestId: string) { return [...this.operations.values()].find((o) => o.requestId === requestId) ?? null; }
  async updateOperation(id: string, patch: Partial<OperationRecord>) { const o = this.operations.get(id); if (!o) throw notFound('Operation not found'); Object.assign(o, patch); }
  async listResponses(conversationId: string, ownerId: string) { await this.getOwned(conversationId, ownerId); return [...this.responses.values()].filter((r) => r.conversationId === conversationId); }
  async deleteConversation(id: string, ownerId: string) {
    await this.getOwned(id, ownerId);
    this.conversations.delete(id);
    for (const [k, r] of this.requests) if (r.conversationId === id) this.requests.delete(k);
    for (const [k, r] of this.responses) if (r.conversationId === id) this.responses.delete(k);
    for (const [k, o] of this.operations) if (o.conversationId === id) this.operations.delete(k);
  }
}
// PG-gated sketch (migration 005). Used only with a real pool.
type Row = Record<string, unknown>;
const ts = (v: unknown): string => v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '';
const str = (v: unknown): string => typeof v === 'string' ? v : '';
const mapConversation = (r: Row): Conversation => ({ id: str(r.id), ownerId: str(r.owner_id), title: str(r.title), createdAt: ts(r.created_at) });
const mapRequest = (r: Row): RequestRecord => ({ id: str(r.id), conversationId: str(r.conversation_id), idempotencyKey: str(r.idempotency_key), text: str(r.text), createdAt: ts(r.created_at) });
const mapResponse = (r: Row): ResponseRecord => ({ id: str(r.id), requestId: str(r.request_id), conversationId: str(r.conversation_id), text: str(r.text), servingModel: str(r.serving_model), citations: Array.isArray(r.citations) ? r.citations : [], degraded: r.degraded === true, createdAt: ts(r.created_at) });
const mapOperation = (r: Row): OperationRecord => {
  const op: OperationRecord = { id: str(r.id), ownerId: str(r.owner_id), conversationId: str(r.conversation_id), requestId: str(r.request_id), status: (r.status as OperationRecord['status']) ?? 'queued' };
  if (typeof r.error_category === 'string' && r.error_category) op.errorCategory = r.error_category;
  if (typeof r.response_id === 'string' && r.response_id) op.responseId = r.response_id;
  return op;
};
export class PgConversationStore implements ConversationStore {
  constructor(private readonly pool: { query(sql: string, params?: unknown[]): Promise<{ rows: Row[]; rowCount?: number | null }> }) {}
  async create(ownerId: string, title: string) { const id = randomUUID(); await this.pool.query('INSERT INTO conversations (id, owner_id, title) VALUES ($1,$2,$3)', [id, ownerId, title]); return { id, ownerId, title, createdAt: new Date().toISOString() }; }
  async getOwned(id: string, ownerId: string): Promise<Conversation> { const { rows } = await this.pool.query('SELECT * FROM conversations WHERE id=$1 AND owner_id=$2', [id, ownerId]); if (!rows[0]) throw notFound('Conversation not found'); return mapConversation(rows[0]); }
  async createRequest(conversationId: string, ownerId: string, idempotencyKey: string, text: string) {
    await this.getOwned(conversationId, ownerId);
    const { rows } = await this.pool.query('SELECT * FROM requests WHERE conversation_id=$1 AND idempotency_key=$2', [conversationId, idempotencyKey]);
    if (rows[0]) return { request: mapRequest(rows[0]), replay: true };
    const request: RequestRecord = { id: randomUUID(), conversationId, idempotencyKey, text, createdAt: new Date().toISOString() };
    try {
      await this.pool.query('INSERT INTO requests (id, conversation_id, idempotency_key, text) VALUES ($1,$2,$3,$4)', [request.id, conversationId, idempotencyKey, text]);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        const again = await this.pool.query('SELECT * FROM requests WHERE conversation_id=$1 AND idempotency_key=$2', [conversationId, idempotencyKey]);
        if (again.rows[0]) return { request: mapRequest(again.rows[0]), replay: true };
      }
      throw e;
    }
    return { request, replay: false };
  }
  async getRequestById(requestId: string) { const { rows } = await this.pool.query('SELECT * FROM requests WHERE id=$1', [requestId]); return rows[0] ? mapRequest(rows[0]) : null; }
  async listOwned(ownerId: string) { const { rows } = await this.pool.query('SELECT * FROM conversations WHERE owner_id=$1 ORDER BY created_at', [ownerId]); return rows.map(mapConversation); }
  async recordResponse(r: ResponseRecord) { await this.pool.query('INSERT INTO responses (id, request_id, conversation_id, text, serving_model, citations, degraded) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING', [r.id, r.requestId, r.conversationId, r.text, r.servingModel, JSON.stringify(r.citations), r.degraded]); }
  async responseForRequest(requestId: string) { const { rows } = await this.pool.query('SELECT * FROM responses WHERE request_id=$1', [requestId]); return rows[0] ? mapResponse(rows[0]) : null; }
  async createOperation(o: OperationRecord) { await this.pool.query('INSERT INTO operations (id, owner_id, conversation_id, request_id, status) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING', [o.id, o.ownerId, o.conversationId, o.requestId, o.status]); }
  async getOperation(id: string, ownerId: string): Promise<OperationRecord> { const { rows } = await this.pool.query('SELECT * FROM operations WHERE id=$1 AND owner_id=$2', [id, ownerId]); if (!rows[0]) throw notFound('Operation not found'); return mapOperation(rows[0]); }
  async getOperationById(id: string): Promise<OperationRecord | null> { const { rows } = await this.pool.query('SELECT * FROM operations WHERE id=$1', [id]); return rows[0] ? mapOperation(rows[0]) : null; }
  async operationForRequest(requestId: string): Promise<OperationRecord | null> { const { rows } = await this.pool.query('SELECT * FROM operations WHERE request_id=$1', [requestId]); return rows[0] ? mapOperation(rows[0]) : null; }
  async updateOperation(id: string, patch: Partial<OperationRecord>) { await this.pool.query('UPDATE operations SET status=$2, error_category=$3, response_id=COALESCE($4, response_id), updated_at=now() WHERE id=$1', [id, patch.status ?? 'queued', patch.errorCategory ?? null, patch.responseId ?? null]); }
  async listResponses(conversationId: string, ownerId: string) { await this.getOwned(conversationId, ownerId); const { rows } = await this.pool.query('SELECT * FROM responses WHERE conversation_id=$1 ORDER BY created_at', [conversationId]); return rows.map(mapResponse); }
  async deleteConversation(id: string, ownerId: string) { await this.getOwned(id, ownerId); await this.pool.query('DELETE FROM conversations WHERE id=$1', [id]); }
}
// Enqueue a request for async answering; returns the operation id.
export async function enqueueRequest(store: ConversationStore, jobs: JobStore, args: { conversationId: string; ownerId: string; requestId: string; idempotencyKey: string; correlationId: string; text?: string }): Promise<OperationRecord> {
  const key = `answer:${args.conversationId}:${args.idempotencyKey}`;
  const existing = await jobs.findByOperationKey(key);
  if (existing) {
    const prev = await store.getOperationById(existing.payload.operationId as string);
    if (prev) return prev;
  }
  const op: OperationRecord = { id: randomUUID(), ownerId: args.ownerId, conversationId: args.conversationId, requestId: args.requestId, status: 'queued' };
  await store.createOperation(op);
  await enqueueJob(jobs, 'answer-request', key, { operationId: op.id, conversationId: args.conversationId, requestId: args.requestId, text: args.text ?? '' }, args.correlationId);
  return op;
}
export function assertOwner(resourceOwnerId: string, accountId: string): void { if (resourceOwnerId !== accountId) throw conflict('Owner mismatch'); }
