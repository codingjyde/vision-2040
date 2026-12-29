import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    DO $$
    DECLARE
      c RECORD;
    BEGIN
      FOR c IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'decision_drafts'::regclass
          AND contype = 'f'
          AND confrelid IN ('conversations'::regclass, 'requests'::regclass)
      LOOP
        EXECUTE format('ALTER TABLE decision_drafts DROP CONSTRAINT %I', c.conname);
      END LOOP;
    END $$;
  `);
  pgm.sql(`
    ALTER TABLE decision_drafts
      ADD CONSTRAINT decision_drafts_conversation_id_fkey
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE RESTRICT,
      ADD CONSTRAINT decision_drafts_request_id_fkey
        FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE RESTRICT;
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE decision_drafts
      DROP CONSTRAINT IF EXISTS decision_drafts_conversation_id_fkey,
      DROP CONSTRAINT IF EXISTS decision_drafts_request_id_fkey;
    ALTER TABLE decision_drafts
      ADD CONSTRAINT decision_drafts_conversation_id_fkey
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      ADD CONSTRAINT decision_drafts_request_id_fkey
        FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE;
  `);
}
