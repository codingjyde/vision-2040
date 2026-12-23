// T025: access-filtered lexical + exact vector search. Access is checked
// BEFORE ranking, before rehydration and before citation publication.
// The authorised subset is materialised first; ranking never sees denied docs.
import { compileAbility, asSubject, type AccessPolicy, type ServerBinding } from '../repository-service/authorisation.js';
import type { IndexedDocument, IndexGeneration } from './generations.js';
import type { Chunk } from './chunk.js';

export interface SearchHit { chunk: Chunk; document: IndexedDocument; score: number; citation: { documentId: string; title: string; status: string | null; version: string | null; locator: string } }
export interface SearchOptions {
  binding: ServerBinding; policy: AccessPolicy; allowDraft?: boolean; approvedOnly?: boolean;
  embeddings?: Map<string, number[]>; queryEmbedding?: number[]; recheck?: (doc: IndexedDocument) => boolean | Promise<boolean>;
}
export function canRead(policy: AccessPolicy, binding: ServerBinding, doc: IndexedDocument): boolean {
  try {
    const ability = compileAbility(policy, binding);
    return ability.can('read', asSubject({ classification: doc.classification ?? '', workstream: doc.workstream, path: doc.path }));
  } catch { return false; }
}
const terms = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
function lexicalScore(query: string, chunk: Chunk): number {
  const q = terms(query); let score = 0;
  for (const t of q) if (chunk.text.toLowerCase().includes(t)) score += 1;
  for (const id of query.match(/\bWS0[1-9]\b|\bv?\d+\.\d+\.\d+\b|\b\d{3,}\b/g) ?? []) if (chunk.text.includes(id)) score += 3;
  return score;
}
function cosine(a: number[], b: number[]): number { const d = Math.hypot(...a) * Math.hypot(...b); return d ? a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0) / d : 0; }
const rrf = (rank: number) => 1 / (60 + rank + 1);

export async function searchIndex(gen: IndexGeneration, query: string, opts: SearchOptions): Promise<{ hits: SearchHit[]; degraded: boolean }> {
  if (!gen.verified) return { hits: [], degraded: true };
  const authorised = new Set([...gen.documents.values()].filter((d) =>
    d.state !== 'unavailable' && d.retrieval !== 'excluded' && canRead(opts.policy, opts.binding, d) &&
    (opts.approvedOnly ? d.status === 'Approved' || d.status === 'Released' : opts.allowDraft || d.status === 'Approved' || d.status === 'Released')).map((d) => d.id));
  const pool = gen.chunks.filter((c) => authorised.has(c.documentId));
  const lex = pool.map((c) => ({ chunk: c, score: lexicalScore(query, c) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id)).slice(0, 20);
  const vec = opts.queryEmbedding && opts.embeddings ? pool.map((c) => ({ chunk: c, score: cosine(opts.queryEmbedding!, opts.embeddings!.get(c.id) ?? []) })).filter((x) => x.score > 0.05).sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id)).slice(0, 20) : [];
  const fused = new Map<string, number>();
  lex.forEach((x, i) => fused.set(x.chunk.id, (fused.get(x.chunk.id) ?? 0) + rrf(i)));
  vec.forEach((x, i) => fused.set(x.chunk.id, (fused.get(x.chunk.id) ?? 0) + rrf(i)));
  const degraded = Boolean(opts.queryEmbedding) && vec.length === 0;
  const byId = new Map(gen.chunks.map((c) => [c.id, c]));
  const hits: SearchHit[] = []; const perDoc = new Map<string, number>();
  for (const [id, score] of [...fused.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    if (hits.length >= 6) break;
    const chunk = byId.get(id)!; const doc = gen.documents.get(chunk.documentId)!;
    if ((perDoc.get(doc.id) ?? 0) >= 2) continue;
    if (opts.recheck && !(await opts.recheck(doc))) continue; // rehydration / publication gate
    perDoc.set(doc.id, (perDoc.get(doc.id) ?? 0) + 1);
    hits.push({ chunk, document: doc, score, citation: { documentId: doc.id, title: doc.title, status: doc.status, version: doc.version, locator: chunk.locator } });
  }
  return { hits, degraded };
}
