// Migration 016: per-owner conversation groups and nullable conversations.group_id.
// Requires PostgreSQL 15+ for column-specific ON DELETE SET NULL (group_id).
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('conversation_groups', {
    id: { type: 'text', primaryKey: true },
    owner_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('conversation_groups', 'conversation_groups_id_owner_key', {
    unique: ['id', 'owner_id'],
  });
  pgm.sql('CREATE UNIQUE INDEX conversation_groups_owner_lower_name_idx ON conversation_groups (owner_id, lower(name))');
  pgm.sql('CREATE INDEX conversation_groups_owner_idx ON conversation_groups (owner_id)');
  pgm.sql('ALTER TABLE conversations ADD COLUMN group_id text');
  pgm.sql(
    'ALTER TABLE conversations ADD CONSTRAINT conversations_group_owner_fk '
    + 'FOREIGN KEY (group_id, owner_id) REFERENCES conversation_groups (id, owner_id) '
    + 'ON DELETE SET NULL (group_id)',
  );
  pgm.sql('CREATE INDEX conversations_group_idx ON conversations (group_id)');
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_group_owner_fk');
  pgm.sql('DROP INDEX IF EXISTS conversations_group_idx');
  pgm.sql('ALTER TABLE conversations DROP COLUMN IF EXISTS group_id');
  pgm.sql('DROP INDEX IF EXISTS conversation_groups_owner_lower_name_idx');
  pgm.sql('DROP INDEX IF EXISTS conversation_groups_owner_idx');
  pgm.dropTable('conversation_groups');
}
