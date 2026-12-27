// Migration 017: opt-in controlled internet access (web_search, fetch_url).
// Seeds the web_search feature flag (default false), records per-request
// opt-in on requests, and stores external web citations separately from
// repository citations on responses.
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(
    "INSERT INTO feature_flags (key, enabled, description) VALUES ('web_search', false, 'Enable opt-in controlled internet access (web_search and fetch_url tools).') ON CONFLICT (key) DO NOTHING",
  );
  pgm.addColumn('requests', {
    web_search: { type: 'boolean', notNull: true, default: false },
  });
  pgm.addColumn('responses', {
    web_sources: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropColumn('responses', 'web_sources');
  pgm.dropColumn('requests', 'web_search');
  pgm.sql("DELETE FROM feature_flags WHERE key = 'web_search'");
}
