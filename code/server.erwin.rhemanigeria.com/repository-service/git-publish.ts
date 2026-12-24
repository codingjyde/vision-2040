import { AppError, conflict, unavailable } from '../common/errors.js';
import type { AccessPolicy } from './authorisation.js';
import { assertApprovedPolicy } from './authorisation.js';
import type { ApprovalStore, DecisionDraft } from './approval.js';
import { chainFor } from './approval.js';
export interface PullRequest { number: number; headSha: string; state: 'open' | 'merged' | 'closed'; ciStatus: 'pending' | 'passed' | 'failed'; }
export interface GitHubBoundary { openOrReconcile(branch: string, base: string, title: string): Promise<PullRequest>; getPR(number: number): Promise<PullRequest | null>; merge(number: number, expectedHead: string): Promise<PullRequest>; }
export class FakeGitHubBoundary implements GitHubBoundary {
  prs = new Map<string, PullRequest>(); next = 1; mergeCalls = 0; heads = new Map<string, string>();
  async openOrReconcile(branch: string, _base = "main", _title = "") { const ex = this.prs.get(branch); if (ex) return ex; const pr: PullRequest = { number: this.next++, headSha: this.heads.get(branch) ?? `head-${branch}`, state: 'open', ciStatus: 'passed' }; this.prs.set(branch, pr); return pr; }
  async getPR(n: number) { return [...this.prs.values()].find((p) => p.number === n) ?? null; }
  async merge(n: number, expectedHead: string) { const pr = await this.getPR(n); if (!pr) throw new Error('PR not found'); if (pr.headSha !== expectedHead) throw conflict('PR head mismatch'); this.mergeCalls++; pr.state = 'merged'; return pr; }
}
export class HttpGitHubBoundary implements GitHubBoundary {
  constructor(private readonly opts: { token: string; repo: string; apiBase?: string; fetchFn?: typeof fetch }) {}
  private async req(path: string, init: RequestInit = {}): Promise<any> {
    const fetchFn = this.opts.fetchFn ?? fetch;
    const res = await fetchFn(`${this.opts.apiBase ?? 'https://api.github.com'}${path}`, { ...init, headers: { Authorization: `Bearer ${this.opts.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    if (!res.ok) throw new AppError('provider_unavailable', `GitHub API ${res.status}`);
    return res.json();
  }
  async openOrReconcile(branch: string, base: string, title: string): Promise<PullRequest> {
    const existing = await this.req(`/repos/${this.opts.repo}/pulls?state=open&head=${encodeURIComponent(branch)}`).catch(() => []);
    if (Array.isArray(existing) && existing[0]) return { number: existing[0].number, headSha: existing[0].head?.sha ?? '', state: 'open', ciStatus: 'pending' };
    const pr = await this.req(`/repos/${this.opts.repo}/pulls`, { method: 'POST', body: JSON.stringify({ title, head: branch, base }) });
    return { number: pr.number, headSha: pr.head?.sha ?? '', state: 'open', ciStatus: 'pending' };
  }
  async getPR(number: number): Promise<PullRequest | null> {
    try { const pr = await this.req(`/repos/${this.opts.repo}/pulls/${number}`); return { number: pr.number, headSha: pr.head?.sha ?? '', state: pr.state === 'closed' && pr.merged_at ? 'merged' : pr.state, ciStatus: 'pending' }; } catch { return null; }
  }
  async merge(number: number, expectedHead: string): Promise<PullRequest> {
    const current = await this.getPR(number); if (!current || current.headSha !== expectedHead) throw conflict('PR head mismatch');
    await this.req(`/repos/${this.opts.repo}/pulls/${number}/merge`, { method: 'PUT', body: JSON.stringify({ sha: expectedHead }) });
    return { ...current, state: 'merged' };
  }
}
export async function publishDraft(deps: { store: ApprovalStore; github: GitHubBoundary; policy: AccessPolicy; baseRef?: string; verifyDraftBranch?: (draft: DecisionDraft) => Promise<boolean> }, draftId: string): Promise<DecisionDraft> {
  assertApprovedPolicy(deps.policy);
  const draft = await deps.store.getDraft(draftId); if (!draft) throw new AppError('not_found', 'Draft not found');
  // V6: re-verify the stored branch + target path before any merge.
  if (deps.verifyDraftBranch && !(await deps.verifyDraftBranch(draft))) throw conflict('Draft revision does not match the branch tip for the target path');
  if (draft.state === 'authoritative') return draft;
  if (draft.state !== 'approved_for_publication') throw conflict(`Draft is not approved for publication (state: ${draft.state})`);
  const chain = chainFor(deps.policy, draft.chain);
  const approvals = await deps.store.approvalsFor(draft.id, draft.revision);
  for (const step of chain) {
    const a = approvals.find((x) => x.step === step.step);
    if (!a || a.revisionHash !== draft.revisionHash || a.decision !== step.decision) throw conflict(`Missing, stale or wrong-decision approval for ${step.step}`);
    if (a.policyVersion !== deps.policy.version) throw conflict(`Approval for ${step.step} used stale policy version`);
  }
  if (new Set(approvals.map((a) => a.actorId)).size !== approvals.length) throw conflict('Approval actors must be distinct');
  if (approvals.some((a) => a.actorId === draft.requesterId || a.actorId === draft.editorId)) throw conflict('Requester/editor approval present');
  const pr = draft.prNumber ? await deps.github.getPR(draft.prNumber) : await deps.github.openOrReconcile(draft.branch, deps.baseRef ?? 'main', `Decision: ${draft.targetPath}`);
  if (!pr) throw unavailable('Pull request could not be reconciled');
  if (pr.ciStatus !== 'passed') throw conflict('Required CI has not passed');
  if (pr.headSha !== draft.revisionHash) throw conflict('PR head does not match draft revision');
  if (pr.state === 'merged') return deps.store.updateDraft(draft.id, { state: 'authoritative', prNumber: pr.number });
  const merged = await deps.github.merge(pr.number, draft.revisionHash);
  if (merged.state !== 'merged' || merged.headSha !== draft.revisionHash) throw conflict('Merge could not be verified');
  const verified = await deps.github.getPR(pr.number);
  if (!verified || verified.state !== 'merged' || verified.headSha !== draft.revisionHash) throw conflict('Merge could not be verified');
  return deps.store.updateDraft(draft.id, { state: 'authoritative', prNumber: pr.number });
}
export async function enqueuePublication(store: ApprovalStore, jobs: { enqueue: (kind: string, key: string, payload: Record<string, unknown>) => Promise<unknown> }, draft: DecisionDraft): Promise<void> {
  await jobs.enqueue('publish-draft', `publish:${draft.id}:${draft.revision}:${draft.revisionHash}`, { draftId: draft.id, revision: draft.revision, revisionHash: draft.revisionHash });
}
