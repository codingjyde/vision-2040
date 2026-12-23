import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  // De-duplicate before adding the unique constraint. Keep the earliest
  // response per request_id (min created_at, tie-break min id); delete the
  // rest. This step is IRREVERSIBLE: down() only drops the constraint and
  // cannot restore deleted duplicate rows.
  pgm.sql(`DELETE FROM responses r USING (
    SELECT id FROM responses
    WHERE id NOT IN (SELECT DISTINCT ON (request_id) id FROM responses ORDER BY request_id, created_at ASC, id ASC)
  ) dup WHERE r.id = dup.id`);
  pgm.addConstraint('responses', 'responses_request_id_key', { unique: ['request_id'] });
}
export async function down(pgm: MigrationBuilder): Promise<void> {
  // Constraint removal only; the de-duplication above is irreversible.
  pgm.dropConstraint('responses', 'responses_request_id_key');
}
