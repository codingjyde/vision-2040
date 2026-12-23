// In-memory IdentityStore + ProvisionStore for contract tests.
import { randomUUID } from 'node:crypto';
import type { AccountRecord, IdentityStore, SessionRecord } from '../../repository-service/identity.js';
import type { ProvisionStore } from '../../repository-service/provision-account.js';

export class InMemoryIdentityStore implements IdentityStore, ProvisionStore {
  accounts = new Map<string, AccountRecord>(); // key issuer|subject
  sessions = new Map<string, SessionRecord>();
  grants: { accountId: string; role: string; workstream: string | null; documentType: string | null }[] = [];
  async findByIssuerSubject(issuer: string, subject: string) { return this.accounts.get(`${issuer}|${subject}`) ?? null; }
  async findAccountById(id: string) { return [...this.accounts.values()].find((a) => a.id === id) ?? null; }
  async insertAccount(a: AccountRecord) { this.accounts.set(`${a.issuer}|${a.subject}`, a); }
  async addRoleGrant(g: { accountId: string; role: string; workstream: string | null; documentType: string | null }) { this.grants.push(g); }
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
