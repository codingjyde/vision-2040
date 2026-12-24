import { publishDraft, type GitHubBoundary } from '../repository-service/git-publish.js';
import type { ApprovalStore } from '../repository-service/approval.js';
import type { AccessPolicy } from '../repository-service/authorisation.js';
export async function handlePublishJob(deps: { store: ApprovalStore; github: GitHubBoundary; policy: AccessPolicy; baseRef?: string; gitRead?: import('../repository-service/git-read.js').GitReadService }, job: { payload: Record<string, unknown> }): Promise<{ draftId: string; state: string }> {
  const draftId = typeof job.payload.draftId === 'string' ? job.payload.draftId : ''; if (!draftId) throw new Error('publish job missing draftId');
  const draft = await deps.store.getDraft(draftId); if (!draft) throw new Error('publish job draft not found');
  if (typeof job.payload.revision === 'number' && job.payload.revision !== draft.revision) throw new Error('publish job revision mismatch');
  if (typeof job.payload.revisionHash === 'string' && job.payload.revisionHash !== draft.revisionHash) throw new Error('publish job revisionHash mismatch');
  const published = await publishDraft(deps.gitRead?.branchTipMatches ? { ...deps, verifyDraftBranch: async (d) => deps.gitRead!.branchTipMatches!(d.branch, d.targetPath, d.revisionHash) } : deps, draftId); return { draftId: published.id, state: published.state };
}
