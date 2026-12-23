import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('programme_state', {
    id: { type: 'text', primaryKey: true }, workstream: { type: 'text', notNull: true }, owner_id: { type: 'text' },
    blockers: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
    deliverables: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
    source_path: { type: 'text', notNull: true }, source_version: { type: 'text', notNull: true },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('programme_state', 'programme_state_ws_unique', { unique: ['workstream'] });
}
export async function down(pgm: MigrationBuilder): Promise<void> { pgm.dropTable('programme_state'); }
