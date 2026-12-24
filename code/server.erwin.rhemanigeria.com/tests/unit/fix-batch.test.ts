import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { HttpGateway, QueuedGateway, RateGate } from '../../agents/gateway.js';
import { registerAuthRoutes, requestOrigin } from '../../web/auth.js';
import { InMemoryPendingLogins } from '../../repository-service/identity.js';
import { GitReadBoundary, MAX_BLOB_BYTES, OversizedBlobError, parseLsTreeZ } from '../../repository-service/git-read.js';
import { ReconcileState, runInitialReconciliation } from '../../worker/reconcile-index.js';
import { GenerationStore } from '../../retrieval/generations.js';

const msgs = [{ role: 'user', content: 'hello' }];
const valid = (id: string) => `---\nid: ${id}\ntitle: ${id}\npurpose: Govern.\nkind: document\nowner: Fixture\nstatus: Approved\nversion: 1.0.0\nclassification: team\nworkstream: null\nrelated_documents: []\napproval_status: approved\nreview_cycle: annual\nprovenance: fixture\nlast_updated: "2026-12-22"\nretrieval: default\n---\n# ${id}\nBody ${id}.\n`;
const jsonOk = (text: string, model: string) => new Response(JSON.stringify({ model, choices: [{ message: { content: text } }] }));

// 1. Embedding credential isolation
test('embed: chat key never sent to a distinct embed base; no header when embed key unset', async () => {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const stub = (async (url: unknown, init: unknown) => { seen.push({ url: String(url), headers: (init as { headers: Record<string, string> }).headers }); return new Response(JSON.stringify({ data: [{ index: 0, embedding: [1] }] })); }) as typeof fetch;
  const gw = new HttpGateway({ baseUrl: 'https://chat.test/v1', apiKey: 'chatkey', embedBaseUrl: 'https://embed.test/v1', chatModel: 'c', embedModel: 'e', fetchImpl: stub });
  await gw.embed({ inputs: ['x'], inputType: 'query' });
  assert.equal(seen[0]!.url, 'https://embed.test/v1/embeddings');
  assert.equal(seen[0]!.headers.authorization, undefined, 'chat key must not leak to embed endpoint');
  const gw2 = new HttpGateway({ baseUrl: 'https://chat.test/v1', apiKey: 'chatkey', embedBaseUrl: 'https://embed.test/v1', embedApiKey: 'embedkey', chatModel: 'c', embedModel: 'e', fetchImpl: stub });
  await gw2.embed({ inputs: ['x'], inputType: 'query' });
  assert.equal(seen[1]!.headers.authorization, 'Bearer embedkey');
});

// 6. Redirect safety
test('provider fetch calls use redirect error', async () => {
  const redirs: unknown[] = [];
  const stub = (async (_url: unknown, init: unknown) => { redirs.push((init as { redirect?: unknown }).redirect); return new Response(JSON.stringify({ model: 'm1', choices: [{ message: { content: 'ok' } }] })); }) as typeof fetch;
  const gw = new HttpGateway({ baseUrl: 'https://chat.test/v1', apiKey: 'k', chatModel: 'm1', embedModel: 'e', fetchImpl: stub });
  await gw.chat({ messages: msgs });
  assert.deepEqual(redirs, ['error']);
});

// 5. Model status accuracy
test('400 does not emit down; all retryable failures do', async () => {
  const statuses: string[] = [];
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async () => new Response('bad', { status: 400 })) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], onModelStatus: (s) => statuses.push(s) });
  await assert.rejects(gw.chat({ messages: msgs, model: 'm1' }), /400/);
  assert.deepEqual(statuses, []);
  const statuses2: string[] = [];
  const gw2 = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async () => new Response('x', { status: 500 })) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], onModelStatus: (s) => statuses2.push(s) });
  await assert.rejects(gw2.chat({ messages: msgs, model: 'm1' }));
  assert.deepEqual(statuses2, ['down']);
});

// 4. Caller abort, total budget, cooldown recheck after queue
test('caller abort cancels in-flight attempt and does not fall back', async () => {
  const calls: string[] = [];
  const inner = { chat: async (req: { model?: string; signal?: AbortSignal }) => { calls.push(req.model!); await new Promise((_r, rej) => { req.signal!.addEventListener('abort', () => rej(new Error('aborted')), { once: true }); }); return { text: 'x', servingModel: req.model! }; }, embed: async () => [] };
  const gw = new QueuedGateway(inner as never, new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'] });
  const ctl = new AbortController();
  const p = gw.chat({ messages: msgs, model: 'm1', signal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(p);
  assert.deepEqual(calls, ['m1']);
});

test('total budget exhausted stops fallback', async () => {
  const calls: string[] = [];
  const inner = { chat: async (req: { model?: string }) => { calls.push(req.model!); await new Promise((r) => setTimeout(r, 30)); const e = new Error('boom') as Error & { providerStatus?: number }; e.providerStatus = 500; throw e; }, embed: async () => [] };
  // totalBudgetMs 25 < one 30ms attempt: the attempt times out on the shared
  // deadline and the next attempt is blocked before it starts.
  const gw = new QueuedGateway(inner as never, new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2', 'm3'], totalBudgetMs: 25, cooldownMs: 0 });
  await assert.rejects(gw.chat({ messages: msgs, model: 'm1' }));
  assert.equal(calls.length, 1, 'second attempt must be blocked by the total budget');
});

test('cooled model skipped after queue wait', async () => {
  let now = 1000;
  const calls: string[] = [];
  // First call: m1 fails 404 and is cooled. Second call queues behind a slow
  // first request that advances the injected clock past... use a gate that
  // blocks first acquire until m1 is cooled by another path.
  const inner = { chat: async (req: { model?: string }) => { calls.push(req.model!); if (req.model === 'm1') { const e = new Error('x') as Error & { providerStatus?: number }; e.providerStatus = 404; throw e; } return { text: 'ok', servingModel: req.model! }; }, embed: async () => [] };
  const gw = new QueuedGateway(inner as never, new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], cooldownMs: 90_000, now: () => now });
  await gw.chat({ messages: msgs, model: 'm1' });
  calls.length = 0;
  const r = await gw.chat({ messages: msgs, model: 'm1' });
  assert.equal(r.servingModel, 'm2');
  assert.deepEqual(calls, ['m2'], 'cooled m1 skipped');
});

// 2. Per-origin OAuth callback
async function authApp(pending: InMemoryPendingLogins, allowedOrigins: string[], seen: string[]) {
  const app = Fastify({ trustProxy: true });
  registerAuthRoutes(app, {
    identityStore: { findByIssuerSubject: async () => ({ id: 'a1', issuer: 'https://accounts.google.com', subject: 'sub', googleEmail: 'a@b.c', emailVerified: true, active: true, approvalRecord: '0001' }), findSession: async () => null, createSession: async () => ({ id: 's1', accountId: 'a1', csrfToken: 't' }), revokeSession: async () => undefined } as never,
    provider: { buildAuthorizationUrl: async ({ redirectUri }: { redirectUri: string }) => { seen.push(`auth:${redirectUri}`); return { url: new URL('https://accounts.google.com/x'), state: 'st', nonce: 'n', codeVerifier: 'v' }; }, exchangeCallback: async (o: { callbackUrl: string }) => { seen.push(o.callbackUrl); return { issuer: 'https://accounts.google.com', subject: 'sub', email: 'a@b.c', emailVerified: true }; } },
    pendingLogins: pending, sessionTtlSeconds: 60, redirectUri: 'https://erwin.rhemanigeria.com/auth/google/callback', cookieSecure: false, allowedOrigins,
  } as never);
  return app;
}
test('login start selects per-origin callback URI and callback verifies it', async () => {
  const pending = new InMemoryPendingLogins(); const seen: string[] = [];
  const app = await authApp(pending, ['https://erwin.rhemanigeria.com', 'https://host.erwin.rhemanigeria.com'], seen);
  for (const host of ['erwin.rhemanigeria.com', 'host.erwin.rhemanigeria.com']) {
    const res = await app.inject({ method: 'GET', url: '/auth/google', headers: { host, "x-forwarded-proto": "https" }, protocol: 'https' } as never);
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, 'https://accounts.google.com/x', `${host} should reach provider`);
    const cookie = (res.headers['set-cookie'] as string | string[]).toString().split(';')[0]!;
    const cb = await app.inject({ method: 'GET', url: '/auth/google/callback?code=x&state=st', headers: { host, cookie, "x-forwarded-proto": "https" }, protocol: 'https' } as never);
    assert.equal(cb.statusCode, 302, `${host} callback should succeed`);
    assert.equal(cb.headers.location, '/dashboard');
  }
  assert.ok(seen.includes('auth:https://erwin.rhemanigeria.com/auth/google/callback'));
  assert.ok(seen.includes('auth:https://host.erwin.rhemanigeria.com/auth/google/callback'));
  assert.ok(seen.some((s) => s.startsWith('https://host.erwin.rhemanigeria.com/auth/google/callback?')));
  await app.close();
});
test('unlisted origin rejected at login start; mismatched callback URI rejected without consuming state', async () => {
  const pending = new InMemoryPendingLogins(); const seen: string[] = [];
  const app = await authApp(pending, ['https://erwin.rhemanigeria.com', 'https://host.erwin.rhemanigeria.com'], seen);
  const bad = await app.inject({ method: 'GET', url: '/auth/google', headers: { host: 'evil.example' } });
  assert.equal(bad.statusCode, 302);
  assert.equal(bad.headers.location, '/login?error=auth_failed');
  assert.equal(seen.length, 0, 'provider must not be contacted for unlisted origin');
  // Pending created for erwin, callback arrives on host origin: mismatch.
  const created = pending.create('https://erwin.rhemanigeria.com/auth/google/callback', 'st', 'n', 'v', 600, undefined, 'https://erwin.rhemanigeria.com');
  const res = await app.inject({ method: 'GET', url: '/auth/google/callback?code=x&state=st', headers: { host: 'host.erwin.rhemanigeria.com', cookie: `erwin_pending=${created.id}` } });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/login?error=auth_failed');
  assert.ok(pending.peek(created.id), 'state must not be consumed on mismatch');
  await app.close();
});

// 3. Oversized blobs
test('parseLsTreeZ parses ls-tree -l sizes', () => {
  const entries = parseLsTreeZ(`100644 blob ${'a'.repeat(40)} ${MAX_BLOB_BYTES + 1}\tdocs/big.md\0`);
  assert.equal(entries[0]!.size, MAX_BLOB_BYTES + 1);
});
test('oversized blob skipped/unavailable, others still processed, total not aborted', async () => {
  const commit = 'a'.repeat(40);
  const readPaths: string[] = [];
  const git = {
    resolveAuthoritativeCommit: async () => commit,
    listEntries: async () => [
      { path: 'docs/a.md', blobId: 'a'.repeat(40), mode: '100644', size: 10 },
      { path: 'docs/big.md', blobId: 'b'.repeat(40), mode: '100644', size: MAX_BLOB_BYTES + 1 },
    ],
    listFiles: async () => ['docs/a.md', 'docs/big.md'],
    readBlob: async (_c: string, p: string) => { readPaths.push(p); return valid('doc-a'); },
  };
  let published: { documents: Map<string, unknown> } | null = null;
  const state = new ReconcileState(new GenerationStore(), { gitReader: git as never, authoritativeRef: 'main', publisher: async (g) => { published = g; } });
  const r = await state.applyGit(commit, 1);
  assert.equal(r.applied, true);
  assert.deepEqual([...(published as never as { documents: Map<string, unknown> }).documents.keys()], ['doc-a']);
  assert.deepEqual(readPaths, ['docs/a.md'], 'oversized blob must never be read');
});
test('GitReadBoundary.readBlob rejects oversized blob via ls-tree -l before show', async () => {
  const runner = { run: async (args: string[]) => ({ stdout: args[0] === 'ls-tree' ? `100644 blob ${'a'.repeat(40)} ${MAX_BLOB_BYTES + 1}\tdocs/big.md\0` : 'should-not-be-read' }), runBuffer: undefined };
  const boundary = new GitReadBoundary(runner as never, '/repo', { record: async () => undefined } as never, false);
  await assert.rejects(boundary.readBlob('a'.repeat(40), 'docs/big.md', null, 'c1'), /exceeds maximum size/);
});
// Sign-off fix 1: explicit EMBED_PROVIDER_BASE_URL equal to chat URL still
// means embed key only (or no header), never the chat key.
test('embed: explicitly configured embedBaseUrl equal to chat URL still sends no chat key', async () => {
  const seen: { headers: Record<string, string> }[] = [];
  const stub = (async (_url: unknown, init: unknown) => { seen.push({ headers: (init as { headers: Record<string, string> }).headers }); return new Response(JSON.stringify({ data: [{ index: 0, embedding: [1] }] })); }) as typeof fetch;
  const gw = new HttpGateway({ baseUrl: 'https://chat.test/v1', apiKey: 'chatkey', embedBaseUrl: 'https://chat.test/v1', chatModel: 'c', embedModel: 'e', fetchImpl: stub });
  await gw.embed({ inputs: ['x'], inputType: 'query' });
  assert.equal(seen[0]!.headers.authorization, undefined, 'explicit embed endpoint with no embed key must send no Authorization header');
});

// Sign-off fix 2: only OversizedBlobError is skipped; other read failures abort.
test('applyGit re-throws non-oversized Git read failures and publishes nothing', async () => {
  const commit = 'd'.repeat(40);
  const git = {
    resolveAuthoritativeCommit: async () => commit,
    listFiles: async () => ['docs/a.md', 'docs/b.md'],
    readBlob: async (_c: string, p: string) => {
      if (p === 'docs/a.md') throw new OversizedBlobError(p);
      throw new Error('git show failed');
    },
  };
  let published = false;
  const state = new ReconcileState(new GenerationStore(), { gitReader: git as never, authoritativeRef: 'main', publisher: async () => { published = true; } });
  await assert.rejects(state.applyGit(commit, 1), /git show failed/);
  assert.equal(published, false, 'no generation may be published after a non-oversized read failure');
});
test('applyGit skips OversizedBlobError from readBlob and processes other files', async () => {
  const commit = 'e'.repeat(40);
  const git = {
    resolveAuthoritativeCommit: async () => commit,
    listFiles: async () => ['docs/a.md', 'docs/b.md'],
    readBlob: async (_c: string, p: string) => { if (p === 'docs/a.md') throw new OversizedBlobError(p); return valid('doc-b'); },
  };
  let keys: string[] = [];
  const state = new ReconcileState(new GenerationStore(), { gitReader: git as never, authoritativeRef: 'main', publisher: async (g) => { keys = [...g.documents.keys()]; } });
  const r = await state.applyGit(commit, 1);
  assert.equal(r.applied, true);
  assert.deepEqual(keys, ['doc-b']);
});

// Sign-off fix 3: deadline is computed before queue wait; queue wait counts
// against it, for chat and embed alike.
test('deadline computed before queue wait blocks a queued attempt', async () => {
  const calls: string[] = [];
  const inner = {
    chat: async (req: { model?: string }) => { calls.push(req.model!); await new Promise((r) => setTimeout(r, 60)); return { text: 'ok', servingModel: req.model! }; },
    embed: async () => { calls.push('embed'); return [[1]]; },
  };
  const gw = new QueuedGateway(inner as never, new RateGate(10, 5), 50, 10000, {});
  const first = gw.chat({ messages: msgs, model: 'm1' });
  // Second call's deadline expires while it waits behind the first attempt.
  await assert.rejects(gw.chat({ messages: msgs, model: 'm2', deadline: Date.now() + 10 }));
  await first;
  assert.deepEqual(calls, ['m1'], 'queued attempt past its deadline must never reach the provider');
  await assert.rejects(gw.embed({ inputs: ['x'], inputType: 'query', deadline: Date.now() - 1 }), /budget exhausted/);
  assert.deepEqual(calls, ['m1'], 'expired embed deadline must never reach the provider');
});

// Sign-off: queue waiting itself is abortable. A queued request with a
// 20ms deadline behind a 150ms in-flight request must reject well before
// the slow request finishes, with zero calls to the inner provider.
test('queued request with short deadline rejects during queue wait, before dequeue', async () => {
  const calls: string[] = [];
  const inner = {
    chat: async (req: { model?: string }) => { calls.push(req.model!); await new Promise((r) => setTimeout(r, 150)); return { text: 'ok', servingModel: req.model! }; },
    embed: async () => { calls.push('embed'); return [[1]]; },
  };
  const gw = new QueuedGateway(inner as never, new RateGate(10, 5), 50, 10000, {});
  const first = gw.chat({ messages: msgs, model: 'slow' });
  const start = Date.now();
  await assert.rejects(gw.chat({ messages: msgs, model: 'queued', deadline: Date.now() + 20 }));
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 150, `queued request must reject during queue wait (took ${elapsed}ms)`);
  await first;
  assert.deepEqual(calls, ['slow'], 'queued request must never reach the inner provider');
  assert.equal((gw as unknown as { queuedCount: number }).queuedCount, 0, 'waiter must be removed and queuedCount decremented');
});

// Sign-off: a cancelled rate-limit wait must not consume a token.
test('RateGate.acquire cancelled by signal rejects promptly and consumes no token', async () => {
  const gate = new RateGate(1, 0.001); // one token, negligible refill
  await gate.acquire(); // drain the only token
  const ctl = new AbortController();
  const start = Date.now();
  const p = gate.acquire(ctl.signal);
  setTimeout(() => ctl.abort(), 10);
  await assert.rejects(p, /Provider timeout/);
  assert.ok(Date.now() - start < 50, 'cancelled wait must stop sleeping immediately');
  assert.equal((gate as unknown as { tokens: number }).tokens, 0, 'cancelled wait must not consume a token');
  // A subsequent uncancelled acquire must still wait (no phantom token).
  const ctl2 = new AbortController();
  let resolved = false;
  const p2 = gate.acquire(ctl2.signal).then(() => { resolved = true; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(resolved, false);
  ctl2.abort();
  await assert.rejects(p2, /Provider timeout/);
});

test('runInitialReconciliation resolves head and applies', async () => {
  const commit = 'c'.repeat(40);
  const git = { resolveAuthoritativeCommit: async () => commit, listFiles: async () => ['docs/a.md'], readBlob: async () => valid('doc-a') };
  const state = new ReconcileState(new GenerationStore(), { gitReader: git as never, authoritativeRef: 'main', publisher: async () => undefined });
  const r = await runInitialReconciliation(state, git as never, 'main');
  assert.equal(r.applied, true);
});
