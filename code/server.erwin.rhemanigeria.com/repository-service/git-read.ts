// Private Git read boundary (T010). All Git access goes through the
// repository service. Resolve the authoritative ref first, then read blobs
// by commit. Source loads are audited. Injectable for tests.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { unavailable } from '../common/errors.js';
import type { AuditStore } from '../common/audit.js';
import { recordAudit } from '../common/audit.js';

export interface GitRunner { run(args: string[], cwd: string): Promise<{ stdout: string }>; runBuffer?(args: string[], cwd: string): Promise<{ stdout: Buffer }>; }
const execFileP = promisify(execFile);
export class LocalGitRunner implements GitRunner {
  async run(args: string[], cwd: string) {
    const { stdout } = await execFileP('git', args, { cwd, maxBuffer: 16 * 1024 * 1024 });
    return { stdout };
  }
  async runBuffer(args: string[], cwd: string) {
    const { stdout } = await execFileP('git', args, { cwd, maxBuffer: 16 * 1024 * 1024, encoding: 'buffer' });
    return { stdout: stdout as unknown as Buffer };
  }
}

export const MANAGED_CORPUS_PREFIXES = ['corpus/', 'docs/', 'specs/'] as const;
/** Blobs larger than this are never loaded into memory during reconciliation. */
export const MAX_BLOB_BYTES = 16 * 1024 * 1024;
/** Distinct from other Git/audit failures: only this error may be skipped per-file
 * during reconciliation; any other read failure must abort the run so the
 * existing active generation is preserved. */
export class OversizedBlobError extends Error {
  constructor(public readonly path: string) { super(`Blob exceeds maximum size (${MAX_BLOB_BYTES} bytes): ${path}`); this.name = 'OversizedBlobError'; }
}
export interface LsTreeEntry { path: string; blobId: string; mode: string; size?: number; }
export function isManagedCorpusPath(path: string): boolean {
  if (!path || /zone\.identifier/i.test(path)) return false;
  if (path.split('/').some((seg) => seg.startsWith('.'))) return false;
  return (MANAGED_CORPUS_PREFIXES as readonly string[]).some((p) => path.startsWith(p));
}
export function parseLsTreeZ(raw: string | Buffer): LsTreeEntry[] {
  const text = typeof raw === 'string' ? raw : raw.toString('utf8');
  const entries: LsTreeEntry[] = [];
  for (const record of text.split('\0')) {
    if (!record) continue;
    const tab = record.indexOf('\t');
    if (tab <= 0) continue;
    const [mode, type, blobId, sizeRaw] = record.slice(0, tab).split(/\s+/).filter(Boolean);
    const path = record.slice(tab + 1);
    if (type !== 'blob' || !/^[0-9a-f]{40}$/.test(blobId ?? '') || !isManagedCorpusPath(path)) continue;
    const size = sizeRaw !== undefined && /^\d+$/.test(sizeRaw) ? Number(sizeRaw) : undefined;
    entries.push({ path, blobId: blobId!, mode: mode ?? '', ...(size !== undefined ? { size } : {}) });
  }
  return entries;
}
export interface GitReadService {
  resolveAuthoritativeCommit(ref: string): Promise<string>;
  listFiles?(commit: string): Promise<string[]>;
  listEntries?(commit: string): Promise<LsTreeEntry[]>;
  readBlob(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<string>;
  readBlobBuffer?(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<Buffer>;
  isKnownCommit?(hash: string): Promise<boolean>;
  branchTipMatches?(branch: string, path: string, expectedCommit: string): Promise<boolean>;
}

export function isValidRepoPath(path: string): boolean {
  return !!path && !path.startsWith('/') && !path.includes(':') && !path.split('/').some((seg) => seg === '' || seg === '..' || seg === '.') && !path.includes('\\');
}
export class GitReadBoundary implements GitReadService {
  private readonly listEntriesCache = new Map<string, Promise<LsTreeEntry[]>>();
  private static readonly MAX_LIST_CACHE = 8;
  constructor(private readonly runner: GitRunner, private readonly repoDir: string, private readonly audit: AuditStore, private readonly production: boolean = process.env.NODE_ENV === 'production') {}
  async resolveAuthoritativeCommit(ref: string): Promise<string> {
    if (!ref || ref.includes('..') || ref.startsWith('-')) throw unavailable('Invalid ref');
    try {
      const { stdout } = await this.runner.run(['rev-parse', '--verify', `${ref}^{commit}`], this.repoDir);
      return stdout.trim();
    } catch { throw unavailable('Authoritative ref could not be resolved'); }
  }
  async listEntries(commit: string): Promise<LsTreeEntry[]> {
    if (!/^[0-9a-f]{40}$/.test(commit)) throw unavailable('Invalid commit');
    const cached = this.listEntriesCache.get(commit);
    if (cached) return cached;
    const promise: Promise<LsTreeEntry[]> = Promise.resolve().then(async () => {
      try {
        const raw = this.runner.runBuffer
          ? (await this.runner.runBuffer(['ls-tree', '-l', '-z', '-r', commit], this.repoDir)).stdout
          : (await this.runner.run(['ls-tree', '-l', '-z', '-r', commit], this.repoDir)).stdout;
        return parseLsTreeZ(raw);
      } catch {
        if (this.listEntriesCache.get(commit) === promise) this.listEntriesCache.delete(commit);
        throw unavailable('File list could not be read');
      }
    });
    this.listEntriesCache.set(commit, promise);
    if (this.listEntriesCache.size > GitReadBoundary.MAX_LIST_CACHE) {
      const oldest = this.listEntriesCache.keys().next().value;
      if (oldest !== undefined) this.listEntriesCache.delete(oldest);
    }
    return promise;
  }
  /** Size guard via `ls-tree -l -z` before any blob content is read. When the
   * listing is unavailable the guard is skipped (the read itself is still bounded). */
  private async assertBlobSize(commit: string, path: string): Promise<void> {
    let entries: LsTreeEntry[];
    try { entries = await this.listEntries(commit); } catch { return; } // listing unavailable: proceed, read is still bounded
    const entry = entries.find((e) => e.path === path);
    if (entry?.size !== undefined && entry.size > MAX_BLOB_BYTES) throw new OversizedBlobError(path);
  }
  async listFiles(commit: string): Promise<string[]> {
    return (await this.listEntries(commit)).map((e) => e.path);
  }
  async isKnownCommit(hash: string): Promise<boolean> {
    if (!/^[0-9a-f]{40}$/.test(hash)) return false;
    try { await this.runner.run(['cat-file', '-e', `${hash}^{commit}`], this.repoDir); return true; } catch { return false; }
  }
  async branchTipMatches(branch: string, path: string, expectedCommit: string): Promise<boolean> {
    if (!branch || branch.includes('..') || branch.startsWith('-') || !/^[0-9a-f]{40}$/.test(expectedCommit) || !isValidRepoPath(path)) return false;
    try {
      const tip = (await this.runner.run(['rev-parse', '--verify', `${branch}^{commit}`], this.repoDir)).stdout.trim();
      if (tip !== expectedCommit || !(await this.isKnownCommit(tip))) return false;
      await this.runner.run(['cat-file', '-e', `${tip}:${path}`], this.repoDir);
      return true;
    } catch { return false; }
  }
  async readBlob(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<string> {
    if (!/^[0-9a-f]{40}$/.test(commit) || !isValidRepoPath(path)) throw unavailable('Invalid blob request');
    await this.assertBlobSize(commit, path);
    let stdout: string;
    try {
      ({ stdout } = await this.runner.run(['show', `${commit}:${path}`], this.repoDir));
    } catch { throw unavailable('Blob could not be read'); }
    // A successful read must not be masked by an audit failure: log and
    // return content. Audit failure on a failed read propagates above.
    try {
      await recordAudit(this.audit, {
        actorAccountId, actorKind: actorAccountId ? 'user' : 'system', action: 'git.read_blob',
        subjectType: 'document', subjectId: path, workstream: null, correlationId,
      });
    } catch (err) { if (this.production) throw unavailable('Git read audit failed; failing closed'); console.warn('git.read_blob audit failed:', err instanceof Error ? err.message : err); }
    return stdout;
  }
  async readBlobBuffer(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<Buffer> {
    if (!/^[0-9a-f]{40}$/.test(commit) || !isValidRepoPath(path)) throw unavailable('Invalid blob request');
    await this.assertBlobSize(commit, path);
    let stdout: Buffer;
    if (this.runner.runBuffer) { try { ({ stdout } = await this.runner.runBuffer(['show', `${commit}:${path}`], this.repoDir)); } catch { throw unavailable('Blob could not be read'); } }
    else { // fallback: decode-free path unavailable; treat bytes as latin1-mapped Buffer (only when no buffer runner)
      try { const { stdout: s } = await this.runner.run(['show', `${commit}:${path}`], this.repoDir); stdout = Buffer.from(s, 'latin1'); } catch { throw unavailable('Blob could not be read'); } }
    try {
      await recordAudit(this.audit, { actorAccountId, actorKind: actorAccountId ? 'user' : 'system', action: 'git.read_blob', subjectType: 'document', subjectId: path, workstream: null, correlationId });
    } catch (err) { if (this.production) throw unavailable('Git read audit failed; failing closed'); console.warn('git.read_blob audit failed:', err instanceof Error ? err.message : err); }
    return stdout;
  }
}
