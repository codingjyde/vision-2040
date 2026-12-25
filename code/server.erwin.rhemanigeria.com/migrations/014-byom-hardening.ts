// Migration 014: BYOM pilot hardening.
// - Explicit per-destination content classes + revision on byom_model_whitelist.
// - Key versioning + composite (id, account_id) unique constraint on byom_user_keys.
// - Same-owner composite FK on byom_user_preferences(active_key_id, account_id).
// - Response provenance columns (serving_tier, whitelist_revision) to enforce
//   unverified-tier drafting restrictions (FR-028).
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`ALTER TABLE byom_model_whitelist
    ADD COLUMN approved_content_classes text[] NOT NULL DEFAULT ARRAY[]::text[],
    ADD COLUMN revision integer NOT NULL DEFAULT 1`);

  pgm.sql(`ALTER TABLE byom_user_keys
    ADD COLUMN key_version integer NOT NULL DEFAULT 1`);

  pgm.sql(`ALTER TABLE byom_user_keys
    ADD CONSTRAINT byom_user_keys_id_account_key UNIQUE (id, account_id)`);

  pgm.sql(`ALTER TABLE byom_user_preferences
    DROP CONSTRAINT IF EXISTS byom_user_preferences_active_key_id_fkey`);

  pgm.sql(`ALTER TABLE byom_user_preferences
    ADD CONSTRAINT byom_user_preferences_owner_key_fkey
    FOREIGN KEY (active_key_id, account_id)
    REFERENCES byom_user_keys (id, account_id)
    ON DELETE NO ACTION`);

  pgm.sql(`ALTER TABLE responses
    ADD COLUMN serving_tier text CHECK (serving_tier IS NULL OR serving_tier IN ('default', 'trusted', 'unverified', 'none')),
    ADD COLUMN whitelist_revision text`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`ALTER TABLE responses
    DROP COLUMN IF EXISTS whitelist_revision,
    DROP COLUMN IF EXISTS serving_tier`);

  pgm.sql(`ALTER TABLE byom_user_preferences
    DROP CONSTRAINT IF EXISTS byom_user_preferences_owner_key_fkey`);

  pgm.sql(`ALTER TABLE byom_user_preferences
    ADD CONSTRAINT byom_user_preferences_active_key_id_fkey
    FOREIGN KEY (active_key_id)
    REFERENCES byom_user_keys (id)
    ON DELETE SET NULL`);

  pgm.sql(`ALTER TABLE byom_user_keys
    DROP CONSTRAINT IF EXISTS byom_user_keys_id_account_key,
    DROP COLUMN IF EXISTS key_version`);

  pgm.sql(`ALTER TABLE byom_model_whitelist
    DROP COLUMN IF EXISTS revision,
    DROP COLUMN IF EXISTS approved_content_classes`);
}
