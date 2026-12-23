// T020: in-memory generation store (PG schema in migrations/004-index.ts).
// A generation is published only for a verified current head, atomically:
// build stages all records, activation swaps the active pointer once.
import { EMBEDDING_PROFILE } from '../agents/embedding-profile.js';
import type { Chunk } from './chunk.js';

export interface IndexedDocument {
  id: string; path: string; blob: string; commit: string; version: string | null;
  status: string | null; classification: string | null; workstream: string | null;
  retrieval: string; kind: string; title: string; state: 'ok' | 'partial' | 'unavailable' | 'vector_pending';
}
export interface IndexGeneration {
  id: string; head: string; headSequence: number; verified: boolean;
  profile: typeof EMBEDDING_PROFILE; documents: Map<string, IndexedDocument>;
  chunks: Chunk[]; activatedAt: string;
  embeddings?: Map<string, number[]>;
}
export class GenerationStore {
  private generations = new Map<string, IndexGeneration>();
  private activeId: string | null = null;
  build(id: string, head: string, headSequence: number, documents: IndexedDocument[], chunks: Chunk[], embeddings?: Map<string, number[]>): IndexGeneration {
    const gen: IndexGeneration = { id, head, headSequence, verified: false, profile: EMBEDDING_PROFILE, documents: new Map(documents.map((d) => [d.id, d])), chunks, activatedAt: '', ...(embeddings ? { embeddings } : {}) };
    this.generations.set(id, gen); return gen;
  }
  activate(id: string, verifiedHead: string): IndexGeneration {
    const gen = this.generations.get(id);
    if (!gen) throw new Error(`unknown generation ${id}`);
    if (!verifiedHead || gen.head !== verifiedHead) throw new Error('generation head not verified as current');
    const current = this.activeId ? this.generations.get(this.activeId) : undefined;
    if (current && gen.headSequence <= current.headSequence) throw new Error('stale generation cannot replace a newer one');
    gen.verified = true; gen.activatedAt = new Date().toISOString(); this.activeId = id;
    return gen;
  }
  active(): IndexGeneration | null { return this.activeId ? this.generations.get(this.activeId) ?? null : null; }
  get(id: string): IndexGeneration | undefined { return this.generations.get(id); }
}

// PG-backed active-generation loader (migration 004). Returns null when no
// verified generation exists; callers fail closed.
type Row = Record<string, unknown>;
const str = (v: unknown): string => typeof v === 'string' ? v : '';
const ts = (v: unknown): string => v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '';
const optStr = (v: unknown): string | null => typeof v === 'string' ? v : null;
const mapIndexedDocument = (r: Row): IndexedDocument => ({
  id: str(r.document_id), path: str(r.path), blob: str(r.blob), commit: str(r.commit),
  version: optStr(r.version), status: optStr(r.status), classification: optStr(r.classification), workstream: optStr(r.workstream),
  retrieval: str(r.retrieval), kind: str(r.kind), title: str(r.document_id),
  state: (r.state as IndexedDocument['state']) ?? 'ok',
});
const mapChunk = (r: Row): Chunk => ({
  id: str(r.chunk_id), documentId: str(r.document_id), ordinal: Number(r.ordinal),
  text: str(r.lexical_text), embeddingInput: str(r.lexical_text), locator: str(r.locator),
  heading: null, status: r.availability === 'ok' ? 'ok' : 'partial',
});
const parseEmbedding = (v: unknown): number[] | null => {
  if (Array.isArray(v) && v.every((n) => typeof n === 'number')) return v as number[];
  if (typeof v === 'string' && v.startsWith('[')) { try { const parsed: unknown = JSON.parse(v.replace(/'/g, '"')); return Array.isArray(parsed) ? parsed as number[] : null; } catch { return null; } }
  return null;
};
export class PgGenerationStore {
  constructor(private readonly pool: { query(sql: string, params?: unknown[]): Promise<{ rows: Row[]; rowCount?: number | null }>, connect?: () => Promise<{ query: (s: string, p?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }>; release: () => void }> }) {}
  /** Atomically insert generation + documents + chunks (with embeddings)
   *  and activate it (verified=true, activated_at=now). On any failure the
   *  transaction rolls back and the caller must fail the job. */
  async publishGeneration(gen: IndexGeneration): Promise<void> {
    const connect = this.pool.connect;
    const run = async (q: { query: (s: string, p?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }> }) => {
      await q.query('SELECT pg_advisory_xact_lock(727001)');
      const existing = await q.query('SELECT head_sequence FROM index_generations WHERE verified ORDER BY head_sequence DESC LIMIT 1');
      if (existing.rows[0] && Number(existing.rows[0].head_sequence) >= gen.headSequence) throw new Error('stale generation cannot replace a newer one');
      await q.query('INSERT INTO index_generations (id, head, head_sequence, profile_id, verified, activated_at) VALUES ($1,$2,$3,$4,true,now())', [gen.id, gen.head, gen.headSequence, gen.profile.model]);
      for (const d of gen.documents.values()) {
        await q.query('INSERT INTO indexed_documents (generation_id, document_id, path, blob, commit, version, status, classification, workstream, retrieval, kind, state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [gen.id, d.id, d.path, d.blob, d.commit, d.version, d.status, d.classification, d.workstream, d.retrieval, d.kind, d.state]);
      }
      for (const c of gen.chunks) {
        const emb = gen.embeddings?.get(c.id);
        await q.query('INSERT INTO chunks (generation_id, chunk_id, document_id, ordinal, locator, lexical_text, embedding, profile_id, availability) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [gen.id, c.id, c.documentId, c.ordinal, c.locator, c.embeddingInput, emb ? JSON.stringify(emb) : null, gen.profile.model, c.status]);
      }
    };
    if (typeof connect !== 'function') { await run(this.pool); return; }
    const tx = await connect.call(this.pool);
    try { await tx.query('BEGIN'); await run(tx); await tx.query('COMMIT'); } catch (e) { await tx.query('ROLLBACK').catch(() => undefined); throw e; } finally { tx.release(); }
  }
  async loadActive(): Promise<IndexGeneration | null> {
    const { rows } = await this.pool.query('SELECT * FROM index_generations WHERE verified ORDER BY head_sequence DESC LIMIT 1');
    const g = rows[0];
    if (!g) return null;
    const docs = await this.pool.query('SELECT * FROM indexed_documents WHERE generation_id=$1', [g.id]);
    const chunksRes = await this.pool.query('SELECT * FROM chunks WHERE generation_id=$1 ORDER BY chunk_id', [g.id]);
    const documents = new Map<string, IndexedDocument>();
    for (const r of docs.rows) documents.set(r.document_id as string, mapIndexedDocument(r));
    const chunks: Chunk[] = []; const embeddings = new Map<string, number[]>();
    for (const r of chunksRes.rows) {
      const chunk = mapChunk(r);
      chunks.push(chunk);
      const embedding = parseEmbedding(r.embedding);
      if (embedding) embeddings.set(chunk.id, embedding);
    }
    return { id: str(g.id), head: str(g.head), headSequence: Number(g.head_sequence), verified: true, profile: EMBEDDING_PROFILE, documents, chunks, activatedAt: ts(g.activated_at), ...(embeddings.size ? { embeddings } : {}) };
  }
}
