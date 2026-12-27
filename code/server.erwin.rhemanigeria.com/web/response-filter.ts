// Single permission projection for responses (H2). All surfaces (API detail,
// HTML view, export, operations) must use this helper. A response whose
// prose derives from a source the caller can no longer read is withheld
// entirely (metadata only), never citation-filtered alone. Only committed
// (completed) responses are returned.
import type { ResponseRecord } from '../repository-service/conversations.js';
import type { AccessPolicy, ServerBinding } from '../repository-service/authorisation.js';
import type { IndexGeneration } from '../retrieval/generations.js';

export type WithheldResponse = Omit<ResponseRecord, 'text' | 'citations' | 'webSources'> & { text: null; citations: unknown[]; webSources: []; withheld: true };
export type ProjectedResponse = ResponseRecord | WithheldResponse;

export async function filterResponsesForAccount(
  deps: { policy: AccessPolicy; getGeneration?: (() => IndexGeneration | null | Promise<IndexGeneration | null>) | undefined; canRead: (policy: AccessPolicy, binding: ServerBinding, doc: any) => boolean; allowUngroundedChat?: boolean },
  binding: ServerBinding | null,
  generation: IndexGeneration | null | undefined,
  responses: ResponseRecord[],
  isCommitted?: (r: ResponseRecord) => Promise<boolean> | boolean,
): Promise<ProjectedResponse[]> {
  const out: ProjectedResponse[] = [];
  for (const r of responses) {
    if (isCommitted && !(await isCommitted(r))) continue;
    if (!binding) { out.push({ ...r, text: null, citations: [], webSources: [], withheld: true }); continue; }
    const citations = r.citations as { documentId?: string }[];
    const hasWebSources = Array.isArray(r.webSources) && r.webSources.length > 0;
    if (citations.length === 0 && (deps.allowUngroundedChat === true || hasWebSources) && r.servingModel !== 'none') {
      out.push(r);
      continue;
    }
    if (!generation) { out.push({ ...r, text: null, citations: [], webSources: [], withheld: true }); continue; }
    const readable = citations.length > 0 && citations.every((c) => {
      const doc = c.documentId ? generation.documents.get(c.documentId) : undefined;
      if (!doc || !deps.canRead(deps.policy, binding, doc as never)) return false;
      const citedVersion = (c as { version?: string | null }).version;
      if (citedVersion !== undefined && citedVersion !== null && doc.version !== citedVersion) return false;
      return true;
    });
    out.push(readable ? r : { ...r, text: null, citations: [], webSources: [], withheld: true });
  }
  return out;
}
export function responseToView(r: ProjectedResponse): { text: string | null; servingModel: string; citations: { title: string; status: string | null; version: string | null; locator: string }[]; webSources: { title: string; url: string; snippet?: string }[]; degraded: boolean; withheld?: boolean } {
  if ('withheld' in r && r.withheld) return { text: null, servingModel: r.servingModel, citations: [], webSources: [], degraded: r.degraded, withheld: true };
  return { text: r.text, servingModel: r.servingModel, citations: r.citations as { title: string; status: string | null; version: string | null; locator: string }[], webSources: r.webSources ?? [], degraded: r.degraded };
}
