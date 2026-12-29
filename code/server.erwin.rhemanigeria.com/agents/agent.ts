// T026: five automatic personas. Every model call goes through the gateway;
// only authorised, rechecked passages are ever sent.
import type { Gateway, EgressPolicy, ChatMessage, ToolCall, ToolDefinition, DeltaMeta } from './gateway.js';
import { validateEgress } from './gateway.js';
import type { SearchHit } from '../retrieval/search.js';
import type { WebSource } from './tools/web.js';
import { WEB_TOOLS } from './tools/web.js';

export type Persona = 'general' | 'programme' | 'leadership' | 'finance' | 'governance';
export function routePersona(query: string): Persona {
  const q = query.toLowerCase();
  if (/\b(ws0[1-9]|workstream|goal|programme|plan)\b/.test(q)) return 'programme';
  if (/\b(leader|leadership|train|cohort|graduates?)\b/.test(q)) return 'leadership';
  if (/\b(finance|budget|cost|stewardship|money|fund)\b/.test(q)) return 'finance';
  if (/\b(governance|decision|approv\w*|policy|authority)\b/.test(q)) return 'governance';
  return 'general';
}
export interface HistoryMessage { role: 'user' | 'assistant'; content: string }
export interface WebToolsRunner {
  execute(call: ToolCall): Promise<{ content: string; sources: WebSource[] }>;
  maxCallsPerTurn: number;
  definitions?: ToolDefinition[];
}
export interface AgentAnswer { text: string; persona: Persona; servingModel: string; citations: SearchHit['citation'][]; webSources?: WebSource[]; degraded: boolean; fallbackUsed?: boolean }
// Keep system prompts constant per mode so provider prefix caching stays stable
// across turns in a conversation (never inject timestamps, IDs or passages here).
const GROUNDED_SYSTEM_PROMPT = 'You are Erwin, the Rhema Nigeria Vision 2040 assistant. Answer only from the passages supplied, and cite each claim. You may also use the supplied current date to answer date or time questions.';
const UNGROUNDED_SYSTEM_PROMPT = 'You are Erwin, the Rhema Nigeria Vision 2040 assistant. No repository source passages were supplied for this message. Answer helpfully and clearly note when a question requires Vision 2040 source documents that are not yet indexed.';
function currentDateLine(now = new Date()): string {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return `Current date: ${formatted} (Africa/Lagos)`;
}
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
  private async runChatWithTools(
    baseMessages: ChatMessage[],
    baseReq: { contentClass?: string; contentClasses?: string[]; synthetic?: boolean; onDelta?: (meta: DeltaMeta) => void; signal?: AbortSignal; deadline?: number; leaseExpiresAt?: number },
    webTools?: WebToolsRunner,
  ): Promise<{ text: string; servingModel: string; fallbackUsed?: boolean; webSources: WebSource[] }> {
    const reqBase = {
      model: this.model,
      ...(baseReq.contentClass ? { contentClass: baseReq.contentClass } : {}),
      ...(baseReq.contentClasses && baseReq.contentClasses.length > 0 ? { contentClasses: baseReq.contentClasses } : {}),
      ...(baseReq.synthetic !== undefined ? { synthetic: baseReq.synthetic } : {}),
      ...(baseReq.signal ? { signal: baseReq.signal } : {}),
      ...(baseReq.deadline !== undefined ? { deadline: baseReq.deadline } : {}),
      ...(baseReq.leaseExpiresAt !== undefined ? { leaseExpiresAt: baseReq.leaseExpiresAt } : {}),
    };
    if (!webTools || webTools.maxCallsPerTurn < 1) {
      const result = await this.gateway.chat({
        ...reqBase,
        messages: baseMessages,
        ...(baseReq.onDelta ? { onDelta: baseReq.onDelta } : {}),
      });
      return { text: result.text, servingModel: result.servingModel, ...(result.fallbackUsed ? { fallbackUsed: true } : {}), webSources: [] };
    }
    const definitions = webTools.definitions ?? WEB_TOOLS;
    // Append tool calls and tool results AFTER the current user message so the
    // static system prompt and prior conversation turns stay prefix-cacheable.
    const messages: ChatMessage[] = [...baseMessages];
    const sourceMap = new Map<string, WebSource>();
    let fallbackUsed = false;
    let lastServingModel = this.model;
    const maxRounds = Math.max(1, webTools.maxCallsPerTurn);
    let totalCalls = 0;

    for (let round = 0; round < maxRounds; round++) {
      if (baseReq.signal?.aborted) throw new Error('Provider timeout');
      const result = await this.gateway.chat({
        ...reqBase,
        messages,
        tools: definitions,
        toolChoice: 'auto',
        ...(baseReq.onDelta ? { onDelta: baseReq.onDelta } : {}),
      });
      lastServingModel = result.servingModel;
      if (result.fallbackUsed) fallbackUsed = true;
      const calls = result.toolCalls ?? [];
      if (calls.length === 0) {
        return {
          text: result.text,
          servingModel: lastServingModel,
          ...(fallbackUsed ? { fallbackUsed: true } : {}),
          webSources: [...sourceMap.values()],
        };
      }
      messages.push({ role: 'assistant', content: result.text || null, tool_calls: calls });
      for (const call of calls) {
        if (totalCalls >= maxRounds) {
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.function.name,
            content: JSON.stringify({ error: 'Tool call budget exhausted for this turn.' }),
          });
          continue;
        }
        totalCalls += 1;
        const execResult = await webTools.execute(call);
        for (const s of execResult.sources) {
          if (s.url && !sourceMap.has(s.url)) sourceMap.set(s.url, s);
        }
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.function.name,
          content: execResult.content,
        });
      }
      if (totalCalls >= maxRounds) break;
    }

    // Final synthesis turn with tool calling disabled so we always return text.
    // Include tools alongside toolChoice: 'none' so OpenAI-compatible providers
    // accept prior tool_calls / role: 'tool' messages and honour tool_choice.
    const finalResult = await this.gateway.chat({
      ...reqBase,
      messages,
      tools: definitions,
      toolChoice: 'none',
      ...(baseReq.onDelta ? { onDelta: baseReq.onDelta } : {}),
    });
    if (finalResult.fallbackUsed) fallbackUsed = true;
    return {
      text: finalResult.text,
      servingModel: finalResult.servingModel || lastServingModel,
      ...(fallbackUsed ? { fallbackUsed: true } : {}),
      webSources: [...sourceMap.values()],
    };
  }
  async answer(query: string, hits: SearchHit[], opts: { synthetic?: boolean; degraded?: boolean; questionClass?: string; allowUngroundedChat?: boolean; history?: HistoryMessage[]; webTools?: WebToolsRunner; onDelta?: (meta: { sequence: number; chars: number }) => void; signal?: AbortSignal; deadline?: number; leaseExpiresAt?: number } = {}): Promise<AgentAnswer> {
    const history: ChatMessage[] = (opts.history ?? []).map((m) => ({ role: m.role, content: m.content }));
    if (hits.length === 0) {
      if (!opts.allowUngroundedChat && !opts.webTools) {
        return {
          text: 'No authorised source evidence was found for this question.',
          persona: routePersona(query),
          servingModel: 'none',
          citations: [],
          webSources: [],
          degraded: Boolean(opts.degraded),
        };
      }
      const ungroundedClass = opts.questionClass ?? 'team';
      validateEgress(this.egress, { endpoint: this.endpoint, model: this.model, contentClass: ungroundedClass, ...(opts.synthetic !== undefined ? { synthetic: opts.synthetic } : {}) });
      const result = await this.runChatWithTools(
        [
          { role: 'system', content: UNGROUNDED_SYSTEM_PROMPT },
          ...history,
          { role: 'user', content: `${query}\n\n${currentDateLine()}` },
        ],
        {
          contentClass: ungroundedClass,
          contentClasses: [ungroundedClass],
          ...(opts.synthetic !== undefined ? { synthetic: opts.synthetic } : {}),
          ...(opts.onDelta ? { onDelta: opts.onDelta } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
          ...(opts.deadline !== undefined ? { deadline: opts.deadline } : {}),
          ...(opts.leaseExpiresAt !== undefined ? { leaseExpiresAt: opts.leaseExpiresAt } : {}),
        },
        opts.webTools,
      );
      return {
        text: result.text,
        persona: routePersona(query),
        servingModel: result.servingModel,
        citations: [],
        webSources: result.webSources,
        degraded: Boolean(opts.degraded),
        ...(result.fallbackUsed ? { fallbackUsed: true } : {}),
      };
    }
    const contentClass = mostRestrictiveClass(hits);
    const allClasses = [...new Set([...(opts.questionClass ? [opts.questionClass] : []), ...hits.map((h) => h.document.classification).filter((c): c is string => typeof c === 'string' && c.length > 0)])];
    validateEgress(this.egress, { endpoint: this.endpoint, model: this.model, ...(contentClass ? { contentClass } : {}), ...(opts.synthetic !== undefined ? { synthetic: opts.synthetic } : {}) });
    const passages = hits.map((h) => `[${h.document.id} ${h.document.status} ${h.document.version ?? ''} ${h.chunk.locator}] ${h.chunk.text}`).join('\n');
    const result = await this.runChatWithTools(
      [
        { role: 'system', content: GROUNDED_SYSTEM_PROMPT },
        ...history,
        { role: 'user', content: `${query}\n\n${currentDateLine()}\n\nPassages:\n${passages || '(none)'}` },
      ],
      {
        ...(contentClass ? { contentClass } : {}),
        ...(allClasses.length > 0 ? { contentClasses: allClasses } : {}),
        ...(opts.synthetic !== undefined ? { synthetic: opts.synthetic } : {}),
        ...(opts.onDelta ? { onDelta: opts.onDelta } : {}),
        ...(opts.signal ? { signal: opts.signal } : {}),
        ...(opts.deadline !== undefined ? { deadline: opts.deadline } : {}),
        ...(opts.leaseExpiresAt !== undefined ? { leaseExpiresAt: opts.leaseExpiresAt } : {}),
      },
      opts.webTools,
    );
    return {
      text: result.text,
      persona: routePersona(query),
      servingModel: result.servingModel,
      citations: hits.map((h) => h.citation),
      webSources: result.webSources,
      degraded: Boolean(opts.degraded),
      ...(result.fallbackUsed ? { fallbackUsed: true } : {}),
    };
  }
}
