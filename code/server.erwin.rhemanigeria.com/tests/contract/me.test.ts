import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerMeRoutes } from '../../web/me.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { sessionAccountResolver } from '../../web/conversations.js';
import { AppError } from '../../common/errors.js';

async function makeApp(store = new InMemoryIdentityStore(), loadBinding?: (accountId: string) => Promise<import('../../repository-service/authorisation.js').ServerBinding>) {
  const app = Fastify({ logger: false });
  registerMeRoutes(app, { identityStore: store, requireAccount: sessionAccountResolver(store), ...(loadBinding ? { loadBinding } : {}) });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) return reply.code(err.statusCode).send({ category: err.category, message: err.message });
    return reply.code(500).send({ category: 'internal', message: 'Internal error' });
  });
  return { app, store };
}

const account = { id: 'a1', issuer: 'https://accounts.google.com', subject: 'sub1', googleEmail: 'jide@example.org', emailVerified: true, active: true, approvalRecord: 'rec1' };

test('GET /api/me returns exact shape with roles and workstreams', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(`${account.issuer}|${account.subject}`, account);
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store, async () => ({ accountId: 'a1', active: true, roles: [{ role: 'workstream_lead', workstream: 'governance', documentType: null }, { role: 'workstream_lead', workstream: null, documentType: null }], workstreams: ['governance', 'training'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }));
  const res = await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(res.headers['x-correlation-id']);
  assert.deepEqual(res.json(), { id: 'a1', email: 'jide@example.org', displayName: null, roles: ['workstream_lead'], workstreams: ['governance', 'training'], active: true });
  assert.ok(!('issuer' in res.json()) && !('subject' in res.json()) && !('session' in res.json()) && !('approvalRecord' in res.json()));
  await app.close();
});

test('GET /api/me 401 unauthenticated and inactive', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(`${account.issuer}|${account.subject}`, { ...account, active: false });
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store);
  assert.equal((await app.inject({ url: '/api/me' })).statusCode, 401);
  assert.equal((await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } })).statusCode, 401);
  await app.close();
});

test('GET /api/me without binding loader returns empty roles and workstreams', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(`${account.issuer}|${account.subject}`, account);
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store);
  const res = await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().roles, []);
  assert.deepEqual(res.json().workstreams, []);
  await app.close();
});
