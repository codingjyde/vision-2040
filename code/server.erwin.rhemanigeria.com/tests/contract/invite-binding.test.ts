import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createHostAdminApp, type HostAdminDeps } from '../../web/host-admin.js';
import { InMemoryHostAdminStore, type HostUser } from '../../repository-service/host-admin.js';
import { InMemoryAuditStore } from '../../common/audit.js';
import { AppError } from '../../common/errors.js';
import { InMemoryIdentityStore } from '../fixtures/identity-store.js';
import { inviteByEmail } from '../../repository-service/provision-account.js';
import { authenticateClaims } from '../../repository-service/identity.js';

const ISSUER = 'https://accounts.google.com';
const invite = (store: InMemoryIdentityStore, over: Record<string, unknown> = {}) =>
  inviteByEmail(store, { googleEmail: 'New@Example.org', displayName: 'New Person', workstreams: ['WS01'], roles: [{ role: 'workstream_contributor', workstream: 'WS01' }], reason: 'pilot invite', invitedBy: 'admin-1', ...over } as never);

test('1 invite creates pending account: subject null, unverified, active', async () => {
  const store = new InMemoryIdentityStore();
  const a = await invite(store);
  assert.equal(a.subject, null); assert.equal(a.issuer, null); assert.equal(a.emailVerified, false);
  assert.equal(a.active, true); assert.equal(a.googleEmail, 'new@example.org'); assert.equal(a.displayName, 'New Person');
  assert.equal(a.approvalRecord, 'pilot invite');
});

test('2 duplicate invite 409', async () => {
  const store = new InMemoryIdentityStore();
  await invite(store);
  await assert.rejects(invite(store, { googleEmail: 'NEW@example.org' }), (e: unknown) => e instanceof AppError && e.category === 'conflict');
});

test('3 first verified sign-in binds + session + audit', async () => {
  const store = new InMemoryIdentityStore(); const audit = new InMemoryAuditStore();
  const a = await invite(store);
  const bound = await authenticateClaims(store, { issuer: ISSUER, subject: 'sub-1', email: 'new@example.org', emailVerified: true }, { audit, correlationId: 'c1' });
  assert.equal(bound.id, a.id); assert.equal(bound.subject, 'sub-1'); assert.equal(bound.issuer, ISSUER); assert.equal(bound.emailVerified, true);
  const s = await store.createSession(bound.id, 600); assert.ok(s.id);
  assert.ok((await audit.list()).some((e) => e.action === 'account.subject_bound' && e.subjectId === a.id));
});

test('4 unverified sign-in rejected and does not bind', async () => {
  const store = new InMemoryIdentityStore(); const a = await invite(store);
  await assert.rejects(authenticateClaims(store, { issuer: ISSUER, subject: 'sub-1', email: 'new@example.org', emailVerified: false }), (e: unknown) => e instanceof AppError && e.category === 'unauthenticated');
  assert.equal((await store.findAccountById(a.id))?.subject, null);
});

test('5 subsequent sign-ins strict issuer+subject: different subject same email rejected', async () => {
  const store = new InMemoryIdentityStore(); await invite(store);
  await authenticateClaims(store, { issuer: ISSUER, subject: 'sub-1', email: 'new@example.org', emailVerified: true });
  assert.ok(await authenticateClaims(store, { issuer: ISSUER, subject: 'sub-1', email: 'new@example.org', emailVerified: true }));
  await assert.rejects(authenticateClaims(store, { issuer: ISSUER, subject: 'sub-2', email: 'new@example.org', emailVerified: true }), (e: unknown) => e instanceof AppError && e.category === 'unauthenticated');
});

test('6 suspended invite cannot bind', async () => {
  const store = new InMemoryIdentityStore(); const a = await invite(store);
  const pending = (await store.findAccountById(a.id))!; store.accounts.set(a.id, { ...pending, active: false });
  await assert.rejects(authenticateClaims(store, { issuer: ISSUER, subject: 'sub-1', email: 'new@example.org', emailVerified: true }), (e: unknown) => e instanceof AppError && e.category === 'unauthenticated');
  assert.equal((await store.findAccountById(a.id))?.subject, null);
});

test('7 uninvited email rejected, no auto-creation', async () => {
  const store = new InMemoryIdentityStore();
  await assert.rejects(authenticateClaims(store, { issuer: ISSUER, subject: 'ghost', email: 'ghost@example.org', emailVerified: true }), (e: unknown) => e instanceof AppError && e.category === 'unauthenticated');
  assert.equal(store.accounts.size, 0);
});

test('8 HTTP invite: 201 shape, duplicate 409, validation 422, Decision 0004 409', async () => {
  const identity = new InMemoryIdentityStore(); const audit = new InMemoryAuditStore();
  const host = new InMemoryHostAdminStore({ users: [{ id: 'admin-1', googleEmail: 'admin@example.test', active: true, createdAt: '2026-01-01T00:00:00.000Z', lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [{ id: 'g-admin', role: 'host_admin', workstream: null, documentType: null, active: true }] }] });
  const deps: HostAdminDeps = { store: host, enabled: true, inviteStore: identity, audit, requireAccount: async (req) => { if (req.headers['x-test-account'] === 'admin-1') return { id: 'admin-1', session: { csrfToken: 'csrf-1' } }; throw new AppError('unauthenticated', 'no session'); } };
  const app = createHostAdminApp(deps);
  const headers = { 'x-test-account': 'admin-1', 'x-csrf-token': 'csrf-1', cookie: 'erwin-csrf=csrf-1' };
  const payload = { googleEmail: 'HTTP@Example.org', displayName: 'Http User', workstreams: ['WS01'], roles: [{ role: 'team_member', workstream: null }], reason: 'pilot' };
  const r = await app.inject({ method: 'POST', url: '/api/host/users/invite', headers, payload });
  assert.equal(r.statusCode, 201); const j = r.json();
  assert.equal(j.subject, null); assert.equal(j.emailVerified, false); assert.equal(j.googleEmail, 'http@example.org'); assert.equal(j.displayName, 'Http User');
  assert.ok(!('issuer' in j) && !('approvalRecord' in j));
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/invite', headers, payload })).statusCode, 409);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/invite', headers, payload: { ...payload, googleEmail: 'bad', reason: 'x' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/invite', headers, payload: { ...payload, googleEmail: 'other@example.org', reason: '' } })).statusCode, 422);
  assert.ok((await audit.list()).some((e) => e.action === 'user.invited'));
  // Decision 0004: existing approver blocks a second approver invite.
  await inviteByEmail(identity, { googleEmail: 'approver@example.org', workstreams: ['WS01'], roles: [{ role: 'decision_approver', workstream: 'WS01', documentType: 'decision_record' }], reason: '0004', invitedBy: 'admin-1' });
  assert.equal((await app.inject({ method: 'POST', url: '/api/host/users/invite', headers, payload: { ...payload, googleEmail: 'second@example.org', roles: [{ role: 'decision_approver', workstream: 'WS02', documentType: 'decision_record' }] } })).statusCode, 409);
  await app.close();
});

function inviteDeps(identity: InMemoryIdentityStore, audit: InMemoryAuditStore, extra: Partial<HostAdminDeps> = {}): HostAdminDeps {
  const host = new InMemoryHostAdminStore({ users: [
    { id: "admin-1", googleEmail: "admin@example.test", active: true, createdAt: "2026-01-01T00:00:00.000Z", lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [{ id: "g-admin", role: "host_admin", workstream: null, documentType: null, active: true }] },
    { id: "user-1", googleEmail: "user@example.test", active: true, createdAt: "2026-01-01T00:00:00.000Z", lastLoginAt: null, lastActiveAt: null, suspendedAt: null, suspensionReason: null, roles: [] },
  ] });
  const sessions: Record<string, string> = { "admin-1": "csrf-1", "user-1": "csrf-2" };
  return { store: host, inviteStore: identity, audit, enabled: true, ...extra, requireAccount: async (req) => {
    const id = req.headers["x-test-account"]; if (typeof id !== "string" || !(id in sessions)) throw new AppError("unauthenticated", "no session");
    return { id, session: { csrfToken: sessions[id]! } };
  } };
}
const invitePayload = { googleEmail: "guard@example.org", displayName: "Guard", workstreams: ["WS01"], roles: [{ role: "team_member", workstream: null }], reason: "pilot" };

test("9 invite guard: non-host_admin -> 403", async () => {
  const app = createHostAdminApp(inviteDeps(new InMemoryIdentityStore(), new InMemoryAuditStore()));
  const r = await app.inject({ method: "POST", url: "/api/host/users/invite", headers: { "x-test-account": "user-1", "x-csrf-token": "csrf-2", cookie: "erwin-csrf=csrf-2" }, payload: invitePayload });
  assert.equal(r.statusCode, 403); await app.close();
});

test("10 invite guard: missing CSRF -> 403 with denial audit", async () => {
  const audit = new InMemoryAuditStore();
  const app = createHostAdminApp(inviteDeps(new InMemoryIdentityStore(), audit));
  const r = await app.inject({ method: "POST", url: "/api/host/users/invite", headers: { "x-test-account": "admin-1" }, payload: invitePayload });
  assert.equal(r.statusCode, 403);
  assert.ok((await audit.list()).some((e) => e.action === "user.invite.denied"));
  await app.close();
});

test("11 invite routes absent when enabled=false -> 404", async () => {
  const app = createHostAdminApp(inviteDeps(new InMemoryIdentityStore(), new InMemoryAuditStore(), { enabled: false }));
  assert.equal((await app.inject({ method: "POST", url: "/api/host/users/invite", headers: { "x-test-account": "admin-1", "x-csrf-token": "csrf-1", cookie: "erwin-csrf=csrf-1" }, payload: invitePayload })).statusCode, 404);
  await app.close();
});
