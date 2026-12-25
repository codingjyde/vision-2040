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
  constructor(private readonly repoDir: string, private readonly draftRoot?: string) {}
  private async git(cwd: string, ...args: string[]) { return (await run('git', [...args], { cwd })).stdout.trim(); }
  async createBranch(branch: string): Promise<string> {
    const { join } = await import('node:path');
    let dir: string;
    if (this.draftRoot) {
      const { mkdir } = await import('node:fs/promises');
      dir = join(this.draftRoot, `erwin-wt-${randomUUID()}`);
      await mkdir(this.draftRoot, { recursive: true });
    } else {
      dir = await import('node:os').then((os) => join(os.tmpdir(), `erwin-wt-${randomUUID()}`));
    }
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
export async function verifyRevisionHash(deps: { verifyRevisionHash?: (hash: string) => Promise<boolean> }, hash: string): Promise<boolean> {
  if (!deps.verifyRevisionHash) return true; // no Git boundary configured in legacy/fixture calls
  return deps.verifyRevisionHash(hash);
}
export interface DraftDeps { store: ApprovalStore; policy: AccessPolicy; git: GitWrite; loadBinding: (id: string) => Promise<ServerBinding>; resolveApprover: (role: string, workstream: string) => Promise<string | null>; conversationExists: (conversationId: string, ownerId: string) => Promise<boolean>; requestBelongs: (requestId: string, conversationId: string) => Promise<boolean>; events?: EventBus | undefined; getRequest?: (requestId: string) => Promise<import('./conversations.js').RequestRecord | null>; getResponseForRequest?: (requestId: string) => Promise<import('./conversations.js').ResponseRecord | null>; getGeneration?: () => import('../retrieval/generations.js').IndexGeneration | null | Promise<import('../retrieval/generations.js').IndexGeneration | null>; canRead?: (doc: { id: string; path: string; classification: string | null; workstream: string | null }, binding: ServerBinding) => boolean; verifyRevisionHash?: (hash: string) => Promise<boolean>; }
export async function createDecisionDraft(deps: DraftDeps, actorId: string, input: DraftInput): Promise<{ draft: DecisionDraft; taskId: string | null }> {
  if (!input.idempotencyKey || !input.title || !input.content) throw validationError('Title, content and idempotency key are required');
  assertApprovedPolicy(deps.policy);
  // Ownership checks BEFORE idempotency replay.
  if (!(await deps.conversationExists(input.conversationId, actorId))) throw notFound('Conversation not found');
  let derivedWorkstream: string | undefined; let derivedClasses: string[] = []; let derivedSourceWorkstreams: string[] = [];
  if (deps.getRequest) {
    const req = await deps.getRequest(input.requestId);
    if (!req || req.conversationId !== input.conversationId) throw notFound('Request not found');
    if (req.ownerId !== actorId) throw forbidden('Request does not belong to the requester');
    if (deps.getResponseForRequest) {
      const resp = await deps.getResponseForRequest(input.requestId);
      if (!resp || !resp.servingTier || resp.servingTier === 'unverified') {
        throw forbidden('Answers missing trusted provenance or generated by an unverified BYOM model cannot be used to create decision drafts');
      }
    }
    // Provenance is Request-derived only: documentIds persisted server-side
    // from the completed Response's citations (migration 011 / in-memory
    // completeResponse). Client-supplied source lists are never accepted.
    // No completed response yet => no sources => draft creation is rejected.
    const sourceIds = ((req.sources ?? []) as unknown[]).map((s) => (typeof s === 'string' ? s : (s as { documentId?: unknown })?.documentId)).filter((v): v is string => typeof v === 'string' && !!v);
    if (!sourceIds.length) throw validationError('Draft provenance requires cited source documents from the Request (no completed response yet)');
    const gen = await deps.getGeneration?.();
    if (!gen || !gen.verified || !deps.canRead) throw unavailable('Current generation unavailable; draft provenance cannot be verified');
    const binding = await deps.loadBinding(actorId);
    void binding;
    const docs: { id: string; classification: string | null; workstream: string | null; path: string }[] = [];
    for (const id of sourceIds) {
      const doc = gen.documents.get(id);
      if (!doc || doc.commit !== gen.head) throw forbidden(`Cited source ${id} is not in the current generation`);
      if (!deps.canRead(doc, binding)) throw forbidden(`Cited source ${id} is not readable by the requester`);
      docs.push(doc);
    }
    const workstreams = [...new Set(docs.map((d) => d.workstream).filter(Boolean))];
    if (workstreams.length !== 1) throw forbidden('Cited sources must belong to a single workstream');
    derivedWorkstream = workstreams[0] ?? undefined; derivedClasses = [...new Set(docs.map((d) => d.classification).filter(Boolean) as string[])]; derivedSourceWorkstreams = docs.map((d) => d.workstream!).filter(Boolean);
    // Frontmatter must match the record we are about to create.
    let parsed: ReturnType<typeof parseFrontmatter>;
    try { parsed = parseFrontmatter(input.content); } catch { throw validationError('Draft content must include valid frontmatter'); }
    const rule0 = deps.policy.write_rules.find((r) => r.document_type === input.documentType);
    if (!rule0) throw forbidden('Document type is not writable through Erwin');
    if (parsed.record.workstream !== derivedWorkstream || parsed.record.classification !== rule0.classification || parsed.record.status !== 'Draft' || parsed.record.version !== '1.0.0') throw validationError('Draft frontmatter does not match derived provenance (workstream, class, status or version)');
  } else {
    if (!(await deps.requestBelongs(input.requestId, input.conversationId))) throw notFound('Request not found');
  }
  const existing = await deps.store.findDraftByIdempotency(input.conversationId, input.idempotencyKey);
  if (existing) return { draft: existing, taskId: (await deps.store.tasksForDraft(existing.id))[0]?.id ?? null };
  const rule = deps.policy.write_rules.find((r) => r.document_type === input.documentType);
  if (!rule) throw forbidden('Document type is not writable through Erwin');
  const effectiveWorkstream = derivedWorkstream ?? input.workstream;
  const effectiveClasses = derivedClasses.length ? derivedClasses : input.sourceClasses;
  const effectiveSourceWorkstreams = derivedSourceWorkstreams.length ? derivedSourceWorkstreams : input.sourceWorkstreams;
  if (!deps.policy.workstreams.includes(effectiveWorkstream)) throw validationError('Unknown workstream');
  const allowed = (rule as unknown as { allowed_source_classes?: string[] }).allowed_source_classes;
  if (!Array.isArray(allowed)) throw unavailable('Write rule is missing allowed_source_classes; failing closed');
  if (effectiveClasses.some((c) => !allowed.includes(c))) throw forbidden('Disallowed source class for decision drafts');
  if (effectiveSourceWorkstreams.some((w) => w !== effectiveWorkstream)) throw forbidden('Workstream sources must match the draft workstream');
  const binding = await deps.loadBinding(actorId);
  const ability = await buildAbility(deps.policy, binding);
  const path = `${rule.directory}/${slugify(input.title)}.md`;
  requireAbility(ability, 'write', asSubject({ classification: rule.classification, workstream: effectiveWorkstream, path, documentType: input.documentType }));
  const chain = chainFor(deps.policy, (rule as unknown as { approval_chain?: string }).approval_chain ?? 'workstream_decision');
  const first = chain[0]!; if (!first) throw new AppError('unavailable', 'Empty approval chain');
  const branch = `erwin/draft-${randomUUID()}`;
  const now = new Date().toISOString();
  const draft: DecisionDraft = { id: randomUUID(), requesterId: actorId, editorId: actorId, conversationId: input.conversationId, requestId: input.requestId, workstream: effectiveWorkstream, classification: rule.classification, documentType: input.documentType, targetPath: path, branch, revision: 1, revisionHash: '', policyVersion: deps.policy.version, chain: (rule as unknown as { approval_chain?: string }).approval_chain ?? 'workstream_decision', state: 'pending_review', sourceClasses: [...effectiveClasses], mixedSourceFlag: new Set(effectiveClasses).size > 1, idempotencyKey: input.idempotencyKey, prNumber: null, createdAt: now, updatedAt: now };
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
  if (!(await verifyRevisionHash(deps, hash))) { await deps.git.rollback?.(branch).catch(() => undefined); await deps.store.deleteDraft(draft.id).catch(() => undefined); throw validationError('Git write returned a revision hash that cannot be verified in Git'); }
  const saved = await deps.store.updateDraft(draft.id, { revisionHash: hash });
  const assignee = await deps.resolveApprover(first.role, effectiveWorkstream);
  const task = await createStepTask(deps.store, saved, first, assignee, 'approval', deps.events);
  return { draft: saved, taskId: task.id };
}
export { InMemoryApprovalStore };
