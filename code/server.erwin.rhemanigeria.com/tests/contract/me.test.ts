import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerMeRoutes } from '../../web/me.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { sessionAccountResolver } from '../../web/conversations.js';
import { sendError } from '../../web/http.js';

async function makeApp(store = new InMemoryIdentityStore(), loadBinding?: (accountId: string) => Promise<import('../../repository-service/authorisation.js').ServerBinding>) {
  const app = Fastify({ logger: false });
  registerMeRoutes(app, { identityStore: store, requireAccount: sessionAccountResolver(store), ...(loadBinding ? { loadBinding } : {}) });
  app.setErrorHandler((err, req, reply) => sendError(err, req, reply));
  return { app, store };
}

const account = { id: 'a1', issuer: 'https://accounts.google.com', subject: 'sub1', googleEmail: 'jide@example.org', emailVerified: true, active: true, approvalRecord: 'rec1' };

test('GET /api/me returns exact shape with roles and workstreams', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(account.id, account);
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store, async () => ({ accountId: 'a1', active: true, roles: [{ role: 'workstream_lead', workstream: 'governance', documentType: null }, { role: 'workstream_lead', workstream: null, documentType: null }], workstreams: ['governance', 'training'], documentReadGrants: [], roleVersion: 1, currentRoleVersion: 1 }));
  const res = await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(res.headers['x-correlation-id']);
  assert.deepEqual(res.json(), { id: 'a1', email: 'jide@example.org', displayName: null, avatarUrl: null, roles: ['workstream_lead'], workstreams: ['governance', 'training'], active: true });
  assert.ok(!('issuer' in res.json()) && !('subject' in res.json()) && !('session' in res.json()) && !('approvalRecord' in res.json()));
  await app.close();
});

test('GET /api/me 401 unauthenticated and inactive', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(account.id, { ...account, active: false });
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store);
  assert.equal((await app.inject({ url: '/api/me' })).statusCode, 401);
  assert.equal((await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } })).statusCode, 401);
  await app.close();
});

test('Phase 1: GET /api/me surfaces stored displayName', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(account.id, { ...account, displayName: 'Jide Test' });
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store);
  const res = await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().displayName, 'Jide Test');
  await app.close();
});
test('Phase 1: GET /api/me binding lookup failure returns 503, not empty grants', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(account.id, account);
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store, async () => { throw new Error('db down'); });
  const res = await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } });
  assert.equal(res.statusCode, 503);
  const body = res.json() as { error: { category: string; message: string; correlationId: string } };
  assert.equal(body.error.category, 'unavailable');
  assert.equal(typeof body.error.message, 'string');
  assert.ok(body.error.correlationId);
  await app.close();
});
test('GET /api/me without binding loader returns empty roles and workstreams', async () => {
  const store = new InMemoryIdentityStore();
  store.accounts.set(account.id, account);
  const session = await store.createSession('a1', 600);
  const { app } = await makeApp(store);
  const res = await app.inject({ url: '/api/me', cookies: { erwin_session: session.id } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().roles, []);
  assert.deepEqual(res.json().workstreams, []);
  await app.close();
});
