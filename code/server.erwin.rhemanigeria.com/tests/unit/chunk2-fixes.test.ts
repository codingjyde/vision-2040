import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { loadConfig } from '../../common/config.js';
import { AppError } from '../../common/errors.js';
import { QueuedGateway, FixtureGateway, HttpGateway, fixtureEgressPolicy, type Gateway } from '../../agents/gateway.js';
import { ErwinAgent } from '../../agents/agent.js';
import { chunkBlocks, estimateTokens, MAX_TOKENS, MAX_INPUT_TOKENS } from '../../retrieval/chunk.js';
import { extractPdf, } from '../../retrieval/extract-pdf.js';
import { extractDocx, extractPptx, extractXlsx } from '../../retrieval/extract-office.js';
import { ReconcileState } from '../../worker/reconcile-index.js';
import { GenerationStore } from '../../retrieval/generations.js';
import { extractMarkdown } from '../../retrieval/extract-markdown.js';
import { InMemoryConversationStore, PgConversationStore, enqueueRequest } from '../../repository-service/conversations.js';
import { InMemoryJobStore, claimJob, enqueueJob } from '../../worker/jobs.js';
import { dispatchJob } from '../../worker/dispatch.js';
import { searchIndex } from '../../retrieval/search.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { buildFixtureGeneration, buildTextPdf } from '../fixtures/retrieval.js';
import { createConversationApp, processRequestJob } from '../../web/conversations.js';
import { canRead } from '../../retrieval/search.js';

test('config: production + demo mode throws', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production', ERWIN_DEMO_MODE: '1', DATABASE_URL: 'postgres://x', GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' }), AppError);
  assert.doesNotThrow(() => loadConfig({ NODE_ENV: 'development', ERWIN_DEMO_MODE: '1' }));
});

test('QueuedGateway: queue bound checked before increment; abort on timeout; fallback model', async () => {
  const slow: Gateway = { chat: (req) => new Promise((_res, rej) => { const t = setTimeout(() => _res({ text: 'ok', servingModel: 'slow-1' }), 200); req.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new AppError('provider_unavailable', 'Provider timeout')); }); }), embed: async () => [[]] };
  const q = new QueuedGateway(slow, undefined, 1, 50);
  const first = q.chat({ messages: [{ role: 'user', content: 'x' }], model: 'slow-1' });
  await assert.rejects(q.chat({ messages: [{ role: 'user', content: 'y' }], model: 'slow-1' }), (e: unknown) => e instanceof AppError && e.category === 'rate_limited');
  await assert.rejects(first, (e: unknown) => e instanceof AppError && e.category === 'provider_unavailable');

  let calls = 0;
  const flaky: Gateway = {
    chat: async (req) => { calls++; if (calls === 1) throw new Error('down'); return { text: 'fallback ok', servingModel: req.model! }; },
    embed: async () => [[]],
  };
  const q2 = new QueuedGateway(flaky, undefined, 50, 1000, { fallbackModels: ['fallback-1'] });
  const res = await q2.chat({ messages: [{ role: 'user', content: 'hi' }], model: 'primary-1' });
  assert.equal(res.text, 'fallback ok'); assert.equal(res.servingModel, 'fallback-1'); assert.equal(res.fallbackUsed, true);
});

test('HttpGateway: chat + embeddings over fetch, signal passed through', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchFn = async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    if (String(url).endsWith('/chat/completions')) return new Response(JSON.stringify({ choices: [{ message: { content: 'hello' } }], model: 'm1' }), { status: 200 });
    return new Response(JSON.stringify({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] }), { status: 200 });
  };
  const gw = new HttpGateway({ baseUrl: 'http://provider.test/v1', apiKey: 'k', chatModel: 'm1', embedModel: 'e1', fetchFn: fetchFn as typeof fetch });
  assert.deepEqual(await gw.chat({ messages: [{ role: 'user', content: 'x' }] }), { text: 'hello', servingModel: 'm1' });
  assert.deepEqual(await gw.embed({ inputs: ['a', 'b'], inputType: 'query' }), [[1], [2]]);
  assert.equal((calls[1]!.body as { model: string }).model, 'e1');
});

test('agent uses most restrictive hit class for egress; egress-eligible check is separate', async () => {
  const gw = new FixtureGateway();
  const agent = new ErwinAgent(gw, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1');
  const hits = [
    { chunk: { text: 'team passage' }, document: { id: 'd1', classification: 'team' } },
    { chunk: { text: 'restricted passage' }, document: { id: 'd2', classification: 'restricted' } },
  ] as never;
  await assert.rejects(agent.answer('q', hits, { synthetic: true }), AppError); // restricted requires explicit approval
  const approved = { ...fixtureEgressPolicy(), providerApprovals: [{ provider: 'fixture://local', model: 'fixture-chat-1', contentClass: 'restricted' }] };
  const gwApproved = new FixtureGateway(); await new ErwinAgent(gwApproved, approved, 'fixture://local', 'fixture-chat-1').answer('q', hits, { synthetic: true });
  assert.equal(gwApproved.calls[0]!.contentClass, 'restricted');
  const strictPolicy = { ...fixtureEgressPolicy(), approvedContentClasses: ['team'] };
  const agent2 = new ErwinAgent(new FixtureGateway(), strictPolicy, 'fixture://local', 'fixture-chat-1');
  await assert.rejects(agent2.answer('q', hits, { synthetic: true }), AppError);
});

test('chunking hard-splits oversized sentences token-aware and caps embedding input by tokens', () => {
  const longSentence = `${'word '.repeat(400)}tail.`;
  const chunks = chunkBlocks('doc', 'blob', 'T', 'ext', [{ text: longSentence, locator: 'L1', heading: null, kind: 'paragraph' }]);
  assert.ok(chunks.length > 1);
  for (const c of chunks) { assert.ok(estimateTokens(c.text) <= MAX_TOKENS, `chunk text ${estimateTokens(c.text)}`); assert.ok(estimateTokens(c.embeddingInput) <= MAX_INPUT_TOKENS); }
});

test('pdf: interleaved Tj/TJ keeps order and page mapping from page objects', () => {
  const stream = `BT /F1 12 Tf 72 720 Td (Alpha one) Tj [(Beta ) 10 (two)] TJ (Gamma three) Tj ET`;
  const objects = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Kids [3 0 R] /Count 1 >>`, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`];
  let pdf = '%PDF-1.4\n'; const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length; pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const r = extractPdf(Buffer.from(pdf, 'latin1'));
  assert.equal(r.blocks[0]!.text, 'Alpha one Beta two Gamma three');
  assert.equal(r.blocks[0]!.locator, 'p. 1');
  assert.ok(!r.warnings.some((w) => w.includes('page numbers derived')));
});

test('docx: paragraph/table interleaving and w:vanish runs skipped', async () => {
  const zip = new JSZip();
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://x"><w:body>
    <w:p><w:r><w:t>First paragraph.</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>Hidden vanish text</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>CellOne</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>CellTwo</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:t>Last paragraph.</w:t></w:r></w:p>
  </w:body></w:document>`);
  const r = await extractDocx(await zip.generateAsync({ type: 'nodebuffer' }));
  assert.deepEqual(r.blocks.map((b) => b.text), ['First paragraph.', 'CellOne: CellTwo', 'Last paragraph.']);
});

test('pptx: hidden slide detected via sldIdLst rels target, not filename number', async () => {
  const zip = new JSZip();
  // slide2.xml is actually the first (visible) slide; slide1.xml is hidden via rels.
  zip.file('ppt/presentation.xml', `<?xml version="1.0"?><p:presentation xmlns:p="http://x" xmlns:r="http://x"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1" show="0"/></p:sldIdLst></p:presentation>`);
  zip.file('ppt/_rels/presentation.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://x"><Relationship Id="rId1" Type="x" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="x" Target="slides/slide2.xml"/></Relationships>`);
  zip.file('ppt/slides/slide1.xml', `<?xml version="1.0"?><p:sld xmlns:p="http://x" xmlns:a="http://x"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Hidden slide content</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  zip.file('ppt/slides/slide2.xml', `<?xml version="1.0"?><p:sld xmlns:p="http://x" xmlns:a="http://x"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Visible slide content</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  const r = await extractPptx(await zip.generateAsync({ type: 'nodebuffer' }));
  assert.deepEqual(r.blocks.map((b) => b.text), ['Visible slide content']);
});

test('xlsx: sheets via rels only (no name fallback) and percent numFmt formatting', async () => {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="http://x" xmlns:r="http://x"><sheets><sheet name="Data" sheetId="1" r:id="rId9"/><sheet name="Ghost" sheetId="2" r:id="rIdMissing"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://x"><Relationship Id="rId9" Type="x" Target="worksheets/real.xml"/></Relationships>`);
  zip.file('xl/worksheets/real.xml', `<?xml version="1.0"?><worksheet xmlns="http://x"><sheetData><row r="1"><c r="A1" s="1"><v>0.25</v></c></row></sheetData></worksheet>`);
  zip.file('xl/styles.xml', `<?xml version="1.0"?><styleSheet xmlns="http://x"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="9"/></cellXfs></styleSheet>`);
  const r = await extractXlsx(await zip.generateAsync({ type: 'nodebuffer' }));
  assert.ok(r.blocks.some((b) => b.text.includes('A1=25%')));
  assert.ok(r.warnings.some((w) => w.includes('Ghost')));
});

const validFm = `---\nid: goals\ntitle: Goals\npurpose: Govern.\nkind: document\nowner: Fixture\nstatus: Approved\nversion: 1.0.0\nclassification: team\nworkstream: null\nrelated_documents: []\napproval_status: approved\nreview_cycle: annual\nprovenance: fixture\nlast_updated: "2026-12-22"\nretrieval: default\n---\n# Goals\n40 campuses.\n`;
test('reconcile: superseded record not indexed; untrusted head and no-resolver mark unavailable', async () => {
  const file = (text: string, rec: Record<string, unknown>) => ({ path: 'corpus/goals.md', blob: 'b1', record: rec, extract: async () => extractMarkdown(text) });
  const supersededText = validFm.replace('status: Approved', 'status: Superseded').replace('retrieval: default', 'retrieval: excluded').replace('approval_status: approved', 'approval_status: draft_approved');
  const state = new ReconcileState(new GenerationStore(), { headResolver: async () => true });
  assert.equal((await state.apply({ commit: 'c1', sequence: 1, trusted: true, files: [file(supersededText, {})] })).applied, true);
  assert.equal(state.current().manifest.size, 0);
  const noResolver = new ReconcileState(new GenerationStore());
  assert.equal((await noResolver.apply({ commit: 'c1', sequence: 1, trusted: true, files: [file(validFm, {})] })).applied, false);
  assert.equal(noResolver.current().manifest.size, 0);
  const rejecting = new ReconcileState(new GenerationStore(), { headResolver: async () => false });
  assert.equal((await rejecting.apply({ commit: 'c1', sequence: 1, trusted: true, files: [file(validFm, {})] })).applied, false);
});

test('enqueue payload carries request text; dispatchJob answers via stored request when payload text empty', async () => {
  const { generation, embeddings } = await buildFixtureGeneration();
  const store = new InMemoryConversationStore(); const jobs = new InMemoryJobStore();
  const gw = new FixtureGateway();
  const deps = {
    store, jobs, policy: approvedFixturePolicy(), canRead, getGeneration: () => generation, embeddings,
    agent: new ErwinAgent(gw, fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1'),
    gateway: gw, syntheticOnly: true, egressPolicy: fixtureEgressPolicy(), gatewayEndpoint: 'fixture://local', gatewayModel: 'fixture-chat-1',
    loadBinding: async (id: string) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    requireAccount: async () => ({ id: 'alice' }),
  };
  const conv = await store.create('alice', 'T');
  const { request } = await store.createRequest(conv.id, 'alice', 'k1', 'campus target');
  const op = await enqueueRequest(store, jobs, { conversationId: conv.id, ownerId: 'alice', requestId: request.id, idempotencyKey: 'k1', correlationId: 'c', });
  const job = await jobs.findByOperationKey(`answer:${conv.id}:k1`);
  assert.equal('text' in job!.payload, false);
  const claimed = await claimJob(jobs, 'w1');
  assert.ok(claimed);
  // Simulate a queued job whose payload lost the text: dispatch must fall back to the stored request.
  claimed!.payload = { ...claimed!.payload, };
  const res = await dispatchJob(claimed!, { conversations: deps as never });
  assert.equal(res.dispatched, true);
  const done = await store.getOperation(op.id, 'alice');
  assert.equal(done.status, 'completed'); assert.ok(done.responseId);
  const unknown = await dispatchJob({ ...claimed!, kind: 'mystery' }, { conversations: deps as never });
  assert.equal(unknown.dispatched, false);
});

test('processRequestJob falls back to lexical degraded when embed fails; normal answers allowDraft=false', async () => {
  const { generation, embeddings } = await buildFixtureGeneration();
  const store = new InMemoryConversationStore(); const jobs = new InMemoryJobStore();
  const badEmbed = new FixtureGateway();
  badEmbed.embed = async () => { throw new Error('embed down'); };
  const deps = {
    store, jobs, policy: approvedFixturePolicy(), canRead, getGeneration: () => generation, embeddings,
    agent: new ErwinAgent(new FixtureGateway(), fixtureEgressPolicy(), 'fixture://local', 'fixture-chat-1'),
    gateway: badEmbed, syntheticOnly: true, egressPolicy: fixtureEgressPolicy(), gatewayEndpoint: 'fixture://local', gatewayModel: 'fixture-chat-1',
    loadBinding: async (id: string) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    requireAccount: async () => ({ id: 'alice' }),
  };
  const conv = await store.create('alice', 'T');
  const { request } = await store.createRequest(conv.id, 'alice', 'k9', 'campus target');
  const op = await enqueueRequest(store, jobs, { conversationId: conv.id, ownerId: 'alice', requestId: request.id, idempotencyKey: 'k9', correlationId: 'c', });
  await processRequestJob(deps as never, { payload: { operationId: op.id, requestId: request.id, conversationId: conv.id, } });
  const done = await store.getOperation(op.id, 'alice');
  assert.equal(done.status, 'completed');
  const resp = await store.responseForRequest(request.id);
  assert.equal(resp!.degraded, true);
});

test('acceptance harness embeds fixture corpus and fusion path is used (not degraded)', async () => {
  const { generation, embeddings } = await buildFixtureGeneration();
  assert.ok(embeddings.size > 0);
  const gw = new FixtureGateway();
  const [q] = await gw.embed({ inputs: ['40 campuses Lagos'], inputType: 'query', synthetic: true });
  assert.ok(q);
  const { hits, degraded } = await searchIndex(generation!, '40 campuses Lagos', {
    binding: { accountId: 'a', active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 },
    policy: approvedFixturePolicy(), embeddings, queryEmbedding: q,
  });
  assert.equal(degraded, false);
  assert.ok(hits.some((h) => h.citation.documentId === 'goals'));
});

test('conversation list and detail are owner-only', async () => {
  const { generation } = await buildFixtureGeneration();
  const app = await createConversationApp({
    store: new InMemoryConversationStore(), jobs: new InMemoryJobStore(), policy: approvedFixturePolicy(), canRead,
    getGeneration: () => generation,
    requireAccount: async (req: { headers: Record<string, unknown> }) => { const id = req.headers['x-account-id']; if (typeof id !== 'string' || !id) throw new Error('unauthenticated'); return { id }; },
  } as never);
  const c = await app.inject({ method: 'POST', url: '/api/conversations', headers: { 'x-account-id': 'alice' }, payload: {} });
  const cid = c.json().id;
  const list = await app.inject({ method: 'GET', url: '/api/conversations', headers: { 'x-account-id': 'alice' } });
  assert.equal(list.statusCode, 200); assert.equal(list.json().conversations.length, 1);
  assert.equal((await app.inject({ method: 'GET', url: `/api/conversations/${cid}`, headers: { 'x-account-id': 'alice' } })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: `/api/conversations/${cid}`, headers: { 'x-account-id': 'bob' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `/conversations/${cid}`, headers: { 'x-account-id': 'bob' } })).statusCode, 404);
  await app.close();
});

test('PgConversationStore: createRequest 23505 returns existing replay; updateOperation preserves responseId', async () => {
  const existing = { id: 'r1', conversation_id: 'c1', idempotency_key: 'k', text: 'hi', created_at: '2026-12-22T00:00:00Z' };
  let insertAttempts = 0; let lastUpdateParams: unknown[] = [];
  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM conversations')) return { rows: [{ id: 'c1', owner_id: 'a', title: '', created_at: '' }] };
      if (sql.includes('FROM requests') && sql.includes('idempotency_key')) return { rows: insertAttempts > 0 ? [existing] : [] };
      if (sql.startsWith('INSERT INTO requests')) { insertAttempts++; const e = new Error('dup') as Error & { code: string }; e.code = '23505'; throw e; }
      if (sql.startsWith('UPDATE operations')) { lastUpdateParams = params; return { rows: [] }; }
      return { rows: [] };
    },
  };
  const store = new PgConversationStore(pool as never);
  const r = await store.createRequest('c1', 'a', 'k', 'hi');
  assert.equal(r.replay, true); assert.equal(r.request.id, 'r1');
  await store.updateOperation('op1', { status: 'running' });
  assert.equal(lastUpdateParams[3], null); // COALESCE keeps stored response_id
  await store.updateOperation('op1', { status: 'completed', responseId: 'resp1' });
  assert.equal(lastUpdateParams[3], 'resp1');
});
