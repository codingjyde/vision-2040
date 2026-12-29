import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumns('conversations', {
    parent_conversation_id: {
      type: 'text',
      notNull: false,
      references: 'conversations(id)',
      onDelete: 'SET NULL',
    },
    branched_from_request_id: {
      type: 'text',
      notNull: false,
      references: 'requests(id)',
      onDelete: 'SET NULL',
    },
  });
  pgm.createIndex('conversations', ['parent_conversation_id']);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropIndex('conversations', ['parent_conversation_id']);
  pgm.dropColumns('conversations', ['parent_conversation_id', 'branched_from_request_id']);
}
