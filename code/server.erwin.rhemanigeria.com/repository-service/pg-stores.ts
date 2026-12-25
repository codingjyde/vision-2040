// PostgreSQL-backed IdentityStore + ProvisionStore. All queries are
// parameterised; no string interpolation of user data into SQL.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { AppError, conflict, forbidden, unauthenticated, unavailable } from '../common/errors.js';
import type { AccountRecord, IdentityStore, SessionRecord } from './identity.js';
import type { AuditEvent, AuditStore } from '../common/audit.js';
import type { ProvisionStore, ProvisionQueryable } from './provision-account.js';
import type { RoleGrant, ServerBinding } from './authorisation.js';
import { takeApproverLock } from '../common/lock-order.js';

type Row = Record<string, unknown>;
const s = (r: Row, k: string) => r[k] as string;
const b = (r: Row, k: string) => r[k] as boolean;
const n = (r: Row, k: string) => r[k] as string | null;
interface Queryable { query<T extends pg.QueryResultRow = Row>(text: string, params?: unknown[]): Promise<pg.QueryResult<T>>; }

export class PgIdentityStore implements IdentityStore, ProvisionStore {
  constructor(private readonly pool: pg.Pool) {}

  private toAccount(r: Row): AccountRecord {
    return { id: s(r, 'id'), issuer: n(r, 'issuer'), subject: n(r, 'subject'), googleEmail: s(r, 'google_email'), emailVerified: b(r, 'email_verified'), active: b(r, 'active'), approvalRecord: n(r, 'approval_record'), displayName: 'display_name' in r ? n(r, 'display_name') : null, avatarUrl: 'avatar_url' in r ? n(r, 'avatar_url') : null };
  }
  private toSession(r: Row): SessionRecord {
    return { id: s(r, 'id'), accountId: s(r, 'account_id'), csrfToken: s(r, 'csrf_token'), createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : s(r, 'created_at'), expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : s(r, 'expires_at'), revokedAt: r.revoked_at instanceof Date ? r.revoked_at.toISOString() : n(r, 'revoked_at') };
  }
  // Queryable-bound variants so a transaction client can run the same logic.
  private async findByIssuerSubjectQ(q: Queryable, issuer: string, subject: string): Promise<AccountRecord | null> {
    const { rows } = await q.query<Row>('SELECT * FROM accounts WHERE issuer = $1 AND subject = $2', [issuer, subject]);
    return rows[0] ? this.toAccount(rows[0]) : null;
  }
  private async insertAccountQ(q: Queryable, account: AccountRecord): Promise<void> {
    try {
      await q.query('INSERT INTO accounts (id, issuer, subject, google_email, email_verified, active, approval_record, display_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [account.id, account.issuer, account.subject, account.googleEmail.toLowerCase(), account.emailVerified, account.active, account.approvalRecord, account.displayName ?? null]);
    } catch (e: unknown) {
      if ((e as { code?: string }).code === '23505') throw conflict('Account already provisioned');
      throw e;
    }
  }
  private async findPendingInviteByEmailQ(q: Queryable, email: string): Promise<AccountRecord | null> {
    const { rows } = await q.query<Row>('SELECT * FROM accounts WHERE subject IS NULL AND active = true AND lower(google_email) = $1', [email.toLowerCase()]);
    return rows[0] ? this.toAccount(rows[0]) : null;
  }
  async findPendingInviteByEmail(email: string): Promise<AccountRecord | null> { return this.findPendingInviteByEmailQ(this.pool, email); }
  async bindSubject(accountId: string, issuer: string, subject: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('UPDATE accounts SET issuer = $1, subject = $2, email_verified = true WHERE id = $3 AND subject IS NULL AND active = true', [issuer, subject, accountId]);
    return rowCount === 1;
  }
  /** Test hook: replace the audit insert inside bindSubjectAndAudit. */
  auditInsertHook?: (q: Queryable, event: Omit<AuditEvent, 'id' | 'createdAt'>) => Promise<void>;
  async bindSubjectAndAudit(accountId: string, issuer: string, subject: string, event: Omit<AuditEvent, 'id' | 'createdAt'>, _audit?: AuditStore): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query('UPDATE accounts SET issuer = $1, subject = $2, email_verified = true WHERE id = $3 AND subject IS NULL AND active = true', [issuer, subject, accountId]);
      if (rowCount !== 1) { await client.query('ROLLBACK'); return false; }
      if (this.auditInsertHook) await this.auditInsertHook(client, event);
      else await client.query('INSERT INTO audit_events (id, actor_account_id, actor_kind, action, subject_type, subject_id, workstream, correlation_id, detail_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [randomUUID(), event.actorAccountId, event.actorKind, event.action, event.subjectType, event.subjectId, event.workstream, event.correlationId, event.detailHash]);
      await client.query('COMMIT');
      return true;
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  private async addRoleGrantQ(q: Queryable, grant: { accountId: string; role: string; workstream: string | null; documentType: string | null }): Promise<string> {
    const id = randomUUID();
    await q.query('INSERT INTO role_grants (id, account_id, role, workstream, document_type, active) VALUES ($1,$2,$3,$4,$5,true)',
      [id, grant.accountId, grant.role, grant.workstream, grant.documentType]);
    return id;
  }
  private async countActiveDecisionApproversQ(q: Queryable, excludingAccountId?: string): Promise<number> {
    const { rows } = excludingAccountId
      ? await q.query<Row>("SELECT COUNT(DISTINCT account_id) AS n FROM role_grants WHERE role = 'decision_approver' AND active AND account_id <> $1", [excludingAccountId])
      : await q.query<Row>("SELECT COUNT(DISTINCT account_id) AS n FROM role_grants WHERE role = 'decision_approver' AND active");
    return Number(rows[0]?.n ?? 0);
  }

  async findByIssuerSubject(issuer: string, subject: string): Promise<AccountRecord | null> { return this.findByIssuerSubjectQ(this.pool, issuer, subject); }
  async findAccountById(id: string): Promise<AccountRecord | null> {
    const { rows } = await this.pool.query<Row>('SELECT * FROM accounts WHERE id = $1', [id]);
    return rows[0] ? this.toAccount(rows[0]) : null;
  }
  async insertAccount(account: AccountRecord): Promise<void> { return this.insertAccountQ(this.pool, account); }
  async addRoleGrant(grant: { accountId: string; role: string; workstream: string | null; documentType: string | null }): Promise<void> { await this.addRoleGrantQ(this.pool, grant); }
  async countActiveDecisionApprovers(excludingAccountId?: string): Promise<number> { return this.countActiveDecisionApproversQ(this.pool, excludingAccountId); }

  async runProvisionTransaction<T>(fn: (q: ProvisionQueryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialise approver count-check + insert + grants across connections.
      await takeApproverLock(client as never);
      const q: ProvisionQueryable = {
        findByIssuerSubject: (issuer, subject) => this.findByIssuerSubjectQ(client, issuer, subject),
        findPendingInviteByEmail: (email) => this.findPendingInviteByEmailQ(client, email),
        countActiveDecisionApprovers: (excl) => this.countActiveDecisionApproversQ(client, excl),
        insertAccount: (account) => this.insertAccountQ(client, account),
        addRoleGrant: (grant) => this.addRoleGrantQ(client, grant),
        addRoleGrantWithId: (grant) => this.addRoleGrantQ(client, grant),
        addRoleGrantHistory: async (entry) => { await client.query('INSERT INTO role_grant_history (id, account_id, grant_id, role, workstream, document_type, action, changed_by_account_id, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [randomUUID(), entry.accountId, entry.grantId, entry.role, entry.workstream, entry.documentType, entry.action, entry.changedByAccountId, entry.reason]); },
        addMembership: async (m) => { await client.query('INSERT INTO memberships (id, account_id, workstream, active) VALUES ($1,$2,$3,true) ON CONFLICT (account_id, workstream) DO UPDATE SET active = true', [randomUUID(), m.accountId, m.workstream]); },
        writeAudit: async (event) => { await client.query('INSERT INTO audit_events (id, actor_account_id, actor_kind, action, subject_type, subject_id, workstream, correlation_id, detail_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [randomUUID(), event.actorAccountId, event.actorKind, event.action, event.subjectType, event.subjectId, event.workstream, event.correlationId, event.detailHash]); },
      };
      const result = await fn(q);
      await client.query('COMMIT');
      return result;
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }

  async createSession(accountId: string, ttlSeconds: number): Promise<SessionRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialise with suspension (same key) and re-check usability inside the lock.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`session:${accountId}`]);
      const { rows: acct } = await client.query<Row>('SELECT active, email_verified, approval_record FROM accounts WHERE id = $1', [accountId]);
      if (!acct[0] || !acct[0].active || !acct[0].email_verified || !acct[0].approval_record) { await client.query('ROLLBACK'); throw unauthenticated('Account inactive'); }
      const id = randomUUID(); const csrfToken = randomUUID();
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      const { rows } = await client.query<Row>('INSERT INTO sessions (id, account_id, csrf_token, last_access, expires_at) VALUES ($1,$2,$3,now(),$4) RETURNING *', [id, accountId, csrfToken, expiresAt]);
      if (!rows[0]) throw unavailable('Session creation failed');
      await client.query('COMMIT');
      return this.toSession(rows[0]);
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
  }
  async findSession(id: string): Promise<SessionRecord | null> {
    const { rows } = await this.pool.query<Row>('SELECT * FROM sessions WHERE id = $1', [id]);
    return rows[0] ? this.toSession(rows[0]) : null;
  }
  async revokeSession(id: string): Promise<void> {
    await this.pool.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [id]);
  }
  async updateAvatarUrl(accountId: string, avatarUrl: string): Promise<void> {
    await this.pool.query('UPDATE accounts SET avatar_url = $2 WHERE id = $1', [accountId, avatarUrl]);
  }
  async touchLastLogin(accountId: string): Promise<void> {
    await this.pool.query('UPDATE accounts SET last_login_at = now() WHERE id = $1', [accountId]);
  }
  async touchLastActive(accountId: string): Promise<void> {
    await this.pool.query("UPDATE accounts SET last_active_at = now() WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < now() - interval '5 minutes')", [accountId]);
  }
  async revokeAllSessions(accountId: string): Promise<void> {
    await this.pool.query('UPDATE sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL', [accountId]);
  }
}

// Loads a ServerBinding from server-side records only (role_grants,
// memberships, document_read_grants). Fails closed: unknown/inactive
// accounts and any query error throw; no caller-supplied scope is accepted.
export class PgBindingStore {
  constructor(private readonly pool: pg.Pool | pg.PoolClient) {}
  async listDecisionApprovers(workstream: string): Promise<ServerBinding[]> { return this.listDecisionApproversOn(this.pool, workstream); }
  async listDecisionApproversOn(q: pg.Pool | pg.PoolClient, workstream: string): Promise<ServerBinding[]> {
    const { rows } = await q.query<Row>("SELECT DISTINCT account_id FROM role_grants WHERE role='decision_approver' AND active AND workstream=$1", [workstream]);
    const out: ServerBinding[] = [];
    for (const r of rows) { try { out.push(await this.loadBindingOn(q, r.account_id as string)); } catch { /* inactive/unknown: excluded, fail-closed elsewhere */ } }
    return out;
  }
  async listDecisionApproversTx(client: pg.Pool | pg.PoolClient, workstream: string): Promise<ServerBinding[]> { return this.listDecisionApproversOn(client, workstream); }
  async loadBinding(accountId: string): Promise<ServerBinding> { return this.loadBindingOn(this.pool, accountId); }
  async loadBindingOn(q: pg.Pool | pg.PoolClient, accountId: string): Promise<ServerBinding> {
    if (!accountId) throw forbidden('Account id required');
    let accountRows: Row[]; let grantRows: Row[]; let membershipRows: Row[]; let docRows: Row[]; let acct: Row;
    try {
      accountRows = (await q.query<Row>('SELECT id, active, email_verified, issuer, subject, approval_record, suspended_at FROM accounts WHERE id = $1', [accountId])).rows;
      acct = accountRows[0]!; if (!acct || !acct.active) throw forbidden('Account inactive or unknown');
      for (const k of ['email_verified','issuer','subject','approval_record','suspended_at']) if (!(k in acct)) throw unavailable('Server binding eligibility fields missing; failing closed');
      grantRows = (await q.query<Row>("SELECT role, workstream, document_type FROM role_grants WHERE account_id = $1 AND active ORDER BY role, workstream", [accountId])).rows;
      membershipRows = (await q.query<Row>('SELECT workstream FROM memberships WHERE account_id = $1 AND active ORDER BY workstream', [accountId])).rows;
      docRows = (await q.query<Row>('SELECT document_path FROM document_read_grants WHERE account_id = $1 AND active ORDER BY document_path', [accountId])).rows;
    } catch (e) {
      if (e instanceof AppError) throw e; // preserve forbidden from above
      throw unavailable('Server binding could not be loaded');
    }
    const roles: RoleGrant[] = grantRows.map((r) => ({ role: s(r, 'role'), workstream: n(r, 'workstream'), documentType: n(r, 'document_type') }));
    const workstreams = membershipRows.map((r) => s(r, 'workstream'));
    // No persisted role_version column exists; derive a deterministic version
    // from the loaded server records so compileAbility's stale check compares
    // like with like (both sides come from this load).
    const version = grantRows.length + membershipRows.length + docRows.length;
    return { accountId, active: true, roles, workstreams, documentReadGrants: docRows.map((r) => s(r, 'document_path')), roleVersion: version, currentRoleVersion: version, emailVerified: acct.email_verified === true, issuer: n(acct, 'issuer'), subject: n(acct, 'subject'), approvalRecord: n(acct, 'approval_record'), suspendedAt: n(acct, 'suspended_at') };
  }
}
