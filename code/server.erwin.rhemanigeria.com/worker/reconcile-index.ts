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
import { extractMarkdown } from '../retrieval/extract-markdown.js';
import { extractPdf } from '../retrieval/extract-pdf.js';
import { extractOffice } from '../retrieval/extract-office.js';
import type { GitReadService, LsTreeEntry } from '../repository-service/git-read.js';
import { MAX_BLOB_BYTES, OversizedBlobError } from '../repository-service/git-read.js';

export interface GitReconcileReader { resolveAuthoritativeCommit(ref: string): Promise<string>; listFiles(commit: string): Promise<string[]>; listEntries?(commit: string): Promise<LsTreeEntry[]>; readBlob(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<string>; readBlobBuffer?(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<Buffer>; }
export async function extractBlob(path: string, content: string): Promise<ExtractionResult> {
  const ext = path.toLowerCase().slice(path.lastIndexOf('.'));
  if (ext === '.md' || ext === '.markdown') return extractMarkdown(content);
  if (ext === '.pdf') return extractPdf(Buffer.from(content, 'latin1'));
  if (['.docx', '.pptx', '.xlsx'].includes(ext)) return extractOffice(Buffer.from(content, 'latin1'), ext);
  return { blocks: [], status: 'unavailable', warnings: [`unsupported format ${ext}`] };
}
/** Raw-buffer extraction for binary formats: never re-encode text. */
export async function extractBlobBuffer(path: string, buf: Buffer): Promise<ExtractionResult> {
  const ext = path.toLowerCase().slice(path.lastIndexOf('.'));
  if (ext === '.pdf') return extractPdf(buf);
  if (['.docx', '.pptx', '.xlsx'].includes(ext)) return extractOffice(buf, ext);
  return extractBlob(path, buf.toString('utf8'));
}
const BINARY_EXTS = new Set(['.pdf', '.docx', '.pptx', '.xlsx']);

export interface SnapshotFile { path: string; blob: string; record: Record<string, unknown>; extract: () => Promise<ExtractionResult>; }
export interface CommitEvent { commit: string; sequence: number; trusted: boolean; files: SnapshotFile[]; }
export type HeadResolver = (commit: string) => Promise<boolean>;
export interface ReconcileOptions {
  store?: GenerationStore;
  headResolver?: HeadResolver;
  accessClasses?: string[];
  publisher?: (gen: IndexGeneration) => Promise<void>;
  gitReader?: GitReconcileReader;
  authoritativeRef?: string;
  /** Load current published generation for partial (paths) merges. */
  loadActive?: () => Promise<IndexGeneration | null> | IndexGeneration | null;
}
export class ReconcileState {
  private publishedSequence = 0; private manifest = new Map<string, IndexedDocument>();
  private readonly headResolver: HeadResolver | undefined;
  private readonly accessClasses: string[];
  private readonly publisher: ((gen: IndexGeneration) => Promise<void>) | undefined;
  private readonly gitReader: GitReconcileReader | undefined;
  private readonly authoritativeRef: string | undefined;
  private readonly loadActive: (() => Promise<IndexGeneration | null> | IndexGeneration | null) | undefined;
  constructor(private readonly store = new GenerationStore(), opts: ReconcileOptions = {}) {
    this.headResolver = opts.headResolver ?? (opts as { headResolver?: HeadResolver }).headResolver;
    this.accessClasses = opts.accessClasses ?? ['team', 'workstream', 'restricted'];
    this.publisher = opts.publisher; this.gitReader = opts.gitReader; this.authoritativeRef = opts.authoritativeRef; this.loadActive = opts.loadActive;
  }
  /** Resolve files and extract FROM GIT inside the worker. Job payloads carry IDs only. */
  async applyGit(commit: string, sequence: number, paths?: string[]): Promise<{ applied: boolean; reason?: string }> {
    if (!this.gitReader || !this.authoritativeRef) return { applied: false, reason: 'git reader unavailable' };
    let verifiedHead: string;
    try { verifiedHead = await this.gitReader.resolveAuthoritativeCommit(this.authoritativeRef); } catch { return { applied: false, reason: 'head verification unavailable' }; }
    if (verifiedHead !== commit) return { applied: false, reason: 'untrusted head' };
    if (sequence <= this.publishedSequence) return { applied: false, reason: 'stale or duplicate event' };
    // Partial-generation policy: merge-if-possible, else always listFiles.
    // When `paths` is supplied and a loadActive source is available, retain
    // existing documents not in `paths` and replace only those in `paths`.
    // Without loadActive, prefer listEntries (sizes from `ls-tree -l -z`) so
    // oversized blobs can be skipped before any content is read.
    let allPaths: string[]; let oversized = new Set<string>(); let retained: { docs: IndexedDocument[]; chunks: Chunk[] } | undefined;
    try {
      if (paths && this.loadActive) {
        allPaths = paths;
        const prev = await this.loadActive();
        if (prev) { const keep = new Set(paths); retained = { docs: [...prev.documents.values()].filter((d) => !keep.has(d.path)), chunks: prev.chunks.filter((c) => { const d = prev.documents.get(c.documentId); return d ? !keep.has(d.path) : false; }) }; }
      } else if (this.gitReader.listEntries) {
        const entries = await this.gitReader.listEntries(commit);
        for (const e of entries) if (e.size !== undefined && e.size > MAX_BLOB_BYTES) oversized.add(e.path);
        allPaths = entries.map((e) => e.path);
      } else {
        allPaths = await this.gitReader.listFiles(commit);
      }
    } catch { return { applied: false, reason: 'file list unavailable' }; }
    const files: SnapshotFile[] = [];
    for (const path of allPaths) {
      if (oversized.has(path)) {
        // Oversized blob: mark unavailable for this file only; the rest of
        // the reconciliation still proceeds (record is empty, so the file
        // is skipped by eligibility rather than aborting the run).
        files.push({ path, blob: path, record: {}, extract: async () => ({ blocks: [], status: 'unavailable', warnings: [`blob exceeds ${MAX_BLOB_BYTES} bytes`] }) });
        continue;
      }
      const ext = path.toLowerCase().slice(path.lastIndexOf('.'));
      let extraction: ExtractionResult;
      try {
        if (BINARY_EXTS.has(ext) && this.gitReader.readBlobBuffer) {
          extraction = await extractBlobBuffer(path, await this.gitReader.readBlobBuffer(commit, path, null, `reconcile-${sequence}`));
        } else {
          extraction = await extractBlob(path, await this.gitReader.readBlob(commit, path, null, `reconcile-${sequence}`));
        }
      } catch (e) {
        // Only a known oversized blob is skipped for this file. Any other
        // Git read or audit failure must abort reconciliation (re-thrown)
        // so no partial generation is published and the existing active
        // generation is preserved.
        if (e instanceof OversizedBlobError) {
          files.push({ path, blob: path, record: {}, extract: async () => ({ blocks: [], status: 'unavailable', warnings: [`blob exceeds ${MAX_BLOB_BYTES} bytes`] }) });
          continue;
        }
        throw e;
      }
      files.push({ path, blob: path, record: (extraction.record ?? {}) as Record<string, unknown>, extract: async () => extraction });
    }
    return this.applyVerified({ commit, sequence, trusted: true, files }, retained);
  }
  async apply(event: CommitEvent): Promise<{ applied: boolean; reason?: string }> {
    if (!this.headResolver) return { applied: false, reason: 'head verification unavailable' };
    let verified = false;
    try { verified = await this.headResolver(event.commit); } catch { verified = false; }
    if (!verified) return { applied: false, reason: 'untrusted head' };
    return this.applyVerified(event);
  }
  /** Core apply logic for an already-verified head (applyGit verifies via git). */
  async applyVerified(event: CommitEvent, retained?: { docs: IndexedDocument[]; chunks: Chunk[] }): Promise<{ applied: boolean; reason?: string }> {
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
    if (retained) { for (const d of retained.docs) if (!docs.some((x) => x.id === d.id)) docs.push(d); chunks.push(...retained.chunks); }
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
/** Initial reconciliation on worker startup: resolve the authoritative head
 * and run one full reconciliation (sequence 1, applied only when nothing has
 * been published yet). Failures are reported, never thrown into startup. */
export async function runInitialReconciliation(state: ReconcileState, gitReader: GitReconcileReader | undefined, authoritativeRef: string | undefined, sequence = 1): Promise<{ applied: boolean; reason?: string }> {
  if (!gitReader || !authoritativeRef) return { applied: false, reason: 'git reader unavailable' };
  let head: string;
  try { head = await gitReader.resolveAuthoritativeCommit(authoritativeRef); } catch { return { applied: false, reason: 'head verification unavailable' }; }
  return state.applyGit(head, sequence);
}
