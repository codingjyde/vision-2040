// Migration 004 (T020): index generations, documents, chunks. pgvector
// extension + vector(1024) for the nvidia/nv-embedqa-e5-v5 profile.
import type { MigrationBuilder } from 'node-pg-migrate';
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('CREATE EXTENSION IF NOT EXISTS vector');
  pgm.createTable('index_generations', {
    id: { type: 'text', primaryKey: true },
    head: { type: 'text', notNull: true },
    head_sequence: { type: 'bigint', notNull: true },
    profile_id: { type: 'text', notNull: true },
    verified: { type: 'boolean', notNull: true, default: false },
    activated_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createTable('indexed_documents', {
    generation_id: { type: 'text', notNull: true, references: 'index_generations', onDelete: 'CASCADE' },
    document_id: { type: 'text', notNull: true },
    path: { type: 'text', notNull: true },
    blob: { type: 'text', notNull: true },
    commit: { type: 'text', notNull: true },
    version: { type: 'text' }, status: { type: 'text' },
    classification: { type: 'text' }, workstream: { type: 'text' },
    retrieval: { type: 'text', notNull: true }, kind: { type: 'text', notNull: true },
    state: { type: 'text', notNull: true, default: 'ok' },
  });
  pgm.addConstraint('indexed_documents', 'indexed_documents_pk', { primaryKey: ['generation_id', 'document_id'] });
  pgm.createTable('chunks', {
    generation_id: { type: 'text', notNull: true, references: 'index_generations', onDelete: 'CASCADE' },
    chunk_id: { type: 'text', notNull: true },
    document_id: { type: 'text', notNull: true },
    ordinal: { type: 'integer', notNull: true },
    locator: { type: 'text', notNull: true },
    lexical_text: { type: 'text', notNull: true }, // derived search values only; no durable prose beyond the search token text
    embedding: { type: 'vector(1024)' },
    profile_id: { type: 'text', notNull: true },
    availability: { type: 'text', notNull: true, default: 'ok' },
  });
  pgm.addConstraint('chunks', 'chunks_pk', { primaryKey: ['generation_id', 'chunk_id'] });
}
export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('chunks'); pgm.dropTable('indexed_documents'); pgm.dropTable('index_generations');
}
