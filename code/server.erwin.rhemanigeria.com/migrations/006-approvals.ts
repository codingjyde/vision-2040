import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('decision_drafts', {
    id: { type: 'text', primaryKey: true }, requester_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    editor_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    conversation_id: { type: 'text', notNull: true, references: 'conversations', onDelete: 'CASCADE' },
    request_id: { type: 'text', notNull: true, references: 'requests', onDelete: 'CASCADE' },
    workstream: { type: 'text', notNull: true }, classification: { type: 'text', notNull: true },
    document_type: { type: 'text', notNull: true }, target_path: { type: 'text', notNull: true },
    branch: { type: 'text', notNull: true }, revision: { type: 'integer', notNull: true, default: 1 },
    revision_hash: { type: 'text', notNull: true }, policy_version: { type: 'text', notNull: true },
    chain: { type: 'text', notNull: true }, state: { type: 'text', notNull: true, default: 'pending_review' },
    source_classes: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
    mixed_source_flag: { type: 'boolean', notNull: true, default: false },
    idempotency_key: { type: 'text', notNull: true }, pr_number: { type: 'integer' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('decision_drafts', 'decision_drafts_idem', { unique: ['conversation_id', 'idempotency_key'] });
  pgm.createTable('approvals', {
    id: { type: 'text', primaryKey: true }, draft_id: { type: 'text', notNull: true, references: 'decision_drafts', onDelete: 'CASCADE' },
    draft_revision: { type: 'integer', notNull: true }, revision_hash: { type: 'text', notNull: true }, step: { type: 'text', notNull: true },
    actor_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' }, decision: { type: 'text', notNull: true },
    authority_record: { type: 'text' }, policy_version: { type: 'text', notNull: true }, comment: { type: 'text', notNull: true, default: '' },
    idempotency_key: { type: 'text', notNull: true }, created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  // One decision per (draft, revision, step) regardless of actor. Task uniqueness:
  // one row per (draft, revision, step) ever: completed tasks block a new task
  // for the same step+revision (revision bump creates a new key). In-memory
  // In-memory store matches: blocks any existing task for the same key.
  pgm.addConstraint('approvals', 'approvals_one_per_step_revision', { unique: ['draft_id', 'draft_revision', 'step'] });
  pgm.createTable('tasks', {
    id: { type: 'text', primaryKey: true }, kind: { type: 'text', notNull: true },
    assignee_id: { type: 'text', references: 'accounts', onDelete: 'CASCADE' },
    draft_id: { type: 'text', references: 'decision_drafts', onDelete: 'CASCADE' }, draft_revision: { type: 'integer' },
    step: { type: 'text', notNull: true }, status: { type: 'text', notNull: true, default: 'open' },
    due_at: { type: 'timestamptz' }, escalated: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('tasks', 'tasks_one_current_step_revision', { unique: ['draft_id', 'draft_revision', 'step'] });
  pgm.createTable('task_comments', {
    id: { type: 'text', primaryKey: true }, task_id: { type: 'text', notNull: true, references: 'tasks', onDelete: 'CASCADE' },
    author_id: { type: 'text', notNull: true, references: 'accounts', onDelete: 'CASCADE' }, body: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
}
export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('task_comments'); pgm.dropTable('tasks'); pgm.dropTable('approvals'); pgm.dropTable('decision_drafts');
}
