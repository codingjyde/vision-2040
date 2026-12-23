import { test } from "node:test";
import assert from "node:assert/strict";
import { HttpGateway, QueuedGateway, RateGate, type EgressPolicy } from "../../agents/gateway.js";
import { InMemoryJobStore, PgJobStore, enqueueJob } from "../../worker/jobs.js";
import { errorEnvelope } from "../../web/http.js";
import { ReconcileState } from "../../worker/reconcile-index.js";
import { GenerationStore, PgGenerationStore } from "../../retrieval/generations.js";
import { GitReadBoundary } from "../../repository-service/git-read.js";
import { filterResponsesForAccount } from "../../web/response-filter.js";
import { PgConversationStore, InMemoryConversationStore } from "../../repository-service/conversations.js";
import { registerOperationRoutes } from "../../web/operations.js";
import Fastify from "fastify";

const valid = (id: string) => `---\nid: ${id}\ntitle: ${id}\npurpose: Govern.\nkind: document\nowner: Fixture\nstatus: Approved\nversion: 1.0.0\nclassification: team\nworkstream: null\nrelated_documents: []\napproval_status: approved\nreview_cycle: annual\nprovenance: fixture\nlast_updated: "2026-12-22"\nretrieval: default\n---\n# ${id}\nBody ${id}.\n`;
const policy: EgressPolicy = { approvedEndpoints: ["ep1"], approvedContentClasses: ["team"], approvedModels: ["e1", "c1"], fallbackModels: [] };

test("embed egress fail-open: policy set, endpoint missing throws, no fetch", async () => {
  let fetches = 0;
  const inner = { chat: async () => { throw new Error("no"); }, embed: async () => { fetches++; return [[1]]; } };
  const gw = new QueuedGateway(inner as never, new RateGate(), 50, 1000, { egressPolicy: policy, embedModel: "e1" });
  await assert.rejects(gw.embed({ inputs: ["x"], inputType: "query" }), /not configured/);
  const gw2 = new QueuedGateway(inner as never, new RateGate(), 50, 1000, { egressPolicy: policy, endpoint: "ep1" });
  await assert.rejects(gw2.embed({ inputs: ["x"], inputType: "query" }), /not configured/);
  assert.equal(fetches, 0);
});

test("claimNextByKey: foreign older job does not starve target", async () => {
  const s = new InMemoryJobStore();
  await enqueueJob(s, "k", "foreign:1", {}, "c");
  await enqueueJob(s, "k", "target:1", {}, "c");
  s.jobs[0]!.createdAt = "2026-01-01T00:00:00.000Z"; s.jobs[1]!.createdAt = "2026-01-02T00:00:00.000Z";
  const got = await s.claimNextByKey("w", 60, "target:");
  assert.equal(got?.operationKey, "target:1");
  assert.equal(s.jobs[0]!.status, "pending");
});

test("errorEnvelope: null/primitive errors -> 500", () => {
  const req = { id: "corr" } as never;
  assert.equal(errorEnvelope(null, req).statusCode, 500);
  assert.equal(errorEnvelope("boom", req).statusCode, 500);
  assert.equal(errorEnvelope(42, req).statusCode, 500);
  assert.equal(errorEnvelope(undefined, req).statusCode, 500);
});

const enc = new TextEncoder();
const sse = (chunks: string[]) => new Response(new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } }), { headers: { "content-type": "text/event-stream" } });
test("JSON fallback first chunk bound: single oversized chunk throws", async () => {
  const gw = new HttpGateway({ baseUrl: "http://p.test/v1", chatModel: "m1", embedModel: "e1", fetchImpl: (async () => sse(["{" + "x".repeat(1024 * 1024 + 1)])) as typeof fetch });
  await assert.rejects(gw.chat({ messages: [{ role: "user", content: "hi" }], onDelta: () => undefined }), /JSON fallback body exceeded/);
});
test("output 1MiB bound: oversized accumulated stream throws", async () => {
  const chunk = "x".repeat(8192);
  const frames = Array.from({ length: 130 }, () => `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n`);
  const gw = new HttpGateway({ baseUrl: "http://p.test/v1", chatModel: "m1", embedModel: "e1", fetchImpl: (async () => sse([...frames, "data: [DONE]\n"])) as typeof fetch });
  await assert.rejects(gw.chat({ messages: [{ role: "user", content: "hi" }], onDelta: () => undefined }), /stream failed/);
});

test("applyGit: fake GitReadService extraction from Git content, full set published, no headResolver", async () => {
  const commit = "a".repeat(40);
  const files: Record<string, string> = { "docs/a.md": valid("doc-a"), "docs/b.md": valid("doc-b") };
  let published: any = null;
  const git = { resolveAuthoritativeCommit: async () => commit, listFiles: async () => Object.keys(files), readBlob: async (_c: string, p: string) => files[p]! };
  const state = new ReconcileState(new GenerationStore(), { gitReader: git as never, authoritativeRef: "main", publisher: async (g: any) => { published = g; } });
  const r = await state.applyGit(commit, 1);
  assert.equal(r.applied, true);
  assert.deepEqual([...published.documents.keys()].sort(), ["doc-a", "doc-b"]);
  assert.equal(state.current().active?.head, commit);
});

test("readBlobBuffer: non-ASCII binary bytes survive round-trip", async () => {
  const bytes = Buffer.from([0xff, 0xfe, 0x80, 0xc3, 0xa9, 0x00, 0x41]);
  const runner = { runBuffer: async () => ({ stdout: bytes }), run: async () => ({ stdout: "" }) };
  const boundary = new GitReadBoundary(runner as never, "/repo", { record: async () => undefined } as never, false);
  const out = await boundary.readBlobBuffer("b".repeat(40), "docs/x.pdf", null, "c1");
  assert.deepEqual(out, bytes);
});

test("response-filter: version mismatch withholds", async () => {
  const gen: any = { documents: new Map([["d1", { id: "d1", version: "2.0.0", classification: "team", workstream: null }]]) };
  const resp: any = { id: "r1", requestId: "q1", conversationId: "c1", text: "secret", servingModel: "m", citations: [{ documentId: "d1", version: "1.0.0" }], degraded: false, createdAt: "" };
  const out = await filterResponsesForAccount({ policy: {} as never, canRead: () => true } as never, { accountId: "u", active: true, roles: [], workstreams: [], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 } as never, gen, [resp], async () => true);
  assert.equal((out[0] as any).withheld, true);
  assert.equal((out[0] as any).text, null);
});

test("getGeneration reload: PgGenerationStore.loadActive re-queries each call", async () => {
  let calls = 0; let seq = 1;
  const pool = { query: async (sql: string) => {
    if (sql.includes("index_generations")) { calls++; return { rows: [{ id: "g" + seq, head: "h", head_sequence: seq, activated_at: new Date() }] }; }
    return { rows: [] };
  } };
  const store = new PgGenerationStore(pool as never);
  const a = await store.loadActive(); seq = 2; const b = await store.loadActive();
  assert.equal(calls, 2); assert.equal(a?.headSequence, 1); assert.equal(b?.headSequence, 2);
});

test("fencing stale token: PgJobStore.complete throws and records guarded SQL", async () => {
  const calls: { text: string; params: unknown[] }[] = [];
  const pool = { query: async (text: string, params: unknown[] = []) => { calls.push({ text, params }); return { rows: [], rowCount: 0 }; } };
  await assert.rejects(new PgJobStore(pool as never).complete("job1", "stale"), /stale token/);
  assert.match(calls[0]!.text, /attempt_token = \$2/); assert.match(calls[0]!.text, /lease_expires_at > now\(\)/);
});

test("operations fallback: responseById null falls back to responseForRequest", async () => {
  const store = new InMemoryConversationStore();
  const conv = await store.create("u1", "t");
  const sub = await store.submitRequest({ conversationId: conv.id, ownerId: "u1", idempotencyKey: "k1", text: "hi", correlationId: "c" });
  await store.recordResponse({ id: "resp-real", requestId: sub.request.id, conversationId: conv.id, text: "answer", servingModel: "m", citations: [], degraded: false, createdAt: "" });
  await store.updateOperation(sub.operation.id, { status: "completed", responseId: "resp-missing" });
  (store as any).responseById = async () => null;
  const app = Fastify({ logger: false });
  registerOperationRoutes(app, { store: store as never, requireAccount: async () => ({ id: "u1" }) } as never);
  const res = await app.inject({ method: "GET", url: `/api/operations/${sub.operation.id}`, headers: { "x-account-id": "u1" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().response?.id, "resp-real");
  await app.close();
});
