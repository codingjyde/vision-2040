import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../common/config.js';
import { HttpGateway, QueuedGateway, RateGate } from '../../agents/gateway.js';

const msgs = [{ role: 'user', content: 'hello' }];
const encoder = new TextEncoder();
const sse = (chunks: string[], model = 'm1') => new Response(new ReadableStream<Uint8Array>({ start(c) { for (const ch of chunks) c.enqueue(encoder.encode(ch)); c.close(); } }), { headers: { 'content-type': 'text/event-stream' } });
const delta = (content: string, model = 'm1') => `data: ${JSON.stringify({ model, choices: [{ delta: { content } }] })}\n`;
const jsonOk = (text: string, model: string) => new Response(JSON.stringify({ model, choices: [{ message: { content: text } }] }));

test('config reads NVIDIA_* and EMBED_PROVIDER_*; embed falls back to NVIDIA base', () => {
  const cfg = loadConfig({ NODE_ENV: 'development', MODE: 'web', NVIDIA_PROVIDER_BASE_URL: 'https://nvidia.test/v1', NVIDIA_PROVIDER_API_KEY: 'k', NVIDIA_CHAT_MODEL: 'chat1', NVIDIA_EMBED_MODEL: 'emb1', NVIDIA_PROVIDER_FALLBACK_MODELS: 'fb1, fb2', NVIDIA_EGRESS_CONTENT_CLASSES: 'team,workstream', EMBED_PROVIDER_BASE_URL: 'http://127.0.0.1:20404/v1', EMBED_PROVIDER_API_KEY: 'ek' });
  assert.equal(cfg.providerBaseUrl, 'https://nvidia.test/v1');
  assert.equal(cfg.providerApiKey, 'k');
  assert.equal(cfg.chatModel, 'chat1');
  assert.equal(cfg.embedModel, 'emb1');
  assert.deepEqual(cfg.fallbackModels, ['fb1', 'fb2']);
  assert.deepEqual(cfg.egressContentClasses, ['team', 'workstream']);
  assert.equal(cfg.embedProviderBaseUrl, 'http://127.0.0.1:20404/v1');
  assert.equal(cfg.embedProviderApiKey, 'ek');
  assert.equal(cfg.embedBaseUrl, 'http://127.0.0.1:20404/v1');
  const fallback = loadConfig({ MODE: 'web', NVIDIA_PROVIDER_BASE_URL: 'https://nvidia.test/v1', NVIDIA_EMBED_MODEL: 'emb1' });
  assert.equal(fallback.embedBaseUrl, 'https://nvidia.test/v1');
  assert.deepEqual(fallback.egressContentClasses, ['team', 'workstream']);
  assert.equal(fallback.embedProviderBaseUrl, undefined);
});

test('embeddings route to EMBED_PROVIDER_BASE_URL with its key; fall back to NVIDIA base when unset', async () => {
  const seen: { url: string; auth: string | undefined }[] = [];
  const gw = new HttpGateway({ baseUrl: 'https://nvidia.test/v1', apiKey: 'chatkey', embedBaseUrl: 'http://127.0.0.1:20404/v1', embedApiKey: 'embedkey', chatModel: 'c', embedModel: 'e', fetchImpl: (async (url, init) => { seen.push({ url: String(url), auth: (init!.headers as Record<string, string>).authorization }); return new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2] }] })); }) as typeof fetch });
  assert.deepEqual(await gw.embed({ inputs: ['x'], inputType: 'query' }), [[1, 2]]);
  assert.equal(seen[0]!.url, 'http://127.0.0.1:20404/v1/embeddings');
  assert.equal(seen[0]!.auth, 'Bearer embedkey');
  const seen2: { url: string; auth: string | undefined }[] = [];
  const gw2 = new HttpGateway({ baseUrl: 'https://nvidia.test/v1', apiKey: 'chatkey', chatModel: 'c', embedModel: 'e', fetchImpl: (async (url, init) => { seen2.push({ url: String(url), auth: (init!.headers as Record<string, string>).authorization }); return new Response(JSON.stringify({ data: [{ index: 0, embedding: [3] }] })); }) as typeof fetch });
  await gw2.embed({ inputs: ['x'], inputType: 'passage' });
  assert.equal(seen2[0]!.url, 'https://nvidia.test/v1/embeddings');
  assert.equal(seen2[0]!.auth, 'Bearer chatkey');
});

test('model 1 404/503 falls back to model 2; no deltas leaked from attempt 1', async () => {
  const calls2: string[] = [];
  const gw2 = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async (_u, init) => {
    const body = JSON.parse(init!.body as string); calls2.push(body.model);
    if (body.model === 'm1') return new Response('nope', { status: 404 });
    if (body.model === 'm2') return jsonOk('second', 'm2');
    return jsonOk('later', body.model);
  }) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2', 'm3', 'm4'] });
  const deltas: number[] = [];
  const r = await gw2.chat({ messages: msgs, model: 'm1', onDelta: (d) => deltas.push(d.sequence) });
  assert.deepEqual(calls2, ['m1', 'm2']);
  assert.equal(r.text, 'second'); assert.equal(r.servingModel, 'm2'); assert.equal(r.fallbackUsed, true);
  assert.deepEqual(deltas, [], 'JSON fallback path emits no deltas; attempt 1 produced none');
});

test('models 1 and 2 fail, model 3 succeeds in exact order; all fail gives clean error', async () => {
  const calls: string[] = [];
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async (_u, init) => {
    const body = JSON.parse(init!.body as string); calls.push(body.model);
    if (body.model === 'm1') return new Response('x', { status: 503 });
    if (body.model === 'm2') return new Response('x', { status: 429 });
    return jsonOk('third', 'm3');
  }) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2', 'm3', 'm4'] });
  const r = await gw.chat({ messages: msgs, model: 'm1' });
  assert.deepEqual(calls, ['m1', 'm2', 'm3']); assert.equal(r.servingModel, 'm3'); assert.equal(r.fallbackUsed, true);
  const calls2: string[] = [];
  const gw2 = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async (_u, init) => { calls2.push(JSON.parse(init!.body as string).model); return new Response('x', { status: 500 }); }) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2', 'm3', 'm4'] });
  await assert.rejects(gw2.chat({ messages: msgs, model: 'm1', onDelta: () => undefined }), /Provider returned 500/);
  assert.deepEqual(calls2, ['m1', 'm2', 'm3', 'm4']);
});

test('cooldown skips cooled model on next request and retries after expiry', async () => {
  let now = 1000;
  const calls: string[] = [];
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async (_u, init) => {
    const body = JSON.parse(init!.body as string); calls.push(body.model);
    if (body.model === 'm1' && now < 5000) return new Response('x', { status: 404 });
    return jsonOk(`ok-${body.model}`, body.model);
  }) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], cooldownMs: 90_000, now: () => now });
  assert.equal((await gw.chat({ messages: msgs, model: 'm1' })).servingModel, 'm2');
  assert.deepEqual(calls, ['m1', 'm2']);
  calls.length = 0;
  assert.equal((await gw.chat({ messages: msgs, model: 'm1' })).servingModel, 'm2');
  assert.deepEqual(calls, ['m2'], 'cooled m1 must be skipped without a fetch');
  now = 1000 + 90_000;
  calls.length = 0;
  assert.equal((await gw.chat({ messages: msgs, model: 'm1' })).servingModel, 'm1');
  assert.deepEqual(calls, ['m1']);
});

test('egress/policy error and 400 do not trigger fallback (fetch called once)', async () => {
  let fetches = 0;
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async () => { fetches++; return new Response('bad', { status: 400 }); }) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'] });
  await assert.rejects(gw.chat({ messages: msgs, model: 'm1' }), /400/);
  assert.equal(fetches, 1);
  const inner = { chat: async () => { fetches++; return { text: 'ok', servingModel: 'm1' }; }, embed: async () => [] };
  const q = new QueuedGateway(inner as never, new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], egressPolicy: { approvedEndpoints: ['http://p.test/v1'], approvedContentClasses: ['team'], approvedModels: ['m1', 'm2'], fallbackModels: ['m2'], providerApprovals: [] }, endpoint: 'http://p.test/v1' });
  await assert.rejects(q.chat({ messages: msgs, model: 'm1', contentClass: 'restricted' }));
  assert.equal(fetches, 1, 'egress rejection must not call inner');
});

test('model.status transitions emitted on switch and all-unavailable', async () => {
  const statuses: string[] = [];
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async (_u, init) => JSON.parse(init!.body as string).model === 'm1' ? new Response('x', { status: 503 }) : jsonOk('ok', 'm2')) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], cooldownMs: 0, onModelStatus: (s) => statuses.push(s) });
  await gw.chat({ messages: msgs, model: 'm1' });
  assert.deepEqual(statuses, ['fallback']);
  const statuses2: string[] = [];
  const gw2 = new QueuedGateway(new HttpGateway({ baseUrl: 'http://p.test/v1', chatModel: 'm1', embedModel: 'e', fetchImpl: (async () => new Response('x', { status: 500 })) as typeof fetch }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['m2'], cooldownMs: 0, onModelStatus: (s) => statuses2.push(s) });
  await assert.rejects(gw2.chat({ messages: msgs, model: 'm1' }));
  assert.deepEqual(statuses2, ['down']);
});

test('embed egress fail-closed when embed endpoint not approved', async () => {
  let fetches = 0;
  const gw = new HttpGateway({ baseUrl: 'https://nvidia.test/v1', embedBaseUrl: 'http://127.0.0.1:20404/v1', chatModel: 'c', embedModel: 'e', egressPolicy: { approvedEndpoints: ['https://nvidia.test/v1'], approvedContentClasses: ['team'], approvedModels: ['e'], fallbackModels: [] }, fetchImpl: (async () => { fetches++; return new Response(JSON.stringify({ data: [] })); }) as typeof fetch });
  await assert.rejects(gw.embed({ inputs: ['x'], inputType: 'query' }), /not approved/);
  assert.equal(fetches, 0);
});
