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

export interface GitReadService {
  resolveAuthoritativeCommit(ref: string): Promise<string>;
  listFiles?(commit: string): Promise<string[]>;
  readBlob(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<string>;
  readBlobBuffer?(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<Buffer>;
  isKnownCommit?(hash: string): Promise<boolean>;
}

export function isValidRepoPath(path: string): boolean {
  return !!path && !path.startsWith('/') && !path.includes(':') && !path.split('/').some((seg) => seg === '' || seg === '..' || seg === '.') && !path.includes('\\');
}
export class GitReadBoundary implements GitReadService {
  constructor(private readonly runner: GitRunner, private readonly repoDir: string, private readonly audit: AuditStore, private readonly production: boolean = process.env.NODE_ENV === 'production') {}
  async resolveAuthoritativeCommit(ref: string): Promise<string> {
    if (!ref || ref.includes('..') || ref.startsWith('-')) throw unavailable('Invalid ref');
    try {
      const { stdout } = await this.runner.run(['rev-parse', '--verify', `${ref}^{commit}`], this.repoDir);
      return stdout.trim();
    } catch { throw unavailable('Authoritative ref could not be resolved'); }
  }
  async listFiles(commit: string): Promise<string[]> {
    if (!/^[0-9a-f]{40}$/.test(commit)) throw unavailable('Invalid commit');
    try { const { stdout } = await this.runner.run(['ls-tree', '-r', '--name-only', commit], this.repoDir); return stdout.split('\n').map((s) => s.trim()).filter(Boolean); } catch { throw unavailable('File list could not be read'); }
  }
  async isKnownCommit(hash: string): Promise<boolean> {
    if (!/^[0-9a-f]{40}$/.test(hash)) return false;
    try { await this.runner.run(['cat-file', '-e', `${hash}^{commit}`], this.repoDir); return true; } catch { return false; }
  }
  async readBlob(commit: string, path: string, actorAccountId: string | null, correlationId: string): Promise<string> {
    if (!/^[0-9a-f]{40}$/.test(commit) || !isValidRepoPath(path)) throw unavailable('Invalid blob request');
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
