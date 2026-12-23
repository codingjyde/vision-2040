import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpGateway, QueuedGateway, RateGate } from '../../agents/gateway.js';

const encoder = new TextEncoder();
const msgs = [{ role: 'user', content: 'hello' }];

function sseResponse(chunks: string[], model = 'm1', cancelled?: { value: boolean }): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
    cancel() { if (cancelled) cancelled.value = true; },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}
const delta = (content: string, model = 'm1') => `data: ${JSON.stringify({ model, choices: [{ delta: { content } }] })}\n`;
const roleOnly = (model = 'm1') => `data: ${JSON.stringify({ model, choices: [{ delta: { role: 'assistant' } }] })}\n`;

test('multi-chunk SSE: split lines, CRLF, keep-alive, [DONE], order, accumulation', async () => {
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async (_url, init) => {
      assert.deepEqual(JSON.parse(init!.body as string).stream, true);
      return sseResponse([
        ': keep-alive\r\n\r\n' + roleOnly(),
        'data: {"model":"m1","choices":[{"delta":{"content":"Hel',
        'lo "}}]}\r\ndata: {"model":"m1","choices":[{"delta":{"content":"wor',
        'ld"}}]}\n\n', 'data: [DONE]\n',
      ]);
    }) as typeof fetch,
  });
  const deltas: { sequence: number; chars: number }[] = [];
  const result = await gw.chat({ messages: msgs, onDelta: (d) => deltas.push(d) });
  assert.equal(result.text, 'Hello world');
  assert.equal(result.servingModel, 'm1');
  assert.deepEqual(deltas, [{ sequence: 0, chars: 6 }, { sequence: 1, chars: 5 }]);
});

test('empty deltas (role-only) do not invoke onDelta; message.content tolerated', async () => {
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async () => sseResponse([roleOnly(), `data: ${JSON.stringify({ choices: [{ message: { content: 'ok' } }] })}\n`, 'data: [DONE]\n'])) as typeof fetch,
  });
  const deltas: { sequence: number; chars: number }[] = [];
  const result = await gw.chat({ messages: msgs, onDelta: (d) => deltas.push(d) });
  assert.equal(result.text, 'ok');
  assert.deepEqual(deltas, [{ sequence: 0, chars: 2 }]);
});

test('malformed JSON lines are skipped, valid deltas still delivered', async () => {
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async () => sseResponse(['data: {not json}\n', delta('a'), 'data: broken\n', delta('b'), 'data: [DONE]\n'])) as typeof fetch,
  });
  const seen: number[] = [];
  const result = await gw.chat({ messages: msgs, onDelta: (d) => seen.push(d.chars) });
  assert.equal(result.text, 'ab');
  assert.deepEqual(seen, [1, 1]);
});

test('JSON content-type fallback: parsed as non-streaming, no deltas', async () => {
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async () => new Response(JSON.stringify({ model: 'm1', choices: [{ message: { content: 'plain answer' } }] }), { headers: { 'content-type': 'application/json' } })) as typeof fetch,
  });
  const deltas: unknown[] = [];
  const result = await gw.chat({ messages: msgs, onDelta: (d) => deltas.push(d) });
  assert.equal(result.text, 'plain answer');
  assert.equal(result.servingModel, 'm1');
  assert.deepEqual(deltas, []);
});

test('plain-JSON body with SSE content-type is parsed whole, no deltas', async () => {
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async () => sseResponse(['{"model":"m1","choices":[{"message":{"content":"json', ' body"}}]}'])) as typeof fetch,
  });
  const deltas: unknown[] = [];
  const result = await gw.chat({ messages: msgs, onDelta: (d) => deltas.push(d) });
  assert.equal(result.text, 'json body');
  assert.deepEqual(deltas, []);
});

test('non-streaming without onDelta keeps existing behaviour', async () => {
  let body: any;
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async (_u, init) => { body = JSON.parse(init!.body as string); return new Response(JSON.stringify({ choices: [{ message: { content: 'x' } }] })); }) as typeof fetch,
  });
  const result = await gw.chat({ messages: msgs });
  assert.equal(body.stream, undefined);
  assert.equal(result.text, 'x');
});

test('abort mid-stream throws, no result returned, no onDelta after abort', async () => {
  const ctl = new AbortController();
  const cancelled = { value: false };
  const fetchImpl = (async (_u, init) => {
    const signal = init!.signal!;
    const stream = new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(encoder.encode(delta('partial'))); },
      cancel() { cancelled.value = true; },
      pull(controller) {
        // Stay active (do not error the stream) on abort: enqueue a late
        // chunk so the gateway's abort check/cancel path is exercised
        // while the stream is still cancellable.
        return new Promise<void>((resolve) => {
          const enqueueLate = () => { controller.enqueue(encoder.encode(delta('late'))); resolve(); };
          if (signal.aborted) { enqueueLate(); return; }
          signal.addEventListener('abort', enqueueLate, { once: true });
        });
      },
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  const gw = new HttpGateway({ baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1', fetchImpl });
  const deltas: number[] = [];
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(() => gw.chat({ messages: msgs, signal: ctl.signal, onDelta: (d) => deltas.push(d.sequence) }));
  assert.deepEqual(deltas, [0], 'only the pre-abort delta; none after abort, and no result returned');
  assert.equal(cancelled.value, true, 'underlying reader/stream must be cancelled on abort');
});

test('primary 429 triggers fallback model; deltas only from fallback', async () => {
  const calls: string[] = [];
  const fetchImpl = (async (url, init) => {
    const body = JSON.parse(init!.body as string);
    calls.push(body.model);
    if (body.model === 'primary') return new Response('rate limited', { status: 429 });
    return sseResponse([delta('fallback ', 'fb'), delta('answer', 'fb'), 'data: [DONE]\n'], 'fb');
  }) as typeof fetch;
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://provider.test/v1', chatModel: 'primary', embedModel: 'e1', fetchImpl }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['fb'] });
  const deltas: string[] = [];
  const result = await gw.chat({ messages: msgs, model: 'primary', onDelta: (d) => deltas.push(`${d.sequence}:${d.chars}`) });
  assert.deepEqual(calls, ['primary', 'fb']);
  assert.equal(result.text, 'fallback answer');
  assert.equal(result.servingModel, 'fb');
  assert.equal(result.fallbackUsed, true);
  assert.deepEqual(deltas, ['0:9', '1:6']);
});

test('stream error after partial deltas: QueuedGateway retries fallback, no partial primary text', async () => {
  const calls: string[] = [];
  const fetchImpl = (async (_url, init) => {
    const body = JSON.parse(init!.body as string);
    calls.push(body.model);
    if (body.model === 'primary') {
      // Emit one delta, then error mid-stream.
      return new Response(new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(encoder.encode(delta('PARTIAL-PRIMARY'))); c.error(new Error('boom')); },
      }), { headers: { 'content-type': 'text/event-stream' } });
    }
    return sseResponse([delta('fallback answer', 'fb'), 'data: [DONE]\n'], 'fb');
  }) as typeof fetch;
  const gw = new QueuedGateway(new HttpGateway({ baseUrl: 'http://provider.test/v1', chatModel: 'primary', embedModel: 'e1', fetchImpl }), new RateGate(10, 5), 50, 10000, { fallbackModels: ['fb'] });
  const result = await gw.chat({ messages: msgs, model: 'primary', onDelta: () => undefined });
  assert.deepEqual(calls, ['primary', 'fb']);
  assert.equal(result.text, 'fallback answer');
  assert.ok(!result.text.includes('PARTIAL-PRIMARY'), 'partial primary text must not leak into the result');
  assert.equal(result.servingModel, 'fb');
  assert.equal(result.fallbackUsed, true);
});

test('stream error with no content throws', async () => {
  const gw = new HttpGateway({
    baseUrl: 'http://provider.test/v1', chatModel: 'm1', embedModel: 'e1',
    fetchImpl: (async () => new Response(new ReadableStream({ start(c) { c.error(new Error('boom')); } }), { headers: { 'content-type': 'text/event-stream' } })) as typeof fetch,
  });
  await assert.rejects(() => gw.chat({ messages: msgs, onDelta: () => undefined }));
});
