// Migration 010: invite-by-email. Pending accounts have no issuer/subject
// until first verified login binds them permanently. DOWN refuses to run
// while pending invited accounts exist (subject IS NULL or issuer IS NULL):
// bind or remove them first, otherwise SET NOT NULL would fail.
// Replaces the
// (issuer, subject) unique constraint with a partial unique index over
// bound accounts only, and adds a partial unique index on lower(google_email)
// for active accounts so duplicate invites fail cleanly with 23505.
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('ALTER TABLE accounts ALTER COLUMN subject DROP NOT NULL');
  pgm.sql('ALTER TABLE accounts ALTER COLUMN issuer DROP NOT NULL');
  pgm.addColumn('accounts', { display_name: { type: 'text' } });
  // Drop the existing constraint, then recreate uniqueness as a partial index
  // covering only bound accounts (subject IS NOT NULL).
  pgm.dropConstraint('accounts', 'accounts_issuer_subject_key');
  pgm.sql(`CREATE UNIQUE INDEX accounts_issuer_subject_key ON accounts (issuer, subject) WHERE subject IS NOT NULL`);
  pgm.sql(`CREATE UNIQUE INDEX accounts_active_google_email_key ON accounts (lower(google_email)) WHERE active = true`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  // Preflight: pending invites cannot satisfy SET NOT NULL below.
  pgm.sql(`DO $$ DECLARE pending_count integer;
    BEGIN SELECT count(*) INTO pending_count FROM accounts WHERE subject IS NULL OR issuer IS NULL;
    IF pending_count > 0 THEN RAISE EXCEPTION 'Cannot roll back migration 010: pending invited accounts exist (bind or remove them first)'; END IF;
  END $$;`);
  pgm.sql('DROP INDEX IF EXISTS accounts_active_google_email_key');
  pgm.sql('DROP INDEX IF EXISTS accounts_issuer_subject_key');
  pgm.addConstraint('accounts', 'accounts_issuer_subject_key', { unique: ['issuer', 'subject'] });
  pgm.dropColumn('accounts', ['display_name']);
  pgm.sql('ALTER TABLE accounts ALTER COLUMN issuer SET NOT NULL');
  pgm.sql('ALTER TABLE accounts ALTER COLUMN subject SET NOT NULL');
}
