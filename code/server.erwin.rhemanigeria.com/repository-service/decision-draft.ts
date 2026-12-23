import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppError, conflict, forbidden, notFound, unavailable, validationError } from '../common/errors.js';
import type { AccessPolicy, ServerBinding } from './authorisation.js';
import { assertApprovedPolicy, buildAbility, requireAbility, asSubject } from './authorisation.js';
import { InMemoryApprovalStore, chainFor, type ApprovalStore, type DecisionDraft } from './approval.js';
import { createStepTask } from './approval.js';
import type { EventBus } from '../common/events.js';
import { parseFrontmatter, validateRecord } from './document-metadata.js';
export interface GitWrite { createBranch(branch: string): Promise<string>; writeFile(branch: string, path: string, content: string): Promise<string>; rollback?(branch: string): Promise<void>; }
const run = promisify(execFile);
export class LocalGitWrite implements GitWrite {
  private worktrees = new Map<string, string>();
  constructor(private readonly repoDir: string) {}
  private async git(cwd: string, ...args: string[]) { return (await run('git', [...args], { cwd })).stdout.trim(); }
  async createBranch(branch: string): Promise<string> {
    const dir = await import('node:os').then((os) => import('node:path').then((p) => p.join(os.tmpdir(), `erwin-wt-${randomUUID()}`)));
    await this.git(this.repoDir, 'worktree', 'add', '-b', branch, dir);
    this.worktrees.set(branch, dir);
    return branch;
  }
  async writeFile(branch: string, path: string, content: string): Promise<string> {
    const dir = this.worktrees.get(branch); if (!dir) throw unavailable('Worktree not created for branch');
    let record: Record<string, unknown>;
    try { record = parseFrontmatter(content).record; } catch { throw validationError('Draft content must include valid frontmatter'); }
    const errors = validateRecord(record, { accessClasses: ['team', 'workstream', 'restricted'] });
    if (errors.length) throw validationError(`Draft frontmatter invalid: ${errors[0]}`);
    const { writeFile, mkdir } = await import('node:fs/promises'); const { dirname, join } = await import('node:path');
    await mkdir(dirname(join(dir, path)), { recursive: true }); await writeFile(join(dir, path), content, 'utf8');
    await this.git(dir, 'add', path); return this.git(dir, 'commit', '-m', `draft ${path}`);
  }
  async rollback(branch: string): Promise<void> {
    const dir = this.worktrees.get(branch);
    if (dir) { await run('git', ['-C', this.repoDir, 'worktree', 'remove', '--force', dir]).catch(() => undefined); this.worktrees.delete(branch); }
  }
}
export class FakeGitWrite implements GitWrite {
  branches: string[] = []; files = new Map<string, string>();
  async createBranch(branch: string) { this.branches.push(branch); return branch; }
  async writeFile(branch: string, path: string, content: string) { this.files.set(`${branch}:${path}`, content); return createHash('sha256').update(branch + path + content).digest('hex'); }
  async rollback(branch: string) { this.branches = this.branches.filter((b) => b !== branch); }
}
export interface DraftInput { conversationId: string; requestId: string; workstream: string; documentType: string; title: string; content: string; sourceClasses: string[]; sourceWorkstreams: string[]; idempotencyKey: string; }
export function slugify(s: string): string { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'decision'; }
export async function createDecisionDraft(deps: { store: ApprovalStore; policy: AccessPolicy; git: GitWrite; loadBinding: (id: string) => Promise<ServerBinding>; resolveApprover: (role: string, workstream: string) => Promise<string | null>; conversationExists: (conversationId: string, ownerId: string) => Promise<boolean>; requestBelongs: (requestId: string, conversationId: string) => Promise<boolean>; events?: EventBus | undefined }, actorId: string, input: DraftInput): Promise<{ draft: DecisionDraft; taskId: string | null }> {
  if (!input.idempotencyKey || !input.title || !input.content) throw validationError('Title, content and idempotency key are required');
  assertApprovedPolicy(deps.policy);
  // Ownership checks BEFORE idempotency replay.
  if (!(await deps.conversationExists(input.conversationId, actorId))) throw notFound('Conversation not found');
  if (!(await deps.requestBelongs(input.requestId, input.conversationId))) throw notFound('Request not found');
  const existing = await deps.store.findDraftByIdempotency(input.conversationId, input.idempotencyKey);
  if (existing) return { draft: existing, taskId: (await deps.store.tasksForDraft(existing.id))[0]?.id ?? null };
  const rule = deps.policy.write_rules.find((r) => r.document_type === input.documentType);
  if (!rule) throw forbidden('Document type is not writable through Erwin');
  if (!deps.policy.workstreams.includes(input.workstream)) throw validationError('Unknown workstream');
  const allowed = (rule as unknown as { allowed_source_classes?: string[] }).allowed_source_classes;
  if (!Array.isArray(allowed)) throw unavailable('Write rule is missing allowed_source_classes; failing closed');
  if (input.sourceClasses.some((c) => !allowed.includes(c))) throw forbidden('Disallowed source class for decision drafts');
  if (input.sourceWorkstreams.some((w) => w !== input.workstream)) throw forbidden('Workstream sources must match the draft workstream');
  const binding = await deps.loadBinding(actorId);
  const ability = await buildAbility(deps.policy, binding);
  const path = `${rule.directory}/${slugify(input.title)}.md`;
  requireAbility(ability, 'write', asSubject({ classification: rule.classification, workstream: input.workstream, path, documentType: input.documentType }));
  const chain = chainFor(deps.policy, (rule as unknown as { approval_chain?: string }).approval_chain ?? 'workstream_decision');
  const first = chain[0]!; if (!first) throw new AppError('unavailable', 'Empty approval chain');
  const branch = `erwin/draft-${randomUUID()}`;
  const now = new Date().toISOString();
  const draft: DecisionDraft = { id: randomUUID(), requesterId: actorId, editorId: actorId, conversationId: input.conversationId, requestId: input.requestId, workstream: input.workstream, classification: rule.classification, documentType: input.documentType, targetPath: path, branch, revision: 1, revisionHash: '', policyVersion: deps.policy.version, chain: (rule as unknown as { approval_chain?: string }).approval_chain ?? 'workstream_decision', state: 'pending_review', sourceClasses: [...input.sourceClasses], mixedSourceFlag: new Set(input.sourceClasses).size > 1, idempotencyKey: input.idempotencyKey, prNumber: null, createdAt: now, updatedAt: now };
  // Create record BEFORE git write; rollback on git failure.
  await deps.store.createDraft(draft);
  let hash: string;
  try {
    await deps.git.createBranch(branch);
    hash = await deps.git.writeFile(branch, path, input.content);
  } catch (e) {
    await deps.git.rollback?.(branch).catch(() => undefined);
    await deps.store.deleteDraft(draft.id).catch(() => undefined);
    throw e;
  }
  const saved = await deps.store.updateDraft(draft.id, { revisionHash: hash });
  const assignee = await deps.resolveApprover(first.role, input.workstream);
  const task = await createStepTask(deps.store, saved, first, assignee, 'approval', deps.events);
  return { draft: saved, taskId: task.id };
}
export { InMemoryApprovalStore };
