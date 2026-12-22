// Migration 002: durable worker jobs + transactional outbox (T011).
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('worker_jobs', {
    id: { type: 'text', primaryKey: true },
    operation_key: { type: 'text', notNull: true },
    kind: { type: 'text', notNull: true },
    payload: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    status: { type: 'text', notNull: true, default: 'pending' }, // pending|claimed|completed|failed
    attempt_token: { type: 'text' },
    claimed_by: { type: 'text' },
    lease_expires_at: { type: 'timestamptz' },
    attempts: { type: 'integer', notNull: true, default: 0 },
    max_attempts: { type: 'integer', notNull: true, default: 3 },
    available_at: { type: 'timestamptz' },
    correlation_id: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('worker_jobs', 'worker_jobs_operation_key_key', { unique: ['operation_key'] });
  pgm.createTable('outbox_events', {
    id: { type: 'text', primaryKey: true },
    operation_key: { type: 'text', notNull: true },
    event_type: { type: 'text', notNull: true },
    payload: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    correlation_id: { type: 'text', notNull: true, default: '' },
    published_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('outbox_events', 'outbox_events_operation_key_key', { unique: ['operation_key'] });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('outbox_events');
  pgm.dropTable('worker_jobs');
}
