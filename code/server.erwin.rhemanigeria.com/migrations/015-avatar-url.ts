// Migration 015: store the verified Google OIDC profile picture URL for header avatars.
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('ALTER TABLE accounts ADD COLUMN avatar_url text');
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('ALTER TABLE accounts DROP COLUMN IF EXISTS avatar_url');
}
