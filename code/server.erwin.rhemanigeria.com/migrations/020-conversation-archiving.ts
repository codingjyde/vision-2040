import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumn('conversations', {
    archived_at: {
      type: 'timestamptz',
      notNull: false,
    },
  });
  pgm.createIndex('conversations', ['owner_id', 'archived_at']);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropIndex('conversations', ['owner_id', 'archived_at']);
  pgm.dropColumn('conversations', 'archived_at');
}
