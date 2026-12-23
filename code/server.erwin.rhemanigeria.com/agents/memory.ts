// T026: governed memory. In-memory store for fixtures; PgMemoryStore is a
// gated sketch (SQL against migration 005 tables) used only with a real pool.
// History is filtered against current permissions before any model call.
import type { AccessPolicy, ServerBinding } from '../repository-service/authorisation.js';
import { canRead } from '../retrieval/search.js';

export interface MemoryMessage { id: string; conversationId: string; ownerId: string; role: string; text: string; modelId: string | null; citations: { documentId: string; version: string | null; locator: string }[]; createdAt: string }
export interface MemoryStore {
  append(msg: MemoryMessage): Promise<void>;
  history(conversationId: string): Promise<MemoryMessage[]>;
  deleteConversation(conversationId: string): Promise<void>;
}
export class InMemoryMemoryStore implements MemoryStore {
  private msgs = new Map<string, MemoryMessage[]>();
  async append(m: MemoryMessage) { const list = this.msgs.get(m.conversationId) ?? []; list.push(m); this.msgs.set(m.conversationId, list); }
  async history(id: string) { return [...(this.msgs.get(id) ?? [])]; }
  async deleteConversation(id: string) { this.msgs.delete(id); }
}
// PG-gated sketch: only used when a pool is injected (TEST_DATABASE_URL).
export class PgMemoryStore implements MemoryStore {
  constructor(private readonly pool: { query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }> }) {}
  async append(m: MemoryMessage) { await this.pool.query('INSERT INTO messages (id, conversation_id, owner_id, role, text, model_id, citations, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING', [m.id, m.conversationId, m.ownerId, m.role, m.text, m.modelId, JSON.stringify(m.citations), m.createdAt]); }
  async history(id: string) { const { rows } = await this.pool.query('SELECT * FROM messages WHERE conversation_id=$1 ORDER BY created_at', [id]); return rows as unknown as MemoryMessage[]; }
  async deleteConversation(id: string) { await this.pool.query('DELETE FROM messages WHERE conversation_id=$1', [id]); }
}
// Drop any stored message whose citations are no longer readable, and any
// message for a different owner. Fails closed on unresolvable documents.
export function filterHistory(history: MemoryMessage[], opts: { ownerId: string; policy: AccessPolicy; binding: ServerBinding; resolveDoc: (id: string) => { id: string; path: string; classification: string | null; workstream: string | null } | null }): MemoryMessage[] {
  return history.filter((m) => m.ownerId === opts.ownerId && m.citations.every((c) => { const d = opts.resolveDoc(c.documentId); return d && canRead(opts.policy, opts.binding, d as never); }));
}
