// Migration 013: Bring-Your-Own-Model (BYOM) whitelist, approval tasks,
// vaulted user API keys (AES-256-GCM ciphertext only; never plaintext), and
// per-user active model selection (ARCH-016 / FR-028 / FR-044).
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('byom_model_whitelist', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    provider: { type: 'text', notNull: true },
    model: { type: 'text', notNull: true },
    endpoint: { type: 'text', notNull: true },
    tier: { type: 'text', notNull: true, check: "tier IN ('trusted', 'unverified', 'blocked')" },
    approved_by_account_id: { type: 'text', references: 'accounts(id)' },
    approved_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    reason: { type: 'text', notNull: true },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.sql('CREATE UNIQUE INDEX byom_whitelist_unique ON byom_model_whitelist (lower(provider), model, endpoint)');

  pgm.createTable('byom_approval_tasks', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    requested_by_account_id: { type: 'text', notNull: true, references: 'accounts(id)' },
    provider: { type: 'text', notNull: true },
    model: { type: 'text', notNull: true },
    endpoint: { type: 'text', notNull: true },
    reason: { type: 'text' },
    status: { type: 'text', notNull: true, default: 'pending', check: "status IN ('pending', 'approved', 'rejected')" },
    decided_by_account_id: { type: 'text', references: 'accounts(id)' },
    decision_tier: { type: 'text', check: "decision_tier IS NULL OR decision_tier IN ('trusted', 'unverified', 'blocked')" },
    decision_reason: { type: 'text' },
    decided_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.sql("CREATE UNIQUE INDEX byom_approval_pending_unique ON byom_approval_tasks (lower(provider), model, endpoint) WHERE status = 'pending'");

  pgm.createTable('byom_user_keys', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    account_id: { type: 'text', notNull: true, references: 'accounts(id)' },
    provider: { type: 'text', notNull: true },
    model: { type: 'text', notNull: true },
    endpoint: { type: 'text', notNull: true },
    label: { type: 'text' },
    encrypted_key: { type: 'text', notNull: true },
    key_iv: { type: 'text', notNull: true },
    key_tag: { type: 'text', notNull: true },
    key_fingerprint: { type: 'text', notNull: true },
    active: { type: 'boolean', notNull: true, default: true },
    revoked_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('byom_user_keys', ['account_id'], { where: 'active = true' });

  pgm.createTable('byom_user_preferences', {
    account_id: { type: 'text', primaryKey: true, references: 'accounts(id)' },
    active_key_id: { type: 'uuid', references: 'byom_user_keys(id)', onDelete: 'SET NULL' },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('byom_user_preferences');
  pgm.dropTable('byom_user_keys');
  pgm.dropTable('byom_approval_tasks');
  pgm.dropTable('byom_model_whitelist');
}
