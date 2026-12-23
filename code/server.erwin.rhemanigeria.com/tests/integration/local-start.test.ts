import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDisposableGitRepo, assertLoopback, syntheticAccounts, FixtureEmailAdapter, makeFixtureGateway } from '../fixtures/local.js';
import { parseMode, shouldStartWeb, shouldStartWorker } from '../../common/mode.js';
import { InMemoryConversationStore } from '../../repository-service/conversations.js';
import { InMemoryJobStore } from '../../worker/jobs.js';
import { createConversationApp } from '../../web/conversations.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { canRead } from '../../retrieval/search.js';

test('T014 mode smoke: web/worker/all parse and route correctly', () => {
  assert.equal(shouldStartWeb(parseMode('web')), true); assert.equal(shouldStartWorker(parseMode('web')), false);
  assert.equal(shouldStartWeb(parseMode('worker')), false); assert.equal(shouldStartWorker(parseMode('worker')), true);
  assert.equal(shouldStartWeb(parseMode('all')), true); assert.equal(shouldStartWorker(parseMode('all')), true);
  assert.throws(() => parseMode('bogus'));
});

test('T013 fixtures are loopback-only with synthetic accounts and disposable git', async () => {
  assertLoopback('127.0.0.1'); assert.throws(() => assertLoopback('203.0.113.1'));
  assert.ok(syntheticAccounts.every((a) => a.googleEmail.endsWith('@example.invalid')));
  const repo = await createDisposableGitRepo();
  const sha = await repo.commit('fixture change');
  assert.match(sha, /main [0-9a-f]+/) ;
});

test('T014 in-memory app boots and serves login without Docker', async () => {
  const app = await createConversationApp({
    store: new InMemoryConversationStore(), jobs: new InMemoryJobStore(),
    policy: approvedFixturePolicy(), canRead,
    requireAccount: async (req) => { const id = req.headers['x-account-id']; if (typeof id !== 'string' || !id) throw new Error('unauthenticated'); return { id }; },
  });
  const res = await app.inject({ method: 'GET', url: '/login' });
  assert.equal(res.statusCode, 200); assert.match(res.body, /Sign in/);
  const css = await app.inject({ method: 'GET', url: '/assets/erwin.css' });
  assert.equal(css.statusCode, 200);
  assert.match(css.body, /--ink:\s*#29283F/);
  await app.close();
});

test('T013 deterministic gateway and email adapters', async () => {
  const { gateway } = makeFixtureGateway();
  const a = await gateway.embed({ inputs: ['campus target'], inputType: 'query', synthetic: true });
  const b = await gateway.embed({ inputs: ['campus target'], inputType: 'query', synthetic: true });
  assert.deepEqual(a, b); assert.equal(a[0]!.length, 1024);
  const email = new FixtureEmailAdapter(); const r = await email.send('a@example.invalid', 'Hi');
  assert.equal(r.receipt, 'fixture-1');
});
