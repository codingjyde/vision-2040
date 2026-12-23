// Migration 009: host admin (Chunk 1). Accounts activity/suspension columns,
// append-only role_grant_history and error_events, feature_flags seeds.
import type { MigrationBuilder } from 'node-pg-migrate';

const FLAGS: [string, boolean, string][] = [
  ['conversations_enabled', true, 'Allow submitting new Requests; existing history remains readable when off.'],
  ['sse_realtime', true, 'Enable SSE live updates; clients fall back to polling when off.'],
  ['streaming_responses', true, 'Enable stream: true in HttpGateway when supported by the provider.'],
  ['decision_drafts', false, 'Gate decision draft creation and approval submission until the retrieval gate passes.'],
  ['tasks_approvals', true, 'Allow approve, reject and comment actions on assigned Tasks.'],
  ['knowledge_capture', false, 'Enable conversation-to-draft capture suggestion cards (FR-043).'],
  ['byom', false, 'Enable Bring Your Own Model gateway access (FR-028).'],
  ['notifications_email', false, 'Enable outbound ZeptoMail urgent, digest and escalation emails.'],
  ['pdf_ocr', true, 'Enable local OCR fallback during background PDF indexing.'],
  ['maintenance_mode', false, 'Show a read-only banner in the main app and block mutations.'],
];

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumn('accounts', { last_login_at: { type: 'timestamptz' } });
  pgm.addColumn('accounts', { last_active_at: { type: 'timestamptz' } });
  pgm.addColumn('accounts', { suspended_at: { type: 'timestamptz' } });
  pgm.addColumn('accounts', { suspension_reason: { type: 'text' } });

  // FK intent: changed_by_account_id and updated_by_account_id deliberately
  // have no FK, preserving the actor identity after actor deletion in the
  // append-only audit trail. role_grant_history.account_id CASCADE is
  // intentional: history rows belong to the account being audited, unlike
  // audit_events which uses no FK for preservation.
  pgm.createTable('role_grant_history', {
    id: { type: 'text', primaryKey: true },
    account_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    grant_id: { type: 'text' },
    role: { type: 'text', notNull: true },
    workstream: { type: 'text' },
    document_type: { type: 'text' },
    action: { type: 'text', notNull: true },
    effective_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    changed_by_account_id: { type: 'text' },
    reason: { type: 'text' },
  });
  pgm.addConstraint('role_grant_history', 'role_grant_history_action_check', { check: "action IN ('granted', 'revoked')" });
  pgm.createIndex('role_grant_history', ['account_id']);
  pgm.createIndex('role_grant_history', ['effective_at']);
  pgm.sql(`
    CREATE OR REPLACE FUNCTION prevent_role_grant_history_mutation() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'role_grant_history is append-only'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER role_grant_history_no_update BEFORE UPDATE ON role_grant_history
      FOR EACH ROW EXECUTE FUNCTION prevent_role_grant_history_mutation();
    CREATE TRIGGER role_grant_history_no_delete BEFORE DELETE ON role_grant_history
      FOR EACH ROW EXECUTE FUNCTION prevent_role_grant_history_mutation();
  `);

  pgm.createTable('error_events', {
    id: { type: 'text', primaryKey: true },
    account_id: { type: 'text', references: 'accounts', onDelete: 'SET NULL' },
    correlation_id: { type: 'text', notNull: true },
    source: { type: 'text', notNull: true },
    route: { type: 'text' },
    category: { type: 'text' },
    message: { type: 'text', notNull: true },
    status_code: { type: 'integer' },
    occurred_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('error_events', 'error_events_source_check', { check: "source IN ('server', 'web')" });
  pgm.createIndex('error_events', ['account_id']);
  pgm.createIndex('error_events', ['occurred_at']);
  pgm.sql(`
    CREATE OR REPLACE FUNCTION prevent_error_events_mutation() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'error_events is append-only'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER error_events_no_update BEFORE UPDATE ON error_events
      FOR EACH ROW EXECUTE FUNCTION prevent_error_events_mutation();
    CREATE TRIGGER error_events_no_delete BEFORE DELETE ON error_events
      FOR EACH ROW EXECUTE FUNCTION prevent_error_events_mutation();
  `);

  pgm.createTable('feature_flags', {
    key: { type: 'text', primaryKey: true },
    enabled: { type: 'boolean', notNull: true, default: false },
    description: { type: 'text' },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_by_account_id: { type: 'text' },
  });
  const sqlEscape = (v: string) => v.replace(/'/g, "''");
  for (const [key, enabled, description] of FLAGS) {
    pgm.sql(`INSERT INTO feature_flags (key, enabled, description) VALUES ('${sqlEscape(key)}', ${enabled}, '${sqlEscape(description)}') ON CONFLICT (key) DO NOTHING`);
  }
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP TRIGGER IF EXISTS error_events_no_update ON error_events; DROP TRIGGER IF EXISTS error_events_no_delete ON error_events; DROP FUNCTION IF EXISTS prevent_error_events_mutation();');
  pgm.dropTable('error_events');
  pgm.sql('DROP TRIGGER IF EXISTS role_grant_history_no_update ON role_grant_history; DROP TRIGGER IF EXISTS role_grant_history_no_delete ON role_grant_history; DROP FUNCTION IF EXISTS prevent_role_grant_history_mutation();');
  pgm.dropTable('role_grant_history');
  pgm.dropTable('feature_flags');
  pgm.dropColumn('accounts', ['last_login_at', 'last_active_at', 'suspended_at', 'suspension_reason']);
}
