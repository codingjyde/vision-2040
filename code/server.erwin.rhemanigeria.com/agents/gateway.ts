// T024: hosted chat/embedding gateway. Every model call goes through here.
// Rate gate (shared NVIDIA account), timeout, bounded queue, approved
// fallback, serving-model recording, provider-egress validation: reading
// permission does NOT authorise sending content to a hosted provider.
import { createHash } from 'node:crypto';
import { AppError } from '../common/errors.js';
import { EMBEDDING_PROFILE } from './embedding-profile.js';
import { publishSafe, makeEvent } from '../common/events.js';

export interface EgressPolicy {
  approvedEndpoints: string[];        // exact endpoint IDs/URLs
  approvedContentClasses: string[];   // Access Classes permitted for egress
  approvedModels: string[];           // chat models + embedding model
  fallbackModels: string[];
  syntheticOnly?: boolean;            // fixture/integration check mode
}
export interface DeltaMeta { sequence: number; chars: number }
export interface ChatRequest { messages: { role: string; content: string }[]; model?: string; contentClass?: string; synthetic?: boolean; signal?: AbortSignal; onDelta?: (meta: DeltaMeta) => void }
export interface ChatResult { text: string; servingModel: string; fallbackUsed?: boolean }
export interface EmbedRequest { inputs: string[]; inputType: 'passage' | 'query'; contentClass?: string; synthetic?: boolean; signal?: AbortSignal }
export interface Gateway { chat(req: ChatRequest): Promise<ChatResult>; embed(req: EmbedRequest): Promise<number[][]> }

export class RateGate {
  private tokens: number; private last = Date.now();
  constructor(private readonly capacity = 10, private readonly refillPerSec = 5) { this.tokens = capacity; }
  async acquire(): Promise<void> {
    while (true) {
      const now = Date.now();
      this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec); this.last = now;
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}
export interface QueuedGatewayOptions { fallbackModels?: string[]; eventBus?: import('../common/events.js').EventBus }
export class QueuedGateway implements Gateway {
  private chain: Promise<void> = Promise.resolve();
  private queuedCount = 0;
  private readonly fallbackModels: string[];
  private readonly eventBus?: import('../common/events.js').EventBus | undefined;
  private modelStatus: string | null = null;
  constructor(private readonly inner: Gateway, private readonly gate = new RateGate(), private readonly maxQueue = 50, private readonly timeoutMs = 10000, opts: QueuedGatewayOptions = {}) {
    this.fallbackModels = opts.fallbackModels ?? [];
    this.eventBus = opts.eventBus;
  }
  // Emit model.status only on state transitions, never on every call.
  private setModelStatus(status: 'available' | 'degraded' | 'down' | 'fallback'): void {
    if (this.modelStatus === status) return; this.modelStatus = status;
    publishSafe(this.eventBus, makeEvent('model.status', { data: { status } }));
  }
  private async runWithTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try { return await fn(ctl.signal); } catch (e) {
      if (ctl.signal.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      throw e;
    } finally { clearTimeout(timer); }
  }
  private enqueue<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    // Queue bound checked BEFORE incrementing / accepting the request.
    if (this.queuedCount >= this.maxQueue) throw new AppError('rate_limited', 'Gateway queue full');
    this.queuedCount++;
    const run = async (): Promise<T> => {
      await this.gate.acquire();
      return this.runWithTimeout(fn);
    };
    const result = this.chain.then(run, run);
    this.chain = result.then(() => undefined, () => undefined);
    return result.finally(() => { this.queuedCount--; });
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    const models = [...new Set([req.model, ...this.fallbackModels].filter((m): m is string => !!m))];
    let lastErr: unknown;
    for (let i = 0; i < models.length; i++) {
      try {
        const model = models[i]!;
        const result = await this.enqueue((signal) => this.inner.chat({ ...req, model, signal }));
        this.setModelStatus(i > 0 ? 'fallback' : 'available');
        return { ...result, servingModel: result.servingModel || model, fallbackUsed: i > 0 };
      } catch (e) { lastErr = e; if (i === models.length - 1) { this.setModelStatus('down'); throw e; } }
    }
    this.setModelStatus('down');
    throw lastErr ?? new AppError('provider_unavailable', 'Provider unavailable');
  }
  async embed(req: EmbedRequest): Promise<number[][]> {
    // Single attempt through the queue; chat carries the fallback chain.
    return this.enqueue((signal) => this.inner.embed({ ...req, signal }));
  }
}
export function validateEgress(policy: EgressPolicy, opts: { endpoint: string; model: string; contentClass?: string; synthetic?: boolean }): void {
  if (!policy.approvedEndpoints.includes(opts.endpoint)) throw new AppError('provider_unavailable', 'Endpoint not approved');
  if (!policy.approvedModels.includes(opts.model)) throw new AppError('provider_unavailable', 'Model not approved');
  if (policy.syntheticOnly && !opts.synthetic) throw new AppError('provider_unavailable', 'Provider approved for synthetic inputs only');
  if (opts.contentClass && !isContentClassEgressEligible(policy, opts.contentClass)) throw new AppError('provider_unavailable', 'Content class not approved for provider egress');
}
// Egress eligibility is separate from read ability: a class being readable
// by a caller does not imply the hosted provider may receive it.
export function isContentClassEgressEligible(policy: EgressPolicy, contentClass: string): boolean {
  return policy.approvedContentClasses.includes(contentClass);
}
export function egressEligibleClasses(policy: EgressPolicy): string[] { return [...policy.approvedContentClasses]; }

// Production OpenAI-compatible gateway (chat + embeddings) over fetch.
export interface HttpGatewayOptions {
  baseUrl: string; apiKey?: string; chatModel: string; embedModel: string;
  fetchFn?: typeof fetch;
}
export class HttpGateway implements Gateway {
  private readonly fetchFn: typeof fetch;
  constructor(private readonly opts: HttpGatewayOptions) { this.fetchFn = opts.fetchFn ?? fetch; }
  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (this.opts.apiKey) h.authorization = `Bearer ${this.opts.apiKey}`;
    return h;
  }
  private async post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.opts.baseUrl.replace(/\/$/, '')}${path}`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body), ...(signal ? { signal } : {}) });
    } catch (e) {
      if (signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      throw new AppError('provider_unavailable', `Provider request failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    if (!res.ok) throw new AppError('provider_unavailable', `Provider returned ${res.status}`);
    return res.json() as Promise<T>;
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    const model = req.model ?? this.opts.chatModel;
    const data = await this.post<{ choices?: { message?: { content?: string } }[]; model?: string }>('/chat/completions', { model, messages: req.messages }, req.signal);
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new AppError('provider_unavailable', 'Provider returned no chat text');
    return { text, servingModel: data.model ?? model };
  }
  async embed(req: EmbedRequest): Promise<number[][]> {
    const data = await this.post<{ data?: { index: number; embedding: number[] }[] }>('/embeddings', { model: this.opts.embedModel, input: req.inputs, input_type: req.inputType }, req.signal);
    if (!Array.isArray(data.data)) throw new AppError('provider_unavailable', 'Provider returned no embeddings');
    return [...data.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}
// Deterministic fixture gateway: no network. Embeddings are normalised
// hash-based vectors (test data only, never a substitute for the profile).
export class FixtureGateway implements Gateway {
  readonly calls: { kind: string; contentClass?: string; synthetic?: boolean; signal?: boolean }[] = [];
  private dim = EMBEDDING_PROFILE.dimensions;
  async chat(req: ChatRequest): Promise<ChatResult> {
    if (req.signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
    this.calls.push({ kind: 'chat', ...(req.contentClass !== undefined ? { contentClass: req.contentClass } : {}), ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}), signal: !!req.signal });
    const last = req.messages[req.messages.length - 1]?.content ?? '';
    const text = `Fixture answer for: ${last.slice(0, 120)}`;
    // Fake streaming only: emit metadata (sequence/chars), never prose.
    if (req.onDelta) req.onDelta({ sequence: 0, chars: text.length });
    return { text, servingModel: req.model ?? 'fixture-chat-1' };
  }
  async embed(req: EmbedRequest): Promise<number[][]> {
    if (req.signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
    this.calls.push({ kind: 'embed', ...(req.contentClass !== undefined ? { contentClass: req.contentClass } : {}), ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}), signal: !!req.signal });
    return req.inputs.map((input) => {
      const vec = new Array<number>(this.dim).fill(0);
      for (const token of input.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
        const h = createHash('sha256').update(token).digest();
        const idx = h.readUInt32BE(0) % this.dim; vec[idx]! += 1 + (h[4]! % 3);
      }
      const norm = Math.hypot(...vec) || 1; return vec.map((v) => v / norm);
    });
  }
}
export function fixtureEgressPolicy(): EgressPolicy {
  return { approvedEndpoints: ['fixture://local'], approvedContentClasses: ['team', 'workstream', 'restricted'], approvedModels: ['fixture-chat-1', EMBEDDING_PROFILE.model], fallbackModels: ['fixture-chat-1'], syntheticOnly: true };
}
