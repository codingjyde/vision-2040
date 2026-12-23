import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('notifications', {
    id: { type: 'text', primaryKey: true }, unique_key: { type: 'text', notNull: true }, kind: { type: 'text', notNull: true },
    recipient_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    task_id: { type: 'text', references: 'tasks', onDelete: 'CASCADE' },
    status: { type: 'text', notNull: true, default: 'pending' }, receipt: { type: 'text' },
    payload: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('notifications', 'notifications_unique_key', { unique: ['unique_key'] });
}
export async function down(pgm: MigrationBuilder): Promise<void> { pgm.dropTable('notifications'); }
