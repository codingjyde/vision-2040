import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('conversation_compactions', {
    id: { type: 'text', primaryKey: true },
    conversation_id: {
      type: 'text',
      notNull: true,
      references: 'conversations(id)',
      onDelete: 'CASCADE',
    },
    owner_id: {
      type: 'text',
      notNull: true,
      references: 'accounts(id)',
      onDelete: 'CASCADE',
    },
    through_request_id: { type: 'text', notNull: true },
    summary_text: { type: 'text', notNull: true },
    serving_model: { type: 'text', notNull: true },
    source_document_ids: {
      type: 'jsonb',
      notNull: true,
      default: pgm.func("'[]'::jsonb"),
    },
    content_classes: {
      type: 'jsonb',
      notNull: true,
      default: pgm.func("'[]'::jsonb"),
    },
    created_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('now()'),
    },
  });

  pgm.createIndex('conversation_compactions', ['conversation_id', 'created_at']);

  pgm.createTable('conversation_attachments', {
    id: { type: 'text', primaryKey: true },
    conversation_id: {
      type: 'text',
      notNull: true,
      references: 'conversations(id)',
      onDelete: 'CASCADE',
    },
    owner_id: {
      type: 'text',
      notNull: true,
      references: 'accounts(id)',
      onDelete: 'CASCADE',
    },
    filename: { type: 'text', notNull: true },
    mime_type: { type: 'text', notNull: true },
    byte_size: { type: 'integer', notNull: true },
    classification: {
      type: 'text',
      notNull: true,
      check: `classification IN ('team', 'workstream')`,
    },
    text_content: { type: 'text', notNull: true },
    created_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('now()'),
    },
  });

  pgm.createIndex('conversation_attachments', ['conversation_id', 'created_at']);

  pgm.addColumn('responses', {
    content_classes: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropColumn('responses', 'content_classes');
  pgm.dropTable('conversation_attachments');
  pgm.dropTable('conversation_compactions');
}
