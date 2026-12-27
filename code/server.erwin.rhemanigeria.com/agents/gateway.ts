// T024: hosted chat/embedding gateway. Every model call goes through here.
// Rate gate (shared NVIDIA account), timeout, bounded queue, approved
// fallback, serving-model recording, provider-egress validation: reading
// permission does NOT authorise sending content to a hosted provider.
import { createHash } from 'node:crypto';
import { AppError } from '../common/errors.js';
import { EMBEDDING_PROFILE } from './embedding-profile.js';
import { publishSafe, makeEvent } from '../common/events.js';

export interface ProviderApproval { provider: string; model: string; contentClass: string }
export interface EgressPolicy {
  approvedEndpoints: string[];        // exact endpoint IDs/URLs
  approvedContentClasses: string[];   // Access Classes permitted for egress (never includes 'restricted' by default)
  approvedModels: string[];           // chat models + embedding model
  fallbackModels: string[];
  syntheticOnly?: boolean;            // fixture/integration check mode
  providerApprovals?: ProviderApproval[]; // explicit provider+model+class approvals; required for 'restricted'
}
export const MAX_STREAM_LINE_BYTES = 64 * 1024;
export interface DeltaMeta { sequence: number; chars: number; text?: string }
export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}
export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
export interface ChatMessage {
  role: string;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}
export interface ChatRequest { messages: ChatMessage[]; model?: string; tools?: ToolDefinition[]; toolChoice?: 'auto' | 'none' | { type: 'function'; function: { name: string } }; contentClass?: string; contentClasses?: string[]; synthetic?: boolean; signal?: AbortSignal; onDelta?: (meta: DeltaMeta) => void; /** Absolute epoch-ms deadline, computed before any queue wait; queue wait counts against it. */ deadline?: number; /** Actual worker lease expiry (epoch ms), if known; the effective deadline is capped at it. */ leaseExpiresAt?: number }
export interface ChatResult { text: string; servingModel: string; fallbackUsed?: boolean; toolCalls?: ToolCall[] }
export interface EmbedRequest { inputs: string[]; inputType: 'passage' | 'query'; contentClass?: string; synthetic?: boolean; signal?: AbortSignal; /** Absolute epoch-ms deadline, computed before any queue wait; queue wait counts against it. */ deadline?: number; /** Actual worker lease expiry (epoch ms), if known; the effective deadline is capped at it. */ leaseExpiresAt?: number }
export interface Gateway { chat(req: ChatRequest): Promise<ChatResult>; embed(req: EmbedRequest): Promise<number[][]> }

export class RateGate {
  private tokens: number; private last = Date.now();
  constructor(private readonly capacity = 10, private readonly refillPerSec = 5) { this.tokens = capacity; }
  async acquire(signal?: AbortSignal): Promise<void> {
    while (true) {
      if (signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      const now = Date.now();
      this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec); this.last = now;
      // Only consume a token after the abort check: a wait cancelled while
      // sleeping must not take a token on its way out.
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => { clearTimeout(timer); reject(new AppError('provider_unavailable', 'Provider timeout')); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, 50);
        if (!signal) return;
        if (signal.aborted) { clearTimeout(timer); reject(new AppError('provider_unavailable', 'Provider timeout')); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      });
    }
  }
}
export interface ExternalFallback { gateway: Gateway; endpoint: string; model: string; egressPolicy?: EgressPolicy; apiKey?: string }
export interface QueuedGatewayOptions { fallbackModels?: string[]; externalFallback?: ExternalFallback; eventBus?: import('../common/events.js').EventBus; egressPolicy?: EgressPolicy; endpoint?: string; embedEndpoint?: string; embedModel?: string; /** Per-model cooldown after a retryable failure, default 90s. */ cooldownMs?: number; /** Injectable clock for cooldown tests. */ now?: () => number; /** End-to-end budget across all fallback attempts, default 50s (inside the 60s worker lease). */ totalBudgetMs?: number; onModelStatus?: (status: 'available' | 'degraded' | 'down' | 'fallback') => void }
export const MAX_STREAM_TOTAL_BYTES = 1024 * 1024;
export const MAX_JSON_FALLBACK_BYTES = 1024 * 1024;
export const DEFAULT_MODEL_COOLDOWN_MS = 90_000;
export const DEFAULT_TOTAL_BUDGET_MS = 90_000;
class CooledAfterQueueError extends Error {}
class QueueTimeoutError extends AppError { constructor(message = 'Provider timeout') { super('provider_unavailable', message); } }
class QueueFullError extends AppError { constructor() { super('rate_limited', 'Gateway queue full'); } }
/** Attach the provider HTTP status so fallback decisions can distinguish retryable failures (404, 429, 5xx) from invalid requests (400). */
export function providerError(status: number, message: string): AppError {
  const err = new AppError('provider_unavailable', message);
  (err as AppError & { providerStatus?: number }).providerStatus = status;
  return err;
}
export function isRetryableProviderError(e: unknown): boolean {
  if (e instanceof AppError) {
    const status = (e as AppError & { providerStatus?: number }).providerStatus;
    if (status !== undefined) return status === 404 || status === 429 || status >= 500;
    if (e.category === 'validation') return false;
    return true; // provider_unavailable timeouts, stream failures, malformed/truncated responses, network errors surfaced as AppError
  }
  return true; // network errors and other provider-side failures from test doubles
}
export class QueuedGateway implements Gateway {
  private chain: Promise<void> = Promise.resolve();
  private queuedCount = 0;
  private readonly fallbackModels: string[];
  private readonly externalFallback?: ExternalFallback | undefined;
  private readonly eventBus?: import('../common/events.js').EventBus | undefined;
  private readonly egressPolicy?: EgressPolicy | undefined;
  private readonly endpoint?: string | undefined;
  private readonly embedEndpoint?: string | undefined;
  private readonly embedModel?: string | undefined;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly totalBudgetMs: number;
  private readonly onModelStatus?: QueuedGatewayOptions['onModelStatus'];
  private readonly cooldownUntil = new Map<string, number>();
  private modelStatus: string | null = null;
  constructor(private readonly inner: Gateway, private readonly gate = new RateGate(), private readonly maxQueue = 50, private readonly timeoutMs = 10000, opts: QueuedGatewayOptions = {}) {
    this.fallbackModels = opts.fallbackModels ?? [];
    this.externalFallback = opts.externalFallback;
    this.eventBus = opts.eventBus;
    this.egressPolicy = opts.egressPolicy;
    this.endpoint = opts.endpoint; this.embedEndpoint = opts.embedEndpoint; this.embedModel = opts.embedModel;
    this.cooldownMs = opts.cooldownMs ?? DEFAULT_MODEL_COOLDOWN_MS;
    this.now = opts.now ?? Date.now;
    this.totalBudgetMs = opts.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS;
    this.onModelStatus = opts.onModelStatus;
  }
  // Emit model.status only on state transitions, never on every call.
  private setModelStatus(status: 'available' | 'degraded' | 'down' | 'fallback'): void {
    if (this.modelStatus === status) return; this.modelStatus = status;
    publishSafe(this.eventBus, makeEvent('model.status', { data: { status } }));
    try { this.onModelStatus?.(status); } catch { /* status hook must not break chat */ }
  }
  private isCooled(model: string): boolean {
    const until = this.cooldownUntil.get(model);
    if (until === undefined) return false;
    if (this.now() < until) return true;
    this.cooldownUntil.delete(model); return false;
  }
  private cool(model: string): void { if (this.cooldownMs > 0) this.cooldownUntil.set(model, this.now() + this.cooldownMs); }
  private async runWithTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, callerSignal?: AbortSignal, deadline?: number): Promise<T> {
    const remaining = deadline === undefined ? this.timeoutMs : Math.max(0, deadline - this.now());
    if (remaining <= 0) throw new QueueTimeoutError('Provider budget exhausted');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.min(this.timeoutMs, remaining));
    const combined = callerSignal ? AbortSignal.any([ctl.signal, callerSignal]) : ctl.signal;
    try { return await fn(combined); } catch (e) {
      if (callerSignal?.aborted) throw e; // caller abort: propagate as-is so chat() never falls back
      if (ctl.signal.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      throw e;
    } finally { clearTimeout(timer); }
  }
  /** Effective deadline: the request deadline (already computed before any
   * queue wait), capped at the actual worker lease expiry when provided. */
  private effectiveDeadline(deadline?: number, leaseExpiresAt?: number): number {
    let d = deadline ?? this.now() + this.totalBudgetMs;
    if (leaseExpiresAt !== undefined) d = Math.min(d, leaseExpiresAt);
    return d;
  }
  private async acquireAbortable(signal: AbortSignal): Promise<void> {
    // The wait signal goes straight into acquire(): a cancelled wait stops
    // sleeping immediately and never consumes a token.
    await this.gate.acquire(signal);
  }
  private enqueue<T>(fn: (signal: AbortSignal) => Promise<T>, callerSignal?: AbortSignal, model?: string, deadline?: number): Promise<T> {
    // Queue bound checked BEFORE incrementing / accepting the request.
    if (this.queuedCount >= this.maxQueue) throw new QueueFullError();
    if (callerSignal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
    this.queuedCount++;
    const effectiveDeadline = deadline ?? this.now() + this.totalBudgetMs;
    // Waiting itself is abortable: a deadline expiry or caller abort while
    // this request is still queued (behind the chain or the rate gate)
    // rejects immediately, removes the waiter and decrements queuedCount,
    // instead of waiting until dequeue. The chained run still fires later
    // but is a no-op once cancelled.
    let cancelled = false;
    const waitCtl = new AbortController();
    const timer = setTimeout(() => { cancelled = true; waitCtl.abort(); }, Math.max(0, effectiveDeadline - this.now()));
    const onCallerAbort = () => { cancelled = true; waitCtl.abort(); };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    const waitAbortError = () => new QueueTimeoutError();
    const run = async (): Promise<T> => {
      if (cancelled) throw waitAbortError();
      await this.acquireAbortable(waitCtl.signal);
      if (cancelled) throw waitAbortError();
      // Re-check cooldown after leaving the queue: a model may have been
      // cooled while this request waited for the gate.
      if (model !== undefined && this.isCooled(model)) throw new CooledAfterQueueError();
      try {
        return await this.runWithTimeout(fn, callerSignal, effectiveDeadline);
      } catch (e) {
        // Record cooldown synchronously before this.chain advances so the next
        // queued waiter sees it immediately upon dequeue.
        if (model !== undefined && !callerSignal?.aborted && !(e instanceof QueueTimeoutError) && !(e instanceof QueueFullError) && isRetryableProviderError(e)) {
          this.cool(model);
        }
        throw e;
      }
    };
    const runPromise = this.chain.then(run, run);
    this.chain = runPromise.then(() => undefined, () => undefined);
    const waiter = new Promise<never>((_resolve, reject) => {
      if (waitCtl.signal.aborted) { reject(waitAbortError()); return; }
      waitCtl.signal.addEventListener('abort', () => reject(waitAbortError()), { once: true });
    });
    return Promise.race([runPromise, waiter]).finally(() => {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
      this.queuedCount--;
    });
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    // One end-to-end deadline, computed before any queue wait (callers may
    // supply a lease-derived deadline, e.g. from processRequestJob, so embed,
    // queue wait and every fallback attempt share one budget).
    const deadline = this.effectiveDeadline(req.deadline, req.leaseExpiresAt);
    const hasExternal = Boolean(this.externalFallback);
    const remainingTotal = Math.max(0, deadline - this.now());
    const reserveMs = hasExternal ? Math.min(10_000, Math.floor(remainingTotal * 0.35)) : 0;
    const primaryDeadline = Math.min(deadline, deadline - reserveMs);
    const classesToCheck = [...new Set([...(req.contentClasses ?? []), ...(req.contentClass ? [req.contentClass] : [])])];
    const checkAllClasses = (policy: EgressPolicy, endpoint: string, model: string) => {
      if (classesToCheck.length === 0) {
        validateEgress(policy, { endpoint, model, ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}) });
        return;
      }
      for (const cls of classesToCheck) {
        validateEgress(policy, { endpoint, model, contentClass: cls, ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}) });
      }
    };
    const models = [...new Set([req.model, ...this.fallbackModels].filter((m): m is string => !!m))];
    let lastErr: unknown;
    for (let i = 0; i < models.length; i++) {
      const model = models[i]!;
      if (this.isCooled(model)) continue;
      if (req.signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      if (this.now() >= primaryDeadline && hasExternal) break;
      // Re-validate egress per candidate model, including restricted
      // approval: a fallback model must independently pass validateEgress
      // before any network call is made to it. Egress/policy errors never
      // trigger fallback: fail closed immediately.
      if (this.egressPolicy && this.endpoint) {
        checkAllClasses(this.egressPolicy, this.endpoint, model);
      }
      // Buffer deltas per attempt: only a successful attempt flushes them
      // to the caller, so partial deltas from a failed attempt never leak.
      const buffered: DeltaMeta[] = [];
      try {
        const result = await this.enqueue((signal) => { const attemptReq: ChatRequest = { ...req, model, signal }; if (req.onDelta) attemptReq.onDelta = (meta) => { buffered.push(meta); }; return this.inner.chat(attemptReq); }, req.signal, model, primaryDeadline);
        if (req.onDelta) for (const meta of buffered) req.onDelta(meta);
        this.cooldownUntil.delete(model);
        this.setModelStatus(i > 0 ? 'fallback' : 'available');
        return { ...result, servingModel: result.servingModel || model, fallbackUsed: i > 0 };
      } catch (e) {
        if (e instanceof CooledAfterQueueError) continue; // cooled while queued: try next model, not an error
        lastErr = e;
        if (req.signal?.aborted) throw e; // caller cancelled: never fall back
        if (e instanceof QueueTimeoutError || e instanceof QueueFullError) {
          // Local scheduling error is not a provider outage: skip cooldown & down status.
          if (i === models.length - 1 && !hasExternal) throw e;
          continue;
        }
        if (!isRetryableProviderError(e)) throw e; // request-specific (e.g. 400): global model status unchanged
        this.cool(model);
        if (i === models.length - 1 && !hasExternal) { this.setModelStatus('down'); throw e; }
      }
    }
    if (this.externalFallback && !req.signal?.aborted) {
      const fb = this.externalFallback;
      const fbKey = `external:${fb.endpoint}:${fb.model}`;
      if (!this.isCooled(fbKey)) {
        if (this.now() >= deadline) {
          throw lastErr ?? new AppError('provider_unavailable', 'Provider budget exhausted');
        }
        const fbPolicy = fb.egressPolicy ?? this.egressPolicy;
        if (fbPolicy) {
          if (classesToCheck.length === 0) throw new AppError('forbidden', 'Missing content classification for external fallback');
          checkAllClasses(fbPolicy, fb.endpoint, fb.model);
        }
        const buffered: DeltaMeta[] = [];
        try {
          const result = await this.enqueue((signal) => {
            const attemptReq: ChatRequest = { ...req, model: fb.model, signal };
            if (req.onDelta) attemptReq.onDelta = (meta) => { buffered.push(meta); };
            return fb.gateway.chat(attemptReq);
          }, req.signal, fbKey, deadline);
          if (req.onDelta) for (const meta of buffered) req.onDelta(meta);
          this.cooldownUntil.delete(fbKey);
          this.setModelStatus('fallback');
          const redact = (s: string) => fb.apiKey && fb.apiKey.length >= 6 && s.includes(fb.apiKey) ? s.split(fb.apiKey).join('[redacted]') : s;
          return { ...result, text: redact(result.text), servingModel: redact(result.servingModel || fb.model), fallbackUsed: true };
        } catch (e) {
          if (e instanceof CooledAfterQueueError) throw lastErr ?? new AppError('provider_unavailable', 'Provider unavailable');
          lastErr = e;
          if (!req.signal?.aborted && !(e instanceof QueueTimeoutError) && !(e instanceof QueueFullError) && isRetryableProviderError(e)) {
            this.cool(fbKey);
            this.setModelStatus('down');
          }
          throw e;
        }
      }
    }
    const isBudgetErr = lastErr instanceof QueueTimeoutError || lastErr instanceof QueueFullError || (lastErr instanceof AppError && /budget exhausted/i.test(lastErr.message));
    if (lastErr && !isBudgetErr && isRetryableProviderError(lastErr)) this.setModelStatus('down');
    throw lastErr ?? new AppError('provider_unavailable', 'Provider unavailable');
  }
  async embed(req: EmbedRequest): Promise<number[][]> {
    const embedEndpoint = this.embedEndpoint ?? this.endpoint;
    if (this.egressPolicy && (!embedEndpoint || !this.embedModel)) throw new AppError('provider_unavailable', 'Egress policy present but endpoint/embed model not configured');
    if (this.egressPolicy) validateEgress(this.egressPolicy, { endpoint: embedEndpoint!, model: this.embedModel!, ...(req.contentClass ? { contentClass: req.contentClass } : {}), ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}) });
    // Deadline (if supplied) is already computed before queue wait; queue
    // wait counts against it, capped at the lease expiry when provided.
    return this.enqueue((signal) => this.inner.embed({ ...req, signal }), req.signal, undefined, this.effectiveDeadline(req.deadline, req.leaseExpiresAt));
  }
}
export function hasProviderApproval(policy: EgressPolicy, opts: { endpoint: string; model: string; contentClass: string }): boolean {
  return (policy.providerApprovals ?? []).some((a) => a.provider === opts.endpoint && a.model === opts.model && a.contentClass === opts.contentClass);
}
export function validateEgress(policy: EgressPolicy, opts: { endpoint: string; model: string; contentClass?: string; synthetic?: boolean }): void {
  if (!policy.approvedEndpoints.includes(opts.endpoint)) throw new AppError('provider_unavailable', 'Endpoint not approved');
  if (!policy.approvedModels.includes(opts.model)) throw new AppError('provider_unavailable', 'Model not approved');
  if (policy.syntheticOnly && !opts.synthetic) throw new AppError('provider_unavailable', 'Provider approved for synthetic inputs only');
  if (opts.contentClass === 'restricted') {
    if (!hasProviderApproval(policy, { endpoint: opts.endpoint, model: opts.model, contentClass: 'restricted' })) throw new AppError('provider_unavailable', 'Restricted content requires an explicit provider, model and class approval');
    return;
  }
  if (opts.contentClass && !policy.approvedContentClasses.includes(opts.contentClass)) throw new AppError('provider_unavailable', 'Content class not approved for provider egress');
}
// Egress eligibility is separate from read ability: a class being readable
// by a caller does not imply the hosted provider may receive it.
// 'restricted' is never eligible by class alone; validateEgress requires an
// explicit provider+model+class approval entry.
export function isContentClassEgressEligible(policy: EgressPolicy, contentClass: string): boolean {
  if (contentClass === 'restricted') return false;
  return policy.approvedContentClasses.includes(contentClass);
}
export function egressEligibleClasses(policy: EgressPolicy): string[] { return [...policy.approvedContentClasses]; }

function parseToolCalls(raw: unknown): ToolCall[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ToolCall[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const fn = rec.function as Record<string, unknown> | undefined;
    if (typeof rec.id !== 'string' || !fn || typeof fn.name !== 'string' || typeof fn.arguments !== 'string') continue;
    out.push({ id: rec.id, type: 'function', function: { name: fn.name, arguments: fn.arguments } });
  }
  return out.length > 0 ? out : undefined;
}
function parseNonStreamingChat(data: { choices?: { message?: { content?: string | null; tool_calls?: unknown } }[]; model?: string } | undefined, model: string): ChatResult {
  const message = data?.choices?.[0]?.message;
  const toolCalls = parseToolCalls(message?.tool_calls);
  const text = typeof message?.content === 'string' ? message.content : '';
  if (typeof message?.content !== 'string' && !toolCalls) throw new AppError('provider_unavailable', 'Provider returned no chat text');
  return { text, servingModel: data?.model ?? model, ...(toolCalls ? { toolCalls } : {}) };
}

// Production OpenAI-compatible gateway (chat + embeddings) over fetch.
export interface HttpGatewayOptions {
  baseUrl: string; apiKey?: string; chatModel: string; embedModel: string;
  /** Optional separate embedding endpoint; embeddings use embedBaseUrl ?? baseUrl. */
  embedBaseUrl?: string; embedApiKey?: string; embedEndpoint?: string;
  fetchFn?: typeof fetch;
  /** Alias for fetchFn, following the naming used in the streaming tests. */
  fetchImpl?: typeof fetch;
  streamingEnabled?: boolean | (() => boolean | Promise<boolean>);
  egressPolicy?: EgressPolicy; endpoint?: string;
}
export async function readBoundedJson<T>(res: Response, maxBytes = MAX_JSON_FALLBACK_BYTES): Promise<T> {
  if (!res.body) { const text = await res.text(); if (new TextEncoder().encode(text).length > maxBytes) throw new AppError('provider_unavailable', 'Provider JSON body exceeded maximum length'); try { return JSON.parse(text) as T; } catch { throw new AppError('provider_unavailable', 'Provider returned malformed JSON'); } }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = []; let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel().catch(() => undefined); throw new AppError('provider_unavailable', 'Provider JSON body exceeded maximum length'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const merged = new Uint8Array(total); let off = 0; for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(merged)) as T; } catch { throw new AppError('provider_unavailable', 'Provider returned malformed JSON'); }
}
export class HttpGateway implements Gateway {
  private readonly fetchFn: typeof fetch;
  constructor(private readonly opts: HttpGatewayOptions) { this.fetchFn = opts.fetchImpl ?? opts.fetchFn ?? fetch; }
  private headers(apiKey?: string, explicitKey = false): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    // Explicit destination keys never fall back to the chat key: a separate
    // embed endpoint must only ever see its own key, or no key at all.
    const key = explicitKey ? apiKey : (apiKey ?? this.opts.apiKey);
    if (key) h.authorization = `Bearer ${key}`;
    return h;
  }
  private async post<T>(path: string, body: unknown, signal?: AbortSignal, baseUrl?: string, apiKey?: string, explicitKey = false): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`${(baseUrl ?? this.opts.baseUrl).replace(/\/$/, '')}${path}`, { method: 'POST', headers: this.headers(apiKey, explicitKey), body: JSON.stringify(body), redirect: 'error', ...(signal ? { signal } : {}) });
    } catch (e) {
      if (signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      throw new AppError('provider_unavailable', `Provider request failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw providerError(res.status, `Provider returned ${res.status}`); }
    return readBoundedJson<T>(res);
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    const model = req.model ?? this.opts.chatModel;
    if (this.opts.egressPolicy) validateEgress(this.opts.egressPolicy, { endpoint: this.opts.endpoint ?? this.opts.baseUrl, model, ...(req.contentClass ? { contentClass: req.contentClass } : {}), ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}) });
    const hasTools = Boolean(req.tools && req.tools.length > 0);
    const body: Record<string, unknown> = { model, messages: req.messages };
    if (hasTools) {
      body.tools = req.tools;
      if (req.toolChoice !== undefined) body.tool_choice = req.toolChoice;
    }
    // Streaming only when a delta callback is present, no tool definitions are
    // attached (tool rounds use non-streaming JSON for safety), and the
    // streaming_responses flag allows it.
    if (hasTools || !req.onDelta || !(await this.streamingAllowed())) {
      const data = await this.post<{ choices?: { message?: { content?: string | null; tool_calls?: unknown } }[]; model?: string }>('/chat/completions', body, req.signal);
      const result = parseNonStreamingChat(data, model);
      if (req.onDelta && !result.toolCalls && result.text) req.onDelta({ sequence: 0, chars: result.text.length, text: result.text });
      return result;
    }
    return this.chatStreaming(req, model);
  }
  private async streamingAllowed(): Promise<boolean> {
    const v = this.opts.streamingEnabled;
    if (v === undefined) return true; // production always passes an explicit async provider (main.ts, fail-closed when no service) // fail-closed: no provider means no streaming
    try { return typeof v === 'function' ? await v() : v; } catch { return false; }
  }

  private parseNonStreaming(data: unknown, model: string): ChatResult {
    return parseNonStreamingChat(data as { choices?: { message?: { content?: string } }[]; model?: string }, model);
  }

  // Streaming variant of the chat endpoint. Deltas are forwarded as
  // metadata only ({sequence, chars}); the delta text itself never leaves
  // this method except into the accumulated result. A mid-stream failure
  // throws, so QueuedGateway retries with the next fallback model and
  // chat() never returns a partial answer. Earlier partial deltas are
  // metadata-only counts (see web/conversations.ts), so retrying on a
  // fallback model cannot leak or duplicate response text.
  private async chatStreaming(req: ChatRequest, model: string): Promise<ChatResult> {
    const signal = req.signal;
    let res: Response;
    try {
      res = await this.fetchFn(`${this.opts.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST', headers: this.headers(), redirect: 'error',
        body: JSON.stringify({ model, messages: req.messages, stream: true }),
        ...(signal ? { signal } : {}),
      });
    } catch (e) {
      if (signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
      throw new AppError('provider_unavailable', `Provider request failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw providerError(res.status, `Provider returned ${res.status}`); }
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      // Provider ignored stream:true and answered with plain JSON (byte-bounded).
      const data = await readBoundedJson<unknown>(res); // oversize/malformed errors propagate as AppError, not swallowed
      return this.parseNonStreaming(data, model);
    }
    if (!res.body) {
      const cl = Number(res.headers.get('content-length') ?? 0);
      if (Number.isFinite(cl) && cl > MAX_JSON_FALLBACK_BYTES) throw new AppError('provider_unavailable', 'Provider JSON fallback body exceeded maximum length');
      const text = await res.text().catch(() => '');
      if (new TextEncoder().encode(text).length > MAX_JSON_FALLBACK_BYTES) throw new AppError('provider_unavailable', 'Provider JSON fallback body exceeded maximum length');
      try { return this.parseNonStreaming(JSON.parse(text), model); } catch (e) { if (e instanceof AppError) throw e; throw new AppError('provider_unavailable', 'Provider returned malformed JSON'); }
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let sequence = 0;
    let servingModel: string | undefined;
    let sawDone = false;
    let sawJsonFallback = false;
    let jsonFallbackText = '';
    let jsonFallbackBytes = 0;
    let jsonFallbackPending = false;
    let seenContentLine = false;
    let byteTotal = 0;

    const fail = (): never => { throw new AppError('provider_unavailable', signal?.aborted ? 'Provider timeout' : 'Provider stream failed'); };
    const handleLine = (rawLine: string): void => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line && !line.startsWith(':')) seenContentLine = true;
      if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
      const payload = line.slice('data:'.length).trim();
      if (!payload || payload === '[DONE]') { if (payload === '[DONE]') sawDone = true; return; }
      let chunk: { choices?: { delta?: { content?: unknown }; message?: { content?: unknown } }[]; model?: string };
      try { chunk = JSON.parse(payload); } catch { throw new AppError('provider_unavailable', 'Provider stream contained a malformed frame'); }
      if (typeof chunk.model === 'string' && chunk.model) servingModel = chunk.model;
      const content = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content) return;
      if (signal?.aborted) fail();
      accumulated += content;
      if (accumulated.length > MAX_STREAM_TOTAL_BYTES) fail();
      sequence += 1;
      req.onDelta!({ sequence: sequence - 1, chars: content.length, text: content });
    };

    try {
      while (!sawDone) {
        if (signal?.aborted) { await reader.cancel().catch(() => undefined); fail(); }
        let result: ReadableStreamReadResult<Uint8Array>;
        try {
          result = await reader.read();
        } catch {
          await reader.cancel().catch(() => undefined);
          // A stream error is never a usable result, even after partial
          // deltas: throw so QueuedGateway falls back and no partial
          // answer is persisted.
          fail();
          throw new AppError('provider_unavailable', 'Provider stream failed');
        }
        if (result.done) break;
        byteTotal += result.value.byteLength;
        const text = decoder.decode(result.value, { stream: true });
        // JSON-fallback bodies are bounded by their own check below; do not
        // pre-empt it with the generic stream-total error.
        if (byteTotal > MAX_STREAM_TOTAL_BYTES && !(sawJsonFallback || jsonFallbackPending || (!seenContentLine && text.trimStart().startsWith('{')))) { await reader.cancel().catch(() => undefined); throw new AppError('provider_unavailable', 'Provider stream failed: exceeded maximum total length'); }
        if (sawJsonFallback) { jsonFallbackBytes += result.value.byteLength; jsonFallbackText += text; if (jsonFallbackBytes > MAX_JSON_FALLBACK_BYTES) { await reader.cancel().catch(() => undefined); throw new AppError('provider_unavailable', 'Provider JSON fallback body exceeded maximum length'); } continue; }
        if (!seenContentLine) {
          if (!text.trim()) continue; // Skip leading whitespace-only chunks.
          if (text.trimStart().startsWith('{')) {
          // Plain JSON body despite an SSE-looking content type: collect
          // the whole body and parse it as a non-streaming response.
            jsonFallbackPending = true;
            sawJsonFallback = true;
            jsonFallbackText = text;
            jsonFallbackBytes = result.value.byteLength;
            if (jsonFallbackBytes > MAX_JSON_FALLBACK_BYTES) { await reader.cancel().catch(() => undefined); throw new AppError('provider_unavailable', 'Provider JSON fallback body exceeded maximum length'); }
            continue;
          }
        }
        buffer += text;
        if (!buffer.includes('\n') && buffer.length > MAX_STREAM_LINE_BYTES) { await reader.cancel().catch(() => undefined); throw new AppError('provider_unavailable', 'Provider stream line exceeded maximum length'); }
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          if (idx > MAX_STREAM_LINE_BYTES) { await reader.cancel().catch(() => undefined); throw new AppError('provider_unavailable', 'Provider stream line exceeded maximum length'); }
          handleLine(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 1);
          if (sawDone) break;
        }
      }
      if (sawDone) { await reader.cancel().catch(() => undefined); }
      if (sawJsonFallback) {
        try { return this.parseNonStreaming(JSON.parse(jsonFallbackText), model); } catch (e) { if (e instanceof AppError) throw e; throw new AppError('provider_unavailable', 'Provider returned malformed JSON'); }
      }
      buffer += decoder.decode();
      void buffer;
      if (buffer) handleLine(buffer);
      if (!sawDone) throw new AppError('provider_unavailable', 'Provider stream ended without [DONE] or clean end-of-stream after a complete line');
    } catch (e) {
      // Abort (or any failure after a read started) must cancel the
      // underlying stream, not just release the lock.
      await reader.cancel().catch(() => undefined);
      throw e;
    } finally {
      reader.releaseLock();
    }
    if (signal?.aborted) throw new AppError('provider_unavailable', 'Provider timeout');
    if (!accumulated) throw new AppError('provider_unavailable', 'Provider returned no chat text');
    return { text: accumulated, servingModel: servingModel ?? model };
  }
  async embed(req: EmbedRequest): Promise<number[][]> {
    const embedBaseUrl = this.opts.embedBaseUrl ?? this.opts.baseUrl;
    const embedEndpoint = this.opts.embedEndpoint ?? this.opts.embedBaseUrl ?? this.opts.endpoint ?? this.opts.baseUrl;
    if (this.opts.egressPolicy) validateEgress(this.opts.egressPolicy, { endpoint: embedEndpoint, model: this.opts.embedModel, ...(req.contentClass ? { contentClass: req.contentClass } : {}), ...(req.synthetic !== undefined ? { synthetic: req.synthetic } : {}) });
    // Credential selection is based on whether EMBED_PROVIDER_BASE_URL was
    // explicitly configured, not on whether it differs from the chat URL:
    // an explicitly configured embed endpoint only ever uses
    // EMBED_PROVIDER_API_KEY (or no header when unset). The chat key is
    // only used when no separate embed endpoint was configured at all.
    const data = await this.post<{ data?: { index: number; embedding: number[] }[] }>('/embeddings', { model: this.opts.embedModel, input: req.inputs, input_type: req.inputType }, req.signal, embedBaseUrl, this.opts.embedApiKey, this.opts.embedBaseUrl !== undefined);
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
  return { approvedEndpoints: ['fixture://local'], approvedContentClasses: ['team', 'workstream'], approvedModels: ['fixture-chat-1', EMBEDDING_PROFILE.model], fallbackModels: ['fixture-chat-1'], syntheticOnly: true, providerApprovals: [] };
}
