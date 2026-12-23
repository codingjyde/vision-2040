// T021: trusted-head reconciliation state machine. Untrusted or older
// events are ignored (idempotent replay cannot restore deleted/changed
// content); moves keep document identity; deletions remove entries;
// extraction failure marks the document unavailable, never stale-ok.
// Trust comes only from GitReadBoundary verified-head resolution injected
// as `headResolver`; without a resolver nothing is indexed.
import { GenerationStore, type IndexGeneration, type IndexedDocument } from '../retrieval/generations.js';
import { chunkBlocks, type Chunk } from '../retrieval/chunk.js';
import type { ExtractionResult } from '../retrieval/extract-markdown.js';
import { EMBEDDING_PROFILE } from '../agents/embedding-profile.js';
import { validateRecord, isIndexEligible } from '../repository-service/document-metadata.js';

export interface SnapshotFile { path: string; blob: string; record: Record<string, unknown>; extract: () => Promise<ExtractionResult>; }
export interface CommitEvent { commit: string; sequence: number; trusted: boolean; files: SnapshotFile[]; }
export type HeadResolver = (commit: string) => Promise<boolean>;
export interface ReconcileOptions {
  store?: GenerationStore;
  headResolver?: HeadResolver;
  accessClasses?: string[];
  /** When set (production: PgGenerationStore.publishGeneration), publish
   *  atomically instead of the in-memory store. Publish failure throws
   *  and the job fails; publishedSequence is not advanced. */
  publisher?: (gen: IndexGeneration) => Promise<void>;
}
export class ReconcileState {
  private publishedSequence = 0; private manifest = new Map<string, IndexedDocument>();
  private readonly headResolver: HeadResolver | undefined;
  private readonly accessClasses: string[];
  private readonly publisher: ((gen: IndexGeneration) => Promise<void>) | undefined;
  constructor(private readonly store = new GenerationStore(), opts: ReconcileOptions = {}) {
    this.headResolver = opts.headResolver ?? (opts as { headResolver?: HeadResolver }).headResolver;
    this.accessClasses = opts.accessClasses ?? ['team', 'workstream', 'restricted'];
    this.publisher = opts.publisher;
  }
  async apply(event: CommitEvent): Promise<{ applied: boolean; reason?: string }> {
    if (!this.headResolver) return { applied: false, reason: 'head verification unavailable' };
    let verified = false;
    try { verified = await this.headResolver(event.commit); } catch { verified = false; }
    if (!verified) return { applied: false, reason: 'untrusted head' };
    if (event.sequence <= this.publishedSequence) return { applied: false, reason: 'stale or duplicate event' };
    const docs: IndexedDocument[] = []; const chunks: Chunk[] = [];
    for (const file of event.files) {
      let extraction: ExtractionResult; let extractionFailed = false;
      try { extraction = await file.extract(); } catch { extractionFailed = true; extraction = { blocks: [], status: 'unavailable', warnings: ['extraction failed'] }; }
      const record = extraction.record ?? file.record;
      if (!isIndexEligible(record)) continue;
      // Failed extraction still yields an unavailable marker (not stale-ok),
      // gated on eligibility alone; successful extractions need full validity.
      if (!extractionFailed && validateRecord(record, { accessClasses: this.accessClasses }).length) continue;
      const state: IndexedDocument['state'] = extraction.status === 'ok' ? 'ok' : extraction.status;
      const doc: IndexedDocument = {
        id: String(record.id), path: file.path, blob: file.blob, commit: event.commit,
        version: typeof record.version === 'string' ? record.version : null, status: typeof record.status === 'string' ? record.status : null,
        classification: typeof record.classification === 'string' ? record.classification : null,
        workstream: typeof record.workstream === 'string' ? record.workstream : null,
        retrieval: String(record.retrieval), kind: String(record.kind), title: String(record.title ?? record.id), state,
      };
      docs.push(doc);
      if (extraction.blocks.length) chunks.push(...chunkBlocks(doc.id, file.blob, doc.title, EMBEDDING_PROFILE.extractorRevision, extraction.blocks, extraction.status === 'unavailable' ? 'partial' : extraction.status));
    }
    if (this.publisher) {
      const gen: IndexGeneration = { id: `gen-${event.sequence}`, head: event.commit, headSequence: event.sequence, verified: false, profile: EMBEDDING_PROFILE, documents: new Map(docs.map((d) => [d.id, d])), chunks, activatedAt: '' };
      await this.publisher(gen); // throws on failure: job fails, sequence not advanced
      this.manifest = new Map(docs.map((d) => [d.id, d]));
      this.publishedSequence = event.sequence;
      this.store.build(gen.id, event.commit, event.sequence, docs, chunks);
      try { this.store.activate(gen.id, event.commit); } catch { /* in-memory mirror is best-effort when Pg publish succeeded */ }
      return { applied: true };
    }
    // Deletions/supersessions: any previously indexed id absent now is dropped.
    this.manifest = new Map(docs.map((d) => [d.id, d]));
    this.publishedSequence = event.sequence;
    const gen = this.store.build(`gen-${event.sequence}`, event.commit, event.sequence, docs, chunks);
    this.store.activate(gen.id, event.commit);
    return { applied: true };
  }
  current(): IndexGenerationSafe { return { sequence: this.publishedSequence, manifest: new Map(this.manifest), active: this.store.active() }; }
}
interface IndexGenerationSafe { sequence: number; manifest: Map<string, IndexedDocument>; active: ReturnType<GenerationStore['active']> }
// Idempotent worker job handler for reconcile events.
export async function handleReconcileJob(state: ReconcileState, event: CommitEvent): Promise<{ applied: boolean; reason?: string }> {
  return state.apply(event);
}
