import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  InMemoryByomStore,
  decryptApiKey,
  encryptApiKey,
  parseVaultKey,
  validateByomEndpoint,
} from '../../repository-service/byom.js';
import { createByomTestApp } from '../../web/byom.js';
import { InMemoryAuditStore } from '../../common/audit.js';
import { FeatureFlagService } from '../../repository-service/feature-flags.js';
import { FakeEmailSender } from '../../worker/zeptomail.js';
import {
  maskIpForEmail,
  sendAccountReinstatedEmail,
  sendAccountSuspendedEmail,
  sendHostAdminLoginEmail,
  sendUserInvitedEmail,
} from '../../worker/account-emails.js';

const CSRF = 'csrf-test-token';
const userSession = { csrfToken: CSRF, createdAt: new Date().toISOString() };
const flagService = (enabled: boolean) =>
  new FeatureFlagService({
    getFeatureFlag: async () => ({
      key: 'byom',
      enabled,
      description: '',
      updatedAt: new Date().toISOString(),
      updatedByAccountId: null,
    }),
    listFeatureFlags: async () => [],
  });

test('BYOM vault: AES-256-GCM round-trip, tamper detection, and key parsing', () => {
  const key = randomBytes(32);
  assert.deepEqual(parseVaultKey(key.toString('hex')), key);
  assert.deepEqual(parseVaultKey(key.toString('base64')), key);
  assert.equal(parseVaultKey(''), undefined);
  assert.throws(() => parseVaultKey('too-short'));

  const env = encryptApiKey('sk-live-secret-9876', key);
  assert.equal(env.keyFingerprint, '••••9876');
  assert.notEqual(env.encryptedKey, 'sk-live-secret-9876');
  assert.equal(decryptApiKey(env, key), 'sk-live-secret-9876');
  assert.throws(() => decryptApiKey({ ...env, keyTag: randomBytes(16).toString('base64') }, key));
});

test('BYOM endpoint validation blocks loopback/server-local unless allowed', () => {
  assert.equal(validateByomEndpoint('https://api.openai.com/v1/'), 'https://api.openai.com/v1');
  assert.throws(() => validateByomEndpoint('http://127.0.0.1:8080/v1'));
  assert.throws(() => validateByomEndpoint('http://localhost:11434/v1'));
  assert.equal(validateByomEndpoint('http://127.0.0.1:8080/v1', { allowPrivateEndpoints: true }), 'http://127.0.0.1:8080/v1');
});

test('BYOM API: approval flow, vault storage without key leakage, selection, revoke, and flag gate', async () => {
  const store = new InMemoryByomStore();
  const audit = new InMemoryAuditStore();
  const vaultKey = randomBytes(32);
  const csrfHeaders = { 'x-csrf-token': CSRF, cookie: `erwin-csrf=${CSRF}` };

  // Flag disabled -> 503
  const disabledApp = createByomTestApp({
    store,
    vaultKey,
    featureFlags: flagService(false),
    audit,
    requireAccount: async () => ({ id: 'user-1', session: userSession }),
  });
  assert.equal((await disabledApp.inject({ method: 'GET', url: '/api/byom/models' })).statusCode, 503);
  await disabledApp.close();

  const app = createByomTestApp(
    {
      store,
      vaultKey,
      featureFlags: flagService(true),
      audit,
      requireAccount: async (req) => ({ id: String(req.headers['x-account-id'] ?? 'user-1'), session: userSession }),
    },
    {
      store,
      audit,
      enabled: true,
      hasActiveHostAdmin: async (id) => id === 'admin-1',
      requireAccount: async (req) => ({ id: String(req.headers['x-account-id'] ?? 'admin-1'), session: userSession }),
    },
  );

  // Non-whitelisted model creates approval task (202) and deduplicates
  const req1 = await app.inject({
    method: 'POST',
    url: '/api/byom/keys',
    headers: { ...csrfHeaders, 'x-account-id': 'user-1' },
    payload: { provider: 'openrouter', model: 'openai/gpt-test', endpoint: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-123456' },
  });
  assert.equal(req1.statusCode, 202);
  const taskId = req1.json().task.id as string;

  // Non-admin cannot decide approval task
  const denied = await app.inject({
    method: 'POST',
    url: `/api/host/byom/requests/${taskId}/decide`,
    headers: { ...csrfHeaders, 'x-account-id': 'user-1' },
    payload: { decision: 'approve', tier: 'trusted', reason: 'nope' },
  });
  assert.equal(denied.statusCode, 403);

  // Admin approves as trusted
  const approved = await app.inject({
    method: 'POST',
    url: `/api/host/byom/requests/${taskId}/decide`,
    headers: { ...csrfHeaders, 'x-account-id': 'admin-1' },
    payload: { decision: 'approve', tier: 'trusted', reason: 'Approved for pilot' },
  });
  assert.equal(approved.statusCode, 200);
  assert.equal(approved.json().whitelistEntry.tier, 'trusted');

  // Now storing the key succeeds and NEVER returns raw key or ciphertext
  const added = await app.inject({
    method: 'POST',
    url: '/api/byom/keys',
    headers: { ...csrfHeaders, 'x-account-id': 'user-1' },
    payload: { provider: 'openrouter', model: 'openai/gpt-test', endpoint: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-123456', label: 'My OpenRouter' },
  });
  assert.equal(added.statusCode, 201);
  const addedText = added.body;
  assert.ok(!addedText.includes('sk-or-123456'));
  assert.ok(!addedText.includes('encryptedKey'));
  assert.equal(added.json().keyFingerprint, '••••3456');
  const keyId = added.json().id as string;

  // Select active key
  const sel = await app.inject({
    method: 'PUT',
    url: '/api/byom/selection',
    headers: { ...csrfHeaders, 'x-account-id': 'user-1' },
    payload: { keyId },
  });
  assert.equal(sel.statusCode, 200);
  assert.equal(sel.json().activeKeyId, keyId);

  // Revoke clears selection
  const rev = await app.inject({
    method: 'DELETE',
    url: `/api/byom/keys/${keyId}`,
    headers: { ...csrfHeaders, 'x-account-id': 'user-1' },
  });
  assert.equal(rev.statusCode, 200);
  assert.equal(rev.json().active, false);
  const listed = await app.inject({ method: 'GET', url: '/api/byom/keys', headers: { 'x-account-id': 'user-1' } });
  assert.equal(listed.json().activeKeyId, null);

  // Blocked model returns 403
  await app.inject({
    method: 'POST',
    url: '/api/host/byom/whitelist',
    headers: { ...csrfHeaders, 'x-account-id': 'admin-1' },
    payload: { provider: 'bad', model: 'bad-model', endpoint: 'https://bad.example/v1', tier: 'blocked', reason: 'unsafe' },
  });
  const blocked = await app.inject({
    method: 'POST',
    url: '/api/byom/keys',
    headers: { ...csrfHeaders, 'x-account-id': 'user-1' },
    payload: { provider: 'bad', model: 'bad-model', endpoint: 'https://bad.example/v1', apiKey: 'sk-bad-9999' },
  });
  assert.equal(blocked.statusCode, 403);

  await app.close();
});

test('Account email senders render and mask IPs cleanly via EmailSender', async () => {
  assert.equal(maskIpForEmail('197.210.45.67'), '197.210.xxx.xxx');
  assert.equal(maskIpForEmail(undefined), '—');

  const sender = new FakeEmailSender();
  await sendUserInvitedEmail(sender, {
    to: 'ada@rhemanigeria.com',
    recipientName: 'Ada',
    roles: [{ role: 'workstream_lead', workstream: 'WS02' }],
    invitedBy: 'Jide Lawal',
    idempotencyKey: 'k1',
  });
  await sendHostAdminLoginEmail(sender, {
    to: 'jide@rhemanigeria.com',
    recipientName: 'Jide',
    ip: '197.210.45.67',
    correlationId: 'req-1',
    idempotencyKey: 'k2',
  });
  await sendAccountSuspendedEmail(sender, {
    to: 'ada@rhemanigeria.com',
    recipientName: 'Ada',
    reason: 'End of assignment',
    idempotencyKey: 'k3',
  });
  await sendAccountReinstatedEmail(sender, {
    to: 'ada@rhemanigeria.com',
    recipientName: 'Ada',
    note: 'Reassigned to WS02',
    idempotencyKey: 'k4',
  });
  assert.equal(sender.sent.length, 4);
  assert.ok(sender.sent[1]!.body.includes('197.210.xxx.xxx'));
  assert.ok(!sender.sent[1]!.body.includes('45.67'));
});
