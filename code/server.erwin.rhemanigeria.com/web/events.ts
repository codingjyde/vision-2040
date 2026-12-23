// SSE realtime endpoints. Registered only by startWeb (MODE=web/all);
// worker-only processes never register them. Ownership is rechecked on
// every forwarded event — the bus predicate is a first filter only.
// Auth reuses the injected requireAccount (session resolver); any failure
// becomes 401, matching unauthenticated() in common/errors.ts.
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { notFound, unauthenticated, unavailable } from '../common/errors.js';
import type { FeatureFlagService } from '../repository-service/feature-flags.js';
import { sendError } from './http.js';
import type { EventBus, ErwinEvent } from '../common/events.js';
import type { ConversationStore } from '../repository-service/conversations.js';
import type { ApprovalStore } from '../repository-service/approval.js';

export const DEFAULT_HEARTBEAT_MS = 25000;

export interface EventsDeps {
  bus?: EventBus;
  store?: ConversationStore | undefined;
  approvalStore?: ApprovalStore | undefined;
  heartbeatMs?: number;
  requireAccount(req: FastifyRequest): Promise<{ id: string }>;
  featureFlags?: FeatureFlagService | undefined;
}

async function authAccount(deps: EventsDeps, req: FastifyRequest): Promise<{ id: string }> {
  try { return await deps.requireAccount(req); } catch { throw unauthenticated(); }
}

async function ownsConversation(deps: EventsDeps, accountId: string, conversationId: string): Promise<boolean> {
  if (!deps.store) return false;
  try { await deps.store.getOwned(conversationId, accountId); return true; } catch { return false; }
}

async function isAssignee(deps: EventsDeps, accountId: string, taskId: string): Promise<boolean> {
  if (!deps.approvalStore) return false;
  const t = await deps.approvalStore.getTask(taskId).catch(() => null);
  return !!t && t.assigneeId === accountId;
}

/** Recheck access for a single event before forwarding. Returns false on error. */
export async function recheckEvent(deps: EventsDeps, accountId: string, event: ErwinEvent): Promise<boolean> {
  try {
    switch (event.type) {
      case 'model.status': return true; // global, authenticated users only
      case 'task.created':
      case 'task.updated':
        return event.taskId ? await isAssignee(deps, accountId, event.taskId) : event.accountId === accountId;
      case 'request.queued':
      case 'request.thinking':
      case 'response.delta':
      case 'response.completed':
      case 'response.failed':
        if (event.conversationId) return await ownsConversation(deps, accountId, event.conversationId);
        return event.accountId === accountId;
      default: return false;
    }
  } catch { return false; }
}

function writeSse(res: { write(chunk: string): boolean }, event: ErwinEvent): void {
  res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

function openStream(deps: EventsDeps, req: FastifyRequest, reply: unknown, accountId: string, scope: { conversationId?: string }): void {
  const raw = (reply as { raw: import('node:http').ServerResponse }).raw;
  reply as never;
  (reply as { hijack(): void }).hijack();
  raw.writeHead(200, {
    'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Correlation-Id': req.id,
  });
  const write = (chunk: string) => { try { raw.write(chunk); } catch { /* client gone */ } };
  write(`event: connected\ndata: ${JSON.stringify({ type: 'connected', accountId, timestamp: new Date().toISOString() })}\n\n`);
  const heartbeatMs = deps.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  let closed = false;
  const cleanup = () => {
    if (closed) return; closed = true;
    clearInterval(timer);
    unsubscribe();
  };
  const endStream = () => { cleanup(); try { raw.end(); } catch { /* already ended */ } };
  const timer = setInterval(async () => {
    // Heartbeat recheck: re-resolve session+account; close promptly if invalid.
    try { await deps.requireAccount(req); } catch { endStream(); return; }
    if (!closed) write(`event: heartbeat\ndata: ${JSON.stringify({ type: 'heartbeat', timestamp: new Date().toISOString() })}\n\n`);
  }, heartbeatMs);
  timer.unref?.();
  const unsubscribe = deps.bus
    ? deps.bus.subscribe((e) => e.type === 'session.revoked' ? e.accountId === accountId : (scope.conversationId ? e.conversationId === scope.conversationId : (e.type === 'model.status' || e.accountId === accountId)), (e) => {
        if (e.type === 'session.revoked') { endStream(); return; }
        void (async () => { try { await deps.requireAccount(req); } catch { endStream(); return; } const ok = await recheckEvent(deps, accountId, e); if (ok && !closed) writeSse(raw, e); })();
      })
    : () => undefined;
  raw.on('close', cleanup);
  req.raw.on('close', cleanup);
}

export function registerEventRoutes(app: FastifyInstance, deps: EventsDeps): void {
  app.get('/api/events', async (req, reply) => {
    if (deps.featureFlags && !(await deps.featureFlags.isEnabled('sse_realtime'))) throw unavailable('Realtime events are disabled; use polling');
    const account = await authAccount(deps, req);
    openStream(deps, req, reply, account.id, {});
  });
  app.get('/api/conversations/:id/events', async (req, reply) => {
    if (deps.featureFlags && !(await deps.featureFlags.isEnabled('sse_realtime'))) throw unavailable('Realtime events are disabled; use polling');
    const account = await authAccount(deps, req);
    const { id } = req.params as { id: string };
    if (!(await ownsConversation(deps, account.id, id))) throw notFound('Conversation not found');
    openStream(deps, req, reply, account.id, { conversationId: id });
  });
}

export function createEventsApp(deps: EventsDeps): FastifyInstance {
  const app = Fastify({ logger: false });
  registerEventRoutes(app, deps);
  app.setErrorHandler((err, req, reply) => sendError(err, req, reply));
  return app;
}
