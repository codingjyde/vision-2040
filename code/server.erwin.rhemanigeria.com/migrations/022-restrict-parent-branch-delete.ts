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
        WHERE conrelid = 'conversations'::regclass
          AND contype = 'f'
          AND confrelid IN ('conversations'::regclass, 'requests'::regclass)
      LOOP
        EXECUTE format('ALTER TABLE conversations DROP CONSTRAINT %I', c.conname);
      END LOOP;
    END $$;
  `);
  pgm.sql(`
    ALTER TABLE conversations
      ADD CONSTRAINT conversations_parent_conversation_id_fkey
        FOREIGN KEY (parent_conversation_id) REFERENCES conversations(id) ON DELETE RESTRICT,
      ADD CONSTRAINT conversations_branched_from_request_id_fkey
        FOREIGN KEY (branched_from_request_id) REFERENCES requests(id) ON DELETE RESTRICT;
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE conversations
      DROP CONSTRAINT IF EXISTS conversations_parent_conversation_id_fkey,
      DROP CONSTRAINT IF EXISTS conversations_branched_from_request_id_fkey;
    ALTER TABLE conversations
      ADD CONSTRAINT conversations_parent_conversation_id_fkey
        FOREIGN KEY (parent_conversation_id) REFERENCES conversations(id) ON DELETE SET NULL,
      ADD CONSTRAINT conversations_branched_from_request_id_fkey
        FOREIGN KEY (branched_from_request_id) REFERENCES requests(id) ON DELETE SET NULL;
  `);
}
