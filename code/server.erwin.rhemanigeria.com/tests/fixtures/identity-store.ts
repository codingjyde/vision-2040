// In-memory IdentityStore + ProvisionStore for contract tests.
import { randomUUID } from 'node:crypto';
import type { AccountRecord, IdentityStore, SessionRecord } from '../../repository-service/identity.js';
import type { ProvisionStore } from '../../repository-service/provision-account.js';
import type { AuditEvent, AuditStore } from '../../common/audit.js';
import { conflict } from '../../common/errors.js';

export class InMemoryIdentityStore implements IdentityStore, ProvisionStore {
  accounts = new Map<string, AccountRecord>(); // keyed by account id
  sessions = new Map<string, SessionRecord>();
  grants: { accountId: string; role: string; workstream: string | null; documentType: string | null }[] = [];
  roleGrantHistory: { accountId: string; grantId: string | null; role: string; workstream: string | null; documentType: string | null; action: string; changedByAccountId: string | null; reason: string | null }[] = [];
  memberships: { accountId: string; workstream: string }[] = [];
  async findByIssuerSubject(issuer: string, subject: string) {
    return [...this.accounts.values()].find((a) => a.issuer === issuer && a.subject === subject) ?? null;
  }
  async findPendingInviteByEmail(email: string) {
    const lower = email.toLowerCase();
    return [...this.accounts.values()].find((a) => a.subject === null && a.active && a.googleEmail.toLowerCase() === lower) ?? null;
  }
  async bindSubject(accountId: string, issuer: string, subject: string): Promise<boolean> {
    const a = this.accounts.get(accountId);
    if (!a || a.subject !== null || !a.active) return false;
    this.accounts.set(accountId, { ...a, issuer, subject, emailVerified: true });
    return true;
  }
  async bindSubjectAndAudit(accountId: string, issuer: string, subject: string, event: Omit<AuditEvent, 'id' | 'createdAt'>, audit?: AuditStore): Promise<boolean> {
    // Single synchronous step: bind only if unbound+active, then audit;
    // an audit failure reverts the bind so no partial state remains.
    const a = this.accounts.get(accountId);
    if (!a || a.subject !== null || !a.active) return false;
    this.accounts.set(accountId, { ...a, issuer, subject, emailVerified: true });
    if (audit) { try { await audit.append(event); } catch (e) { this.accounts.set(accountId, a); throw e; } }
    return true;
  }
  async findAccountById(id: string) { return this.accounts.get(id) ?? null; }
  async insertAccount(a: AccountRecord) {
    if (a.subject !== null && [...this.accounts.values()].some((x) => x.issuer === a.issuer && x.subject === a.subject)) throw conflict('Account already provisioned');
    if (a.active && [...this.accounts.values()].some((x) => x.active && x.googleEmail.toLowerCase() === a.googleEmail.toLowerCase())) throw conflict('Account already provisioned');
    this.accounts.set(a.id, { ...a, googleEmail: a.googleEmail.toLowerCase() });
  }
  async addRoleGrant(g: { accountId: string; role: string; workstream: string | null; documentType: string | null }) { this.grants.push(g); return randomUUID(); }
  async addRoleGrantHistory(e: { accountId: string; grantId: string | null; role: string; workstream: string | null; documentType: string | null; action: 'granted' | 'revoked'; changedByAccountId: string | null; reason: string | null }) { this.roleGrantHistory.push(e); }
  async addMembership(m: { accountId: string; workstream: string }) { if (!this.memberships.some((x) => x.accountId === m.accountId && x.workstream === m.workstream)) this.memberships.push(m); }
  async countActiveDecisionApprovers(excludingAccountId?: string) {
    const ids = new Set(this.grants.filter((g) => g.role === 'decision_approver' && g.accountId !== excludingAccountId).map((g) => g.accountId));
    return ids.size;
  }
  async createSession(accountId: string, ttlSeconds: number): Promise<SessionRecord> {
    const s: SessionRecord = { id: randomUUID(), accountId, csrfToken: randomUUID(), createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(), revokedAt: null };
    this.sessions.set(s.id, s); return s;
  }
  async findSession(id: string) { return this.sessions.get(id) ?? null; }
  async revokeSession(id: string) { const s = this.sessions.get(id); if (s) s.revokedAt = new Date().toISOString(); }
}
