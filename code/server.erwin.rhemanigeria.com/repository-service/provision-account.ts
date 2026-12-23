// Admin provisioning (T008). Accounts are created only by an admin; the
// final decision authority has at most one active binding (Decision 0004,
// enforced here and by the partial unique index in migration 001).
// PostgreSQL stores run count + account insert + grants in ONE transaction
// under a transaction-scoped advisory lock, so concurrent provisioning
// cannot create two approver accounts. The in-memory store keeps its own
// check-then-insert (single-threaded tests; no transaction available).
import { randomUUID } from 'node:crypto';
import { conflict, validationError } from '../common/errors.js';
import type { AccountRecord } from './identity.js';

export type ProvisionQueryable = {
  findByIssuerSubject(issuer: string, subject: string): Promise<AccountRecord | null>;
  countActiveDecisionApprovers(excludingAccountId?: string): Promise<number>;
  insertAccount(account: AccountRecord): Promise<void>;
  addRoleGrant(grant: { accountId: string; role: string; workstream: string | null; documentType: string | null }): Promise<void>;
};

export interface ProvisionStore extends ProvisionQueryable {
  // Optional: when present, provisionAccount runs entirely inside this
  // transaction (count check, account insert and all grants atomic).
  runProvisionTransaction?<T>(fn: (q: ProvisionQueryable) => Promise<T>): Promise<T>;
}

export interface ProvisionInput {
  issuer: string; subject: string; googleEmail: string;
  workstreams: string[]; roles: { role: string; workstream: string | null; documentType?: string | null }[];
  approvalRecord: string; emailVerified?: boolean; // defaults to false: only verified mail may authenticate
}

const FINAL_AUTHORITY_ROLE = 'decision_approver';

async function provisionWithQueryable(q: ProvisionQueryable, input: ProvisionInput): Promise<AccountRecord> {
  if (await q.findByIssuerSubject(input.issuer, input.subject)) throw conflict('Account already provisioned');
  const isFinalAuthority = input.roles.some((r) => r.role === FINAL_AUTHORITY_ROLE);
  if (isFinalAuthority && (await q.countActiveDecisionApprovers()) >= 1) {
    throw conflict('A final decision authority is already bound (Decision 0004: at most one active binding)');
  }
  const account: AccountRecord = {
    id: randomUUID(), issuer: input.issuer, subject: input.subject,
    googleEmail: input.googleEmail, emailVerified: input.emailVerified ?? false, active: true, approvalRecord: input.approvalRecord,
  };
  await q.insertAccount(account);
  for (const r of input.roles) {
    await q.addRoleGrant({ accountId: account.id, role: r.role, workstream: r.workstream, documentType: r.documentType ?? null });
  }
  return account;
}

export async function provisionAccount(store: ProvisionStore, input: ProvisionInput, grantedBy: string): Promise<AccountRecord> {
  void grantedBy;
  if (!input.issuer || !input.subject || !input.googleEmail || !input.approvalRecord) {
    throw validationError('Provisioning requires issuer, subject, verified email and an approval record');
  }
  if (store.runProvisionTransaction) return store.runProvisionTransaction((q) => provisionWithQueryable(q, input));
  return provisionWithQueryable(store, input);
}

export { FINAL_AUTHORITY_ROLE };
