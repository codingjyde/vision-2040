// T013: loopback-only synthetic accounts, disposable Git source, deterministic
// gateway and email adapters. Fixture data only, never production identities.
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { AccessPolicy } from '../../repository-service/authorisation.js';
import { FixtureGateway, fixtureEgressPolicy } from '../../agents/gateway.js';

const run = promisify(execFile);
export function assertLoopback(host: string): void { if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('fixture environment is loopback-only'); }
export interface SyntheticAccount { id: string; issuer: string; subject: string; googleEmail: string; active: boolean; approvalRecord: string }
export const syntheticAccounts: SyntheticAccount[] = [
  { id: 'acct-team', issuer: 'https://accounts.google.com', subject: 'synthetic-team', googleEmail: 'team@example.invalid', active: true, approvalRecord: 'fixture-approval' },
  { id: 'acct-ws07', issuer: 'https://accounts.google.com', subject: 'synthetic-ws07', googleEmail: 'ws07@example.invalid', active: true, approvalRecord: 'fixture-approval' },
  { id: 'acct-restricted', issuer: 'https://accounts.google.com', subject: 'synthetic-restricted', googleEmail: 'restricted@example.invalid', active: true, approvalRecord: 'fixture-approval' },
  { id: 'acct-inactive', issuer: 'https://accounts.google.com', subject: 'synthetic-inactive', googleEmail: 'inactive@example.invalid', active: false, approvalRecord: 'fixture-approval' },
];
export async function createDisposableGitRepo(): Promise<{ dir: string; commit: (msg: string) => Promise<string> }> {
  const dir = await mkdtemp(join(tmpdir(), 'erwin-fixture-'));
  const git = async (...args: string[]) => (await run('git', ['-C', dir, ...args])).stdout.trim();
  await git('init', '-b', 'main');
  await git('config', 'user.email', 'fixture@example.invalid'); await git('config', 'user.name', 'Fixture');
  const commit = async (msg: string) => { await git('add', '-A'); return git('commit', '--allow-empty', '-m', msg); };
  await writeFile(join(dir, 'README.md'), '# Fixture\n');
  await mkdir(join(dir, 'corpus'), { recursive: true });
  await writeFile(join(dir, 'corpus', 'note.md'), 'Fixture note.\n');
  await commit('fixture initial');
  return { dir, commit };
}
export function approvedFixturePolicy(): AccessPolicy {
  // Clone of corpus/governance/erwin-access-policy.json with the fixture-only
  // approval, so compileAbility accepts it. Live policy stays Proposed.
  return {
    version: '1.0.0', status: 'Approved', approval_record: 'fixture-approval', default_effect: 'deny',
    workstreams: ['WS01', 'WS02', 'WS03', 'WS04', 'WS05', 'WS06', 'WS07', 'WS08', 'WS09'],
    roles: {}, decision_authorities: {},
    access_classes: {
      team: { read: [{ role: 'team_member', scope: 'team' }], write: [], approve: [] },
      workstream: { read: [{ role: 'team_member', scope: 'workstream_membership' }], write: [{ role: 'workstream_contributor', scope: 'workstream_membership' }, { role: 'workstream_lead', scope: 'workstream_membership' }], approve: [] },
      restricted: { read: [{ role: 'team_member', scope: 'named_document_grant' }], write: [], approve: [] },
    },
    write_rules: [], workflow: {},
  };
}
export class FixtureEmailAdapter {
  readonly sent: { to: string; subject: string }[] = [];
  async send(to: string, subject: string) { this.sent.push({ to, subject }); return { receipt: `fixture-${this.sent.length}` }; }
}
export function makeFixtureGateway() { return { gateway: new FixtureGateway(), egress: fixtureEgressPolicy() }; }
