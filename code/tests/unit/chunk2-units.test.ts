import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMarkdown } from '../../retrieval/extract-markdown.js';
import { extractPdf } from '../../retrieval/extract-pdf.js';
import { buildTextPdf } from '../fixtures/retrieval.js';
import { chunkBlocks, chunkId, estimateTokens, MAX_TOKENS } from '../../retrieval/chunk.js';
import { FixtureGateway, validateEgress, fixtureEgressPolicy } from '../../agents/gateway.js';
import { routePersona } from '../../agents/agent.js';

test('markdown extraction skips fences/HTML and keeps heading locators', () => {
  const r = extractMarkdown('---\nid: x\n---\n# Title\nHello world.\n```\ncode\n```\n- item one\n');
  assert.ok(r.blocks.some((b) => b.text === 'item one' && b.locator.includes('Title')));
  assert.ok(!r.blocks.some((b) => b.text === 'code'));
});
test('text PDF extraction and scanned-PDF unavailability', () => {
  const r = extractPdf(buildTextPdf(['Hello page one.']));
  assert.equal(r.status, 'ok'); assert.match(r.blocks[0]!.text, /Hello page one/); assert.equal(r.blocks[0]!.locator, 'p. 1');
  assert.equal(extractPdf(Buffer.from('%PDF-1.4 no streams')).status, 'unavailable');
});
test('chunking is deterministic, stable on rename, within limits', () => {
  const blocks = Array.from({ length: 8 }, (_, i) => ({ text: `Sentence ${i} about campuses. `.repeat(30), locator: `L${i}`, heading: 'H', kind: 'paragraph' as const }));
  const a = chunkBlocks('doc', 'blob', 'T', 'ext', blocks);
  const b = chunkBlocks('doc', 'blob', 'T', 'ext', blocks);
  assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id));
  assert.equal(chunkId('doc', 'blob', 'ext', 0), a[0]!.id);
  for (const c of a) assert.ok(estimateTokens(c.embeddingInput) <= 480);
});
test('gateway egress rejects unapproved endpoint/model and non-synthetic content', () => {
  const policy = fixtureEgressPolicy();
  assert.throws(() => validateEgress(policy, { endpoint: 'https://evil.example', model: 'fixture-chat-1', synthetic: true }));
  assert.throws(() => validateEgress(policy, { endpoint: 'fixture://local', model: 'fixture-chat-1' }));
  assert.doesNotThrow(() => validateEgress(policy, { endpoint: 'fixture://local', model: 'fixture-chat-1', synthetic: true }));
});
test('personas route automatically', () => {
  assert.equal(routePersona('What is the WS04 workstream?'), 'programme');
  assert.equal(routePersona('How many graduates?'), 'leadership');
  assert.equal(routePersona('What is the budget?'), 'finance');
  assert.equal(routePersona('Who approves decisions?'), 'governance');
  assert.equal(routePersona('Hello'), 'general');
});
