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
import type { AuditEvent } from '../common/audit.js';

export type ProvisionQueryable = {
  findByIssuerSubject(issuer: string, subject: string): Promise<AccountRecord | null>;
  findPendingInviteByEmail?(email: string): Promise<AccountRecord | null>;
  countActiveDecisionApprovers(excludingAccountId?: string): Promise<number>;
  insertAccount(account: AccountRecord): Promise<void>;
  addRoleGrant(grant: { accountId: string; role: string; workstream: string | null; documentType: string | null }): Promise<void | string>;
  addRoleGrantWithId?(grant: { accountId: string; role: string; workstream: string | null; documentType: string | null }): Promise<string>;
  addRoleGrantHistory?(entry: { accountId: string; grantId: string | null; role: string; workstream: string | null; documentType: string | null; action: 'granted' | 'revoked'; changedByAccountId: string | null; reason: string | null }): Promise<void>;
  addMembership?(membership: { accountId: string; workstream: string }): Promise<void>;
  writeAudit?(event: Omit<AuditEvent, 'id' | 'createdAt'>): Promise<void>;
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

export interface InviteInput {
  googleEmail: string; displayName?: string | null;
  workstreams: string[]; roles: { role: string; workstream: string | null; documentType?: string | null }[];
  reason: string; invitedBy: string;
  audit?: Omit<AuditEvent, 'id' | 'createdAt' | 'subjectId'>;
}

async function inviteWithQueryable(q: ProvisionQueryable, input: InviteInput): Promise<AccountRecord> {
  const googleEmail = input.googleEmail.toLowerCase();
  if (q.findPendingInviteByEmail && await q.findPendingInviteByEmail(googleEmail)) {
    throw conflict('An active invite already exists for this email');
  }
  const isFinalAuthority = input.roles.some((r) => r.role === FINAL_AUTHORITY_ROLE);
  if (isFinalAuthority && (await q.countActiveDecisionApprovers()) >= 1) {
    throw conflict('A final decision authority is already bound (Decision 0004: at most one active binding)');
  }
  const account: AccountRecord = {
    id: randomUUID(), issuer: null, subject: null, googleEmail,
    displayName: input.displayName ?? null,
    emailVerified: false, active: true, approvalRecord: input.reason,
  };
  try {
    await q.insertAccount(account);
  } catch (e) {
    // PostgreSQL partial unique index on lower(google_email) (23505) and
    // in-memory duplicate guards both surface as a conflict.
    if ((e as { category?: string }).category === 'conflict') throw conflict('An active invite already exists for this email');
    throw e;
  }
  for (const r of input.roles) {
    const grantId = q.addRoleGrantWithId ? await q.addRoleGrantWithId({ accountId: account.id, role: r.role, workstream: r.workstream, documentType: r.documentType ?? null }) : (await q.addRoleGrant({ accountId: account.id, role: r.role, workstream: r.workstream, documentType: r.documentType ?? null }) ?? null);
    if (q.addRoleGrantHistory) await q.addRoleGrantHistory({ accountId: account.id, grantId, role: r.role, workstream: r.workstream, documentType: r.documentType ?? null, action: 'granted', changedByAccountId: input.invitedBy, reason: input.reason });
  }
  for (const ws of [...new Set(input.workstreams)]) if (q.addMembership) await q.addMembership({ accountId: account.id, workstream: ws });
  if (input.audit && q.writeAudit) await q.writeAudit({ ...input.audit, subjectId: account.id });
  return account;
}

export async function inviteByEmail(store: ProvisionStore, input: InviteInput): Promise<AccountRecord> {
  void input.invitedBy;
  if (!input.googleEmail?.trim() || !input.reason?.trim()) {
    throw validationError('Invite requires a Google email and a reason (approval record)');
  }
  if (!Array.isArray(input.workstreams) || !Array.isArray(input.roles)) {
    throw validationError('Invite requires workstreams and roles arrays');
  }
  if (store.runProvisionTransaction) return store.runProvisionTransaction((q) => inviteWithQueryable(q, input));
  return inviteWithQueryable(store, input);
}

export { FINAL_AUTHORITY_ROLE };
