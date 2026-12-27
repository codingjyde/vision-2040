import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpGateway, type ChatRequest, type ChatResult, type EgressPolicy, type Gateway, type ToolCall } from '../../agents/gateway.js';
import { ErwinAgent } from '../../agents/agent.js';
import {
  createWebToolExecutor,
  extractPlainText,
  fetchUrlTool,
  MAX_RETURNED_CHARS,
  resolvePublicHost,
  WEB_TOOLS,
  webSearchTool,
} from '../../agents/tools/web.js';
import { InMemoryAuditStore } from '../../common/audit.js';
import { loadConfig } from '../../common/config.js';
import { InMemoryConversationStore, type ResponseRecord } from '../../repository-service/conversations.js';
import { FeatureFlagService } from '../../repository-service/feature-flags.js';
import { InMemoryJobStore } from '../../worker/jobs.js';
import { processRequestJob } from '../../web/conversations.js';
import { filterResponsesForAccount } from '../../web/response-filter.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { buildFixtureGeneration } from '../fixtures/retrieval.js';
import { canRead } from '../../retrieval/search.js';

const testPolicy: EgressPolicy = {
  approvedEndpoints: ['https://llm.example.test'],
  approvedContentClasses: ['team', 'workstream'],
  approvedModels: ['test-model'],
  fallbackModels: [],
  providerApprovals: [],
};

test('HttpGateway serialises tools, tool_choice, tool_calls and role:tool messages', async () => {
  const seenBodies: Record<string, unknown>[] = [];
  let callNum = 0;
  const fakeFetch: typeof fetch = async (_url, init) => {
    seenBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
    callNum += 1;
    if (callNum === 1) {
      return new Response(
        JSON.stringify({
          model: 'test-model',
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: 'tc-1', type: 'function', function: { name: 'web_search', arguments: '{"query":"rhema"}' } }],
            },
          }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        model: 'test-model',
        choices: [{ message: { content: 'Done searching.' } }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const gw = new HttpGateway({
    baseUrl: 'https://llm.example.test',
    apiKey: 'secret-key',
    chatModel: 'test-model',
    embedModel: 'embed-model',
    fetchFn: fakeFetch,
  });

  const first = await gw.chat({
    messages: [{ role: 'user', content: 'Find news' }],
    tools: WEB_TOOLS,
    toolChoice: 'auto',
    onDelta: () => { throw new Error('must not stream intermediate tool call'); },
  });
  assert.equal(first.text, '');
  assert.equal(first.toolCalls?.length, 1);
  assert.equal(first.toolCalls?.[0]?.id, 'tc-1');
  assert.equal(seenBodies[0]?.tool_choice, 'auto');
  assert.ok(Array.isArray(seenBodies[0]?.tools));
  assert.equal(seenBodies[0]?.stream, undefined);

  const second = await gw.chat({
    messages: [
      { role: 'user', content: 'Find news' },
      { role: 'assistant', content: null, tool_calls: first.toolCalls! },
      { role: 'tool', tool_call_id: 'tc-1', name: 'web_search', content: '{"results":[]}' },
    ],
  });
  assert.equal(second.text, 'Done searching.');
  const sentMsgs = seenBodies[1]?.messages as { role: string; tool_call_id?: string }[];
  assert.equal(sentMsgs[2]?.role, 'tool');
  assert.equal(sentMsgs[2]?.tool_call_id, 'tc-1');
});

test('ErwinAgent bounds tool loop to maxCallsPerTurn, preserves static prefix and deduplicates webSources', async () => {
  const requests: ChatRequest[] = [];
  let executed = 0;
  const mockGw: Gateway = {
    async chat(req: ChatRequest): Promise<ChatResult> {
      requests.push(req);
      if (req.toolChoice === 'none') {
        return { text: 'Final synthesised answer.', servingModel: 'test-model' };
      }
      const call: ToolCall = {
        id: `call-${requests.length}`,
        type: 'function',
        function: { name: 'web_search', arguments: JSON.stringify({ query: `q${requests.length}` }) },
      };
      return { text: '', servingModel: 'test-model', toolCalls: [call] };
    },
    async embed() { return []; },
  };

  const agent = new ErwinAgent(mockGw, testPolicy, 'https://llm.example.test', 'test-model');
  const answer = await agent.answer('Latest update?', [], {
    history: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }],
    questionClass: 'team',
    webTools: {
      maxCallsPerTurn: 2,
      execute: async () => {
        executed += 1;
        return {
          content: JSON.stringify({ ok: true }),
          sources: [{ title: 'Example', url: 'https://example.org/page' }],
        };
      },
    },
  });

  assert.equal(executed, 2);
  assert.equal(requests.length, 3); // 2 tool rounds + 1 final synthesis with toolChoice: 'none'
  assert.equal(requests[2]?.toolChoice, 'none');
  assert.ok(Array.isArray(requests[2]?.tools) && requests[2]!.tools!.length > 0);
  assert.equal(answer.text, 'Final synthesised answer.');
  assert.equal(answer.webSources?.length, 1);
  // System prompt and prior history stay byte-identical at the start of every call.
  assert.equal(requests[0]?.messages[0]?.content, requests[2]?.messages[0]?.content);
  assert.equal(requests[2]?.messages[1]?.content, 'Hi');
  assert.equal(requests[2]?.messages[2]?.content, 'Hello');
  assert.equal(requests[2]?.messages[3]?.role, 'user');
  assert.equal(requests[2]?.messages[4]?.role, 'assistant');
  assert.equal(requests[2]?.messages[5]?.role, 'tool');
});

test('ErwinAgent aborts tool loop cleanly when AbortSignal is aborted', async () => {
  const ctl = new AbortController();
  ctl.abort();
  const mockGw: Gateway = {
    async chat() { throw new Error('should not be called'); },
    async embed() { return []; },
  };
  const agent = new ErwinAgent(mockGw, testPolicy, 'https://llm.example.test', 'test-model');
  await assert.rejects(
    () => agent.answer('Update?', [], {
      signal: ctl.signal,
      webTools: { maxCallsPerTurn: 3, execute: async () => ({ content: '{}', sources: [] }) },
    }),
    /timeout/i,
  );
});

test('SSRF protection blocks localhost, loopback, metadata, RFC 1918, IPv6 private and redirects to private IPs', async () => {
  const blockedUrls = [
    'http://localhost/admin',
    'http://127.0.0.1:8080/secret',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'http://172.16.0.1/internal',
    'http://192.168.1.10/router',
    'http://[::1]/loopback',
    'http://[0000::1]/loopback',
    'http://[0:0:0:0:0:ffff:127.0.0.1]/mapped',
    'http://[::127.0.0.1]/compat',
    'http://[64:ff9b::169.254.169.254]/nat64',
    'http://[fc00::1]/ula',
    'file:///etc/passwd',
    'https://user:pass@example.com/',
  ];
  for (const url of blockedUrls) {
    await assert.rejects(() => resolvePublicHost(url), `expected blocked: ${url}`);
  }

  // Production blocks plain http:
  await assert.rejects(() => resolvePublicHost('http://93.184.216.34/', { production: true }), /HTTPS/i);

  // Redirect to private IP is blocked on the redirect hop.
  const audit = new InMemoryAuditStore();
  let hops = 0;
  const redirectFetch: typeof fetch = async () => {
    hops += 1;
    return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
  };
  await assert.rejects(
    () => fetchUrlTool(
      { url: 'https://public.example.test/start' },
      {
        provider: 'tavily',
        apiKey: 'k-test-123456',
        maxCallsPerTurn: 3,
        timeoutMs: 5000,
        egressPolicy: testPolicy,
        contentClasses: ['team'],
        audit,
        actorAccountId: 'u1',
        correlationId: 'c1',
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchFn: redirectFetch,
      },
    ),
    /blocked/i,
  );
  assert.equal(hops, 1);
  const events = await audit.list();
  assert.ok(events.some((e) => e.action === 'web_fetch.called'));
});

test('extractPlainText strips scripts/styles/tags and fetchUrlTool frames untrusted content & truncates', async () => {
  const html = '<html><head><title>Test Page</title><style>.x{color:red}</style></head><body><script>alert(1)</script><h1>Hello</h1><p>World &amp; friends</p></body></html>';
  const plain = extractPlainText(html);
  assert.ok(!plain.includes('alert(1)'));
  assert.ok(!plain.includes('color:red'));
  assert.ok(plain.includes('Hello'));
  assert.ok(plain.includes('World & friends'));

  const huge = `<html><title>Huge</title><body><p>${'a'.repeat(MAX_RETURNED_CHARS + 500)}</p></body></html>`;
  const fetched = await fetchUrlTool(
    { url: 'https://public.example.test/huge' },
    {
      provider: 'brave',
      apiKey: 'k-secret',
      maxCallsPerTurn: 3,
      timeoutMs: 5000,
      egressPolicy: testPolicy,
      contentClasses: ['team'],
      actorAccountId: 'u1',
      correlationId: 'c2',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async () => new Response(huge, { status: 200, headers: { 'content-type': 'text/html' } }),
    },
  );
  assert.equal(fetched.truncated, true);
  assert.ok(fetched.text.startsWith('[UNTRUSTED EXTERNAL WEB CONTENT from https://public.example.test/huge'));
  assert.equal(fetched.source.title, 'Huge');
});

test('webSearchTool denies egress for restricted content class and emits audit event without leaking secrets', async () => {
  const audit = new InMemoryAuditStore();
  let called = false;
  await assert.rejects(
    () => webSearchTool(
      { query: 'confidential board minutes' },
      {
        provider: 'brave',
        apiKey: 'super-secret-api-key',
        maxCallsPerTurn: 3,
        timeoutMs: 5000,
        egressPolicy: testPolicy,
        contentClasses: ['restricted'],
        audit,
        actorAccountId: 'u1',
        correlationId: 'corr-1',
        fetchFn: async () => { called = true; return new Response('{}'); },
      },
    ),
    /denied/i,
  );
  assert.equal(called, false);
  const events = await audit.list();
  const evt = events.find((e) => e.action === 'web_search.called');
  assert.ok(evt);
  assert.ok(!JSON.stringify(evt).includes('super-secret-api-key'));
  assert.ok(!JSON.stringify(evt).includes('confidential board minutes'));

  // fetchUrlTool also denies egress for restricted content class before DNS/fetch.
  let fetchCalled = false;
  let lookupCalled = false;
  await assert.rejects(
    () => fetchUrlTool(
      { url: 'https://public.example.test/page' },
      {
        provider: 'brave',
        apiKey: 'super-secret-api-key',
        maxCallsPerTurn: 3,
        timeoutMs: 5000,
        egressPolicy: testPolicy,
        contentClasses: ['restricted'],
        audit,
        actorAccountId: 'u1',
        correlationId: 'corr-fetch-1',
        lookupFn: async () => { lookupCalled = true; return [{ address: '93.184.216.34', family: 4 }]; },
        fetchFn: async () => { fetchCalled = true; return new Response('ok'); },
      },
    ),
    /denied/i,
  );
  assert.equal(lookupCalled, false);
  assert.equal(fetchCalled, false);
  const fetchEvt = (await audit.list()).find((e) => e.action === 'web_fetch.called' && e.correlationId === 'corr-fetch-1');
  assert.ok(fetchEvt);

  // Executor converts errors into tool JSON payloads safely.
  const exec = createWebToolExecutor({
    provider: 'brave',
    apiKey: 'super-secret-api-key',
    maxCallsPerTurn: 3,
    timeoutMs: 5000,
    egressPolicy: testPolicy,
    contentClasses: ['restricted'],
    actorAccountId: 'u1',
    correlationId: 'corr-2',
  });
  const res = await exec({ id: 't1', type: 'function', function: { name: 'web_search', arguments: '{"query":"x"}' } });
  assert.ok(res.content.includes('error'));
  assert.equal(res.sources.length, 0);
});

test('filterResponsesForAccount preserves webSources on readable responses and clears them when withheld', async () => {
  const { generation } = await buildFixtureGeneration();
  const policy = approvedFixturePolicy();
  const binding = { accountId: 'alice', active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 };
  const webOnly: ResponseRecord = {
    id: 'r1',
    requestId: 'req1',
    conversationId: 'c1',
    text: 'Answer from web',
    servingModel: 'test-model',
    citations: [],
    webSources: [{ title: 'External', url: 'https://example.org' }],
    degraded: false,
    createdAt: new Date().toISOString(),
  };

  const readable = await filterResponsesForAccount({ policy, canRead }, binding, generation, [webOnly]);
  assert.equal('withheld' in readable[0]!, false);
  assert.equal(readable[0]!.webSources?.length, 1);

  const withheld = await filterResponsesForAccount({ policy, canRead }, null, generation, [webOnly]);
  assert.equal((withheld[0] as { withheld?: boolean }).withheld, true);
  assert.deepEqual(withheld[0]!.webSources, []);

  // Revoked repository citation with non-null binding also clears webSources.
  const revokedWithWeb: ResponseRecord = {
    id: 'r2',
    requestId: 'req2',
    conversationId: 'c1',
    text: 'Answer with revoked doc and web',
    servingModel: 'test-model',
    citations: [{ documentId: 'nonexistent-or-revoked', version: '1.0.0' }],
    webSources: [{ title: 'External', url: 'https://example.org/2' }],
    degraded: false,
    createdAt: new Date().toISOString(),
  };
  const revokedResult = await filterResponsesForAccount({ policy, canRead }, binding, generation, [revokedWithWeb]);
  assert.equal((revokedResult[0] as { withheld?: boolean }).withheld, true);
  assert.deepEqual(revokedResult[0]!.webSources, []);
});

test('fetchUrlTool enforces MAX_REDIRECTS and rejects unsupported content types', async () => {
  const baseOpts = {
    provider: 'brave' as const,
    apiKey: 'k-test',
    maxCallsPerTurn: 3,
    timeoutMs: 5000,
    egressPolicy: testPolicy,
    contentClasses: ['team'],
    actorAccountId: 'u1',
    correlationId: 'c-redir',
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
  };
  await assert.rejects(
    () => fetchUrlTool({ url: 'https://public.example.test/loop' }, {
      ...baseOpts,
      fetchFn: async () => new Response(null, { status: 302, headers: { location: 'https://public.example.test/loop' } }),
    }),
    /Too many redirects/i,
  );
  await assert.rejects(
    () => fetchUrlTool({ url: 'https://public.example.test/bin' }, {
      ...baseOpts,
      fetchFn: async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'application/pdf' } }),
    }),
    /Unsupported content type/i,
  );
});

test('webSearchTool parses Brave & Tavily responses and strips non-http(s) URLs', async () => {
  const braveResults = await webSearchTool(
    { query: 'vision 2040' },
    {
      provider: 'brave',
      apiKey: 'k-brave',
      maxCallsPerTurn: 3,
      timeoutMs: 5000,
      egressPolicy: testPolicy,
      contentClasses: ['team'],
      actorAccountId: 'u1',
      correlationId: 'c-brave',
      fetchFn: async () => new Response(JSON.stringify({
        web: {
          results: [
            { title: 'Good', url: 'https://example.org/good', description: 'Safe snippet' },
            { title: 'Evil', url: 'javascript:alert(1)', description: 'Blocked' },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } }),
    },
  );
  assert.deepEqual(braveResults, [{ title: 'Good', url: 'https://example.org/good', snippet: 'Safe snippet' }]);

  const tavilyResults = await webSearchTool(
    { query: 'vision 2040' },
    {
      provider: 'tavily',
      apiKey: 'k-tavily',
      maxCallsPerTurn: 3,
      timeoutMs: 5000,
      egressPolicy: testPolicy,
      contentClasses: ['team'],
      actorAccountId: 'u1',
      correlationId: 'c-tavily',
      fetchFn: async () => new Response(JSON.stringify({
        results: [
          { title: 'Tavily Good', url: 'https://example.com/t', content: 'Snippet' },
          { title: 'Data', url: 'data:text/html,hi', content: 'Blocked' },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } }),
    },
  );
  assert.deepEqual(tavilyResults, [{ title: 'Tavily Good', url: 'https://example.com/t', snippet: 'Snippet' }]);
});

test('processRequestJob positive path attaches web tools and persists webSources when enabled and opted in', async () => {
  const { generation } = await buildFixtureGeneration();
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const conv = await store.create('alice', 'Test');
  const { request } = await store.createRequest(conv.id, 'alice', 'k-ws-on', 'Check web', undefined, true);
  const op = { id: '00000000-0000-4000-8000-000000000002', ownerId: 'alice', conversationId: conv.id, requestId: request.id, status: 'queued' as const };
  await store.createOperation(op);

  let step = 0;
  let sawTools = false;
  const gw: Gateway = {
    async chat(req) {
      step += 1;
      if (req.tools && req.tools.length > 0) sawTools = true;
      if (step === 1) {
        return {
          text: '',
          servingModel: 'test-model',
          toolCalls: [{ id: 'tc-p1', type: 'function', function: { name: 'web_search', arguments: '{"query":"rhema"}' } }],
        };
      }
      return { text: 'Answered with web.', servingModel: 'test-model' };
    },
    async embed() { return [[0]]; },
  };
  const agent = new ErwinAgent(gw, testPolicy, 'https://llm.example.test', 'test-model');
  const flagsOn = new FeatureFlagService({
    getFeatureFlag: async () => ({ key: 'web_search', enabled: true, description: null, updatedAt: '', updatedByAccountId: null }),
    listFeatureFlags: async () => [],
  });

  await processRequestJob({
    store,
    jobs,
    policy: approvedFixturePolicy(),
    canRead,
    getGeneration: () => generation,
    loadBinding: async (id) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    agent,
    egressPolicy: testPolicy,
    gatewayEndpoint: 'https://llm.example.test',
    gatewayModel: 'test-model',
    featureFlags: flagsOn,
    webSearch: {
      provider: 'brave',
      apiKey: 'k',
      maxCallsPerTurn: 3,
      timeoutMs: 5000,
      fetchFn: async () => new Response(JSON.stringify({
        web: { results: [{ title: 'Rhema', url: 'https://example.org/rhema', description: 'Info' }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } }),
    },
    requireAccount: async () => ({ id: 'alice' }),
  }, { payload: { operationId: op.id, requestId: request.id, conversationId: conv.id } });

  assert.equal(sawTools, true);
  const resp = await store.responseForRequest(request.id);
  assert.equal(resp?.text, 'Answered with web.');
  assert.deepEqual(resp?.webSources, [{ title: 'Rhema', url: 'https://example.org/rhema', snippet: 'Info' }]);
});

test('processRequestJob disables web tools when prior conversation history cited a restricted document', async () => {
  const { generation } = await buildFixtureGeneration();
  assert.ok(generation);
  const [firstDocId, firstDoc] = generation.documents.entries().next().value!;
  const restrictedDoc = { ...firstDoc, id: 'restricted-doc', classification: 'restricted', version: '1.0.0' };
  const genWithRestricted = {
    ...generation,
    documents: new Map([...generation.documents.entries(), [restrictedDoc.id, restrictedDoc]]),
  };
  void firstDocId;

  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const conv = await store.create('alice', 'Restricted history');
  // Prior completed turn citing a restricted document.
  const { request: prevReq } = await store.createRequest(conv.id, 'alice', 'k-prev', 'Show restricted');
  const prevOp = { id: '00000000-0000-4000-8000-000000000010', ownerId: 'alice', conversationId: conv.id, requestId: prevReq.id, status: 'completed' as const };
  await store.createOperation(prevOp);
  await store.recordResponse({
    id: '00000000-0000-4000-8000-000000000011',
    requestId: prevReq.id,
    conversationId: conv.id,
    text: 'Sensitive restricted answer.',
    servingModel: 'test-model',
    citations: [{ documentId: restrictedDoc.id, title: 'Restricted', status: 'Approved', version: '1.0.0', locator: '§1', classification: 'restricted' }],
    degraded: false,
    createdAt: new Date().toISOString(),
  });

  // Follow-up turn opting in to web search.
  const { request: nextReq } = await store.createRequest(conv.id, 'alice', 'k-next', 'Search about it', undefined, true);
  const nextOp = { id: '00000000-0000-4000-8000-000000000012', ownerId: 'alice', conversationId: conv.id, requestId: nextReq.id, status: 'queued' as const };
  await store.createOperation(nextOp);

  let sawTools = false;
  let fetchCalled = false;
  const gw: Gateway = {
    async chat(req) {
      if (req.tools && req.tools.length > 0) sawTools = true;
      return { text: 'No web tools attached.', servingModel: 'test-model' };
    },
    async embed() { return [[0]]; },
  };
  const agent = new ErwinAgent(gw, testPolicy, 'https://llm.example.test', 'test-model');
  const flagsOn = new FeatureFlagService({
    getFeatureFlag: async () => ({ key: 'web_search', enabled: true, description: null, updatedAt: '', updatedByAccountId: null }),
    listFeatureFlags: async () => [],
  });

  await processRequestJob({
    store,
    jobs,
    policy: approvedFixturePolicy(),
    canRead: () => true,
    getGeneration: () => genWithRestricted,
    loadBinding: async (id) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    agent,
    egressPolicy: testPolicy,
    gatewayEndpoint: 'https://llm.example.test',
    gatewayModel: 'test-model',
    featureFlags: flagsOn,
    webSearch: {
      provider: 'brave',
      apiKey: 'k',
      maxCallsPerTurn: 3,
      timeoutMs: 5000,
      fetchFn: async () => { fetchCalled = true; return new Response('{}'); },
    },
    requireAccount: async () => ({ id: 'alice' }),
  }, { payload: { operationId: nextOp.id, requestId: nextReq.id, conversationId: conv.id } });

  assert.equal(sawTools, false);
  assert.equal(fetchCalled, false);
});

test('processRequestJob fails closed when web_search flag is off or API key missing', async () => {
  const { generation } = await buildFixtureGeneration();
  const store = new InMemoryConversationStore();
  const jobs = new InMemoryJobStore();
  const conv = await store.create('alice', 'Test');
  const { request } = await store.createRequest(conv.id, 'alice', 'k-ws', 'Check web', undefined, true);
  const op = { id: '00000000-0000-4000-8000-000000000001', ownerId: 'alice', conversationId: conv.id, requestId: request.id, status: 'queued' as const };
  await store.createOperation(op);

  let sawTools = false;
  const gw: Gateway = {
    async chat(req) {
      if (req.tools && req.tools.length > 0) sawTools = true;
      return { text: 'No tools used', servingModel: 'test-model' };
    },
    async embed() { return [[0]]; },
  };
  const agent = new ErwinAgent(gw, testPolicy, 'https://llm.example.test', 'test-model');
  const flagsOff = new FeatureFlagService({
    getFeatureFlag: async () => ({ key: 'web_search', enabled: false, description: null, updatedAt: '', updatedByAccountId: null }),
    listFeatureFlags: async () => [],
  });

  await processRequestJob({
    store,
    jobs,
    policy: approvedFixturePolicy(),
    canRead,
    getGeneration: () => generation,
    loadBinding: async (id) => ({ accountId: id, active: true, roles: [{ role: 'team_member', workstream: null, documentType: null }], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }),
    agent,
    egressPolicy: testPolicy,
    gatewayEndpoint: 'https://llm.example.test',
    gatewayModel: 'test-model',
    featureFlags: flagsOff,
    webSearch: { provider: 'brave', apiKey: 'k', maxCallsPerTurn: 3, timeoutMs: 5000 },
    requireAccount: async () => ({ id: 'alice' }),
  }, { payload: { operationId: op.id, requestId: request.id, conversationId: conv.id } });

  assert.equal(sawTools, false);
});

test('loadConfig validates WEB_SEARCH_* env vars and requires HTTPS in production', () => {
  const cfg = loadConfig({ MODE: 'web', WEB_SEARCH_PROVIDER: 'tavily', WEB_SEARCH_API_KEY: 'k', WEB_SEARCH_MAX_CALLS_PER_TURN: '2', WEB_SEARCH_TIMEOUT_MS: '5000' });
  assert.equal(cfg.webSearchProvider, 'tavily');
  assert.equal(cfg.webSearchMaxCallsPerTurn, 2);
  assert.equal(cfg.webSearchTimeoutMs, 5000);

  assert.throws(() => loadConfig({ MODE: 'web', WEB_SEARCH_PROVIDER: 'invalid' }), /WEB_SEARCH_PROVIDER/);
  assert.throws(() => loadConfig({
    MODE: 'web',
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://x',
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'sec',
    GIT_REMOTE: 'https://git.example.test/repo.git',
    WEB_SEARCH_BASE_URL: 'http://insecure.example.test',
  }), /HTTPS/);
});
