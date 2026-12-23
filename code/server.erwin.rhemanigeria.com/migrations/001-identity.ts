// Migration 001: identity (T005). Accounts, sessions, memberships, role
// grants, document read grants. Final authority: at most one active binding.
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('accounts', {
    id: { type: 'text', primaryKey: true },
    issuer: { type: 'text', notNull: true },
    subject: { type: 'text', notNull: true },
    google_email: { type: 'text', notNull: true },
    email_verified: { type: 'boolean', notNull: true, default: false },
    active: { type: 'boolean', notNull: true, default: false },
    approval_record: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('accounts', 'accounts_issuer_subject_key', { unique: ['issuer', 'subject'] });
  pgm.createTable('sessions', {
    id: { type: 'text', primaryKey: true },
    account_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    csrf_token: { type: 'text', notNull: true },
    last_access: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    expires_at: { type: 'timestamptz', notNull: true },
    revoked_at: { type: 'timestamptz' },
  });
  pgm.createTable('memberships', {
    id: { type: 'text', primaryKey: true },
    account_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    workstream: { type: 'text', notNull: true },
    active: { type: 'boolean', notNull: true, default: true },
  });
  pgm.addConstraint('memberships', 'memberships_account_workstream_key', { unique: ['account_id', 'workstream'] });
  pgm.createTable('role_grants', {
    id: { type: 'text', primaryKey: true },
    account_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    role: { type: 'text', notNull: true },
    workstream: { type: 'text' },
    document_type: { type: 'text' },
    active: { type: 'boolean', notNull: true, default: true },
    granted_by: { type: 'text' },
    granted_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  // Nullable scope columns cannot use a plain unique constraint (NULLs are
  // distinct), so the scope uniqueness uses COALESCE expressions.
  pgm.sql(`CREATE UNIQUE INDEX role_grants_scope_key ON role_grants
    (account_id, role, COALESCE(workstream, ''), COALESCE(document_type, ''))`);
  // Decision 0004: at most one active decision_approver ACCOUNT overall.
  // The partial unique index is keyed on account_id (not role alone), so a
  // single approver account may hold one grant per workstream (nine grants)
  // while duplicate grants for the same account/scope are rejected. The
  // single-account rule itself is enforced by provisionAccount counting
  // distinct active approver accounts (the index cannot express
  // "one distinct account" without blocking per-workstream grants).
  pgm.sql(`CREATE UNIQUE INDEX role_grants_active_approver_scope_key ON role_grants
    (account_id, COALESCE(workstream, ''), COALESCE(document_type, ''))
    WHERE role = 'decision_approver' AND active`);
  pgm.createTable('document_read_grants', {
    id: { type: 'text', primaryKey: true },
    account_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    document_path: { type: 'text', notNull: true },
    active: { type: 'boolean', notNull: true, default: true },
  });
  pgm.addConstraint('document_read_grants', 'document_read_grants_account_path_key', { unique: ['account_id', 'document_path'] });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('document_read_grants');
  pgm.dropTable('role_grants');
  pgm.dropTable('memberships');
  pgm.dropTable('sessions');
  pgm.dropTable('accounts');
}
