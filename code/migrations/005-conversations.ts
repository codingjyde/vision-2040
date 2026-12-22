// Migration 005 (T027): private conversations, requests, responses, operations.
import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('conversations', {
    id: { type: 'text', primaryKey: true },
    owner_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    title: { type: 'text', notNull: true, default: '' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createTable('requests', {
    id: { type: 'text', primaryKey: true },
    conversation_id: { type: 'text', notNull: true, references: 'conversations', onDelete: 'CASCADE' },
    idempotency_key: { type: 'text', notNull: true },
    text: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('requests', 'requests_idem_key', { unique: ['conversation_id', 'idempotency_key'] });
  pgm.createTable('responses', {
    id: { type: 'text', primaryKey: true },
    request_id: { type: 'text', notNull: true, references: 'requests', onDelete: 'CASCADE' },
    conversation_id: { type: 'text', notNull: true, references: 'conversations', onDelete: 'CASCADE' },
    text: { type: 'text', notNull: true },
    serving_model: { type: 'text', notNull: true },
    citations: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
    degraded: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createTable('operations', {
    id: { type: 'text', primaryKey: true },
    owner_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    conversation_id: { type: 'text', notNull: true, references: 'conversations', onDelete: 'CASCADE' },
    request_id: { type: 'text', notNull: true, references: 'requests', onDelete: 'CASCADE' },
    status: { type: 'text', notNull: true, default: 'queued' },
    error_category: { type: 'text' },
    response_id: { type: 'text', references: 'responses', onDelete: 'SET NULL' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
}
export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('operations'); pgm.dropTable('responses'); pgm.dropTable('requests'); pgm.dropTable('conversations');
}
