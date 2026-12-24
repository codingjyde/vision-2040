import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  // De-duplicate before adding the unique constraint. Keep, per request_id,
  // the response referenced by a completed operation (operations.response_id)
  // when one exists, otherwise the earliest (min created_at, tie-break min
  // id); delete the rest. Then sync requests.citations to the kept response's
  // citation documentIds. This step is IRREVERSIBLE: down() only drops the
  // constraint and cannot restore deleted duplicate rows.
  pgm.sql(`WITH ranked AS (
    SELECT r.id, r.request_id, r.created_at,
           ROW_NUMBER() OVER (PARTITION BY r.request_id ORDER BY
             CASE WHEN EXISTS (SELECT 1 FROM operations o WHERE o.response_id = r.id AND o.status = 'completed') THEN 0 ELSE 1 END,
             r.created_at ASC, r.id ASC) AS rn
    FROM responses r
  ) DELETE FROM responses WHERE id IN (SELECT id FROM ranked WHERE rn > 1)`);
  pgm.sql(`UPDATE requests q SET citations = (
    SELECT COALESCE((
      SELECT jsonb_agg(DISTINCT to_jsonb(v)) FROM (
        SELECT CASE WHEN jsonb_typeof(elem) = 'object' THEN elem ->> 'documentId'
                    ELSE trim(both '"' FROM elem::text) END AS v
        FROM jsonb_array_elements(r.citations) AS elem
      ) s WHERE v IS NOT NULL AND v <> ''
    ), '[]'::jsonb)
    FROM responses r WHERE r.request_id = q.id
  ) WHERE EXISTS (SELECT 1 FROM responses r WHERE r.request_id = q.id)`);
  pgm.addConstraint('responses', 'responses_request_id_key', { unique: ['request_id'] });
}
export async function down(pgm: MigrationBuilder): Promise<void> {
  // Constraint removal only; the de-duplication above is irreversible.
  pgm.dropConstraint('responses', 'responses_request_id_key');
}
