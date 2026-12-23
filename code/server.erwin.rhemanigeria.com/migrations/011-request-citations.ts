// Migration 011: persist cited source documentIds on requests, derived
// server-side from the completed Response's citations. Client-supplied
// source lists are never stored; decision-draft provenance reads only
// this column (plus the completed response as fallback in getRequestById).
import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumn('requests', { citations: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") } });
}
export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropColumn('requests', ['citations']);
}
