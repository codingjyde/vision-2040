// Migration 003: append-only audit events (T012). No application role is
// granted UPDATE/DELETE on audit_events, and triggers reject both so the
// trail cannot be altered even with a mistaken grant.
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('audit_events', {
    id: { type: 'text', primaryKey: true },
    actor_account_id: { type: 'text' },
    actor_kind: { type: 'text', notNull: true },
    action: { type: 'text', notNull: true },
    subject_type: { type: 'text', notNull: true },
    subject_id: { type: 'text', notNull: true },
    workstream: { type: 'text' },
    correlation_id: { type: 'text', notNull: true },
    detail_hash: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('audit_events', ['subject_type', 'subject_id']);
  pgm.sql(`
    CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'audit_events is append-only'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
    CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP TRIGGER IF EXISTS audit_events_no_update ON audit_events; DROP TRIGGER IF EXISTS audit_events_no_delete ON audit_events; DROP FUNCTION IF EXISTS prevent_audit_mutation();');
  pgm.dropTable('audit_events');
}
