// T024: pinned first embedding profile (retrieval-design.md).
export const EMBEDDING_PROFILE = {
  id: 'nv-embedqa-e5-v5-1024',
  provider: 'nvidia',
  model: 'nvidia/nv-embedqa-e5-v5',
  tokenizer: 'nvidia/nv-embedqa-e5-v5 (pinned model tokenizer)',
  dimensions: 1024,
  distance: 'cosine',
  inputTypes: ['passage', 'query'] as const,
  outputType: 'float',
  truncation: 'NONE',
  maxInputTokens: 480,
  chunkerRevision: 'chunker-1.0.0',
  extractorRevision: 'extractor-1.0.0',
} as const;
export type EmbeddingProfile = typeof EMBEDDING_PROFILE;
