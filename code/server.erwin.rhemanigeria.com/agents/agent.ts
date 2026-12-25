// T026: five automatic personas. Every model call goes through the gateway;
// only authorised, rechecked passages are ever sent.
import type { Gateway, EgressPolicy } from './gateway.js';
import { validateEgress } from './gateway.js';
import type { SearchHit } from '../retrieval/search.js';

export type Persona = 'general' | 'programme' | 'leadership' | 'finance' | 'governance';
export function routePersona(query: string): Persona {
  const q = query.toLowerCase();
  if (/\b(ws0[1-9]|workstream|goal|programme|plan)\b/.test(q)) return 'programme';
  if (/\b(leader|leadership|train|cohort|graduates?)\b/.test(q)) return 'leadership';
  if (/\b(finance|budget|cost|stewardship|money|fund)\b/.test(q)) return 'finance';
  if (/\b(governance|decision|approv\w*|policy|authority)\b/.test(q)) return 'governance';
  return 'general';
}
export interface AgentAnswer { text: string; persona: Persona; servingModel: string; citations: SearchHit['citation'][]; degraded: boolean; fallbackUsed?: boolean }
// Restrictiveness order: restricted is most restrictive, then workstream, then team.
const CLASS_RANK = ['team', 'workstream', 'restricted'];
export function mostRestrictiveClass(hits: SearchHit[]): string | undefined {
  let best: string | undefined;
  for (const h of hits) {
    const cls = h.document.classification;
    if (!cls) continue;
    if (!best || CLASS_RANK.indexOf(cls) > CLASS_RANK.indexOf(best)) best = cls;
  }
  return best;
}
export class ErwinAgent {
  constructor(private readonly gateway: Gateway, private readonly egress: EgressPolicy, private readonly endpoint: string, private readonly model: string) {}
    async answer(query: string, hits: SearchHit[], opts: { synthetic?: boolean; degraded?: boolean; questionClass?: string; onDelta?: (meta: { sequence: number; chars: number }) => void; signal?: AbortSignal; deadline?: number; leaseExpiresAt?: number } = {}): Promise<AgentAnswer> {
    if (hits.length === 0) {
      return {
        text: 'No authorised source evidence was found for this question.',
        persona: routePersona(query),
        servingModel: 'none',
        citations: [],
        degraded: Boolean(opts.degraded),
      };
    }
    const contentClass = mostRestrictiveClass(hits);
    const allClasses = [...new Set([...(opts.questionClass ? [opts.questionClass] : []), ...hits.map((h) => h.document.classification).filter((c): c is string => typeof c === 'string' && c.length > 0)])];
    validateEgress(this.egress, { endpoint: this.endpoint, model: this.model, ...(contentClass ? { contentClass } : {}), ...(opts.synthetic !== undefined ? { synthetic: opts.synthetic } : {}) });
    const passages = hits.map((h) => `[${h.document.id} ${h.document.status} ${h.document.version ?? ''} ${h.chunk.locator}] ${h.chunk.text}`).join('\n');
    const result = await this.gateway.chat({
      messages: [
        { role: 'system', content: `You are Erwin, the Rhema Nigeria Vision 2040 assistant (${routePersona(query)} persona). Answer only from the passages supplied. Cite each claim.` },
        { role: 'user', content: `${query}\n\nPassages:\n${passages || '(none)'}` },
      ], model: this.model, ...(contentClass ? { contentClass } : {}), ...(allClasses.length > 0 ? { contentClasses: allClasses } : {}), ...(opts.synthetic !== undefined ? { synthetic: opts.synthetic } : {}), ...(opts.onDelta ? { onDelta: opts.onDelta } : {}), ...(opts.signal ? { signal: opts.signal } : {}), ...(opts.deadline !== undefined ? { deadline: opts.deadline } : {}), ...(opts.leaseExpiresAt !== undefined ? { leaseExpiresAt: opts.leaseExpiresAt } : {}),
    });
    return { text: result.text, persona: routePersona(query), servingModel: result.servingModel, citations: hits.map((h) => h.citation), degraded: Boolean(opts.degraded), ...(result.fallbackUsed ? { fallbackUsed: true } : {}) };
  }
}
