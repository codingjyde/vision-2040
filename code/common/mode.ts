// MODE selects which logical modules run in this process (T002).
// Module boundaries (single Node monorepo, constitution Technology Constraints):
//   web/                - Fastify HTTP surface, auth routes, health
//   repository-service/ - identity, authorisation, provisioning, private Git read
//   retrieval/          - ingestion/indexing (chunk 2+)
//   agents/             - Mastra agents (chunk 2+)
//   worker/             - durable jobs, lease recovery, outbox relay
//   common/             - config, errors, database, audit, mode
import { validationError } from './errors.js';
export type Mode = 'all' | 'web' | 'worker';

export function parseMode(raw: string | undefined): Mode {
  const mode = raw ?? 'all';
  if (mode === 'all' || mode === 'web' || mode === 'worker') return mode;
  throw validationError(`Invalid MODE "${mode}". Expected all, web or worker.`);
}
export const shouldStartWeb = (m: Mode) => m === 'all' || m === 'web';
export const shouldStartWorker = (m: Mode) => m === 'all' || m === 'worker';
