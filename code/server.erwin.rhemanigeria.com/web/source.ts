// T028: protected citation route. Missing and inaccessible sources are
// indistinguishable (same 404). Current approved source only, or an
// explicitly entitled historical record via the history resolver.
import type { FastifyInstance } from 'fastify';
import { notFound } from '../common/errors.js';
import { privateHeaders } from './http.js';
import type { ConversationDeps } from './conversations.js';

export function registerSourceRoutes(app: FastifyInstance, deps: ConversationDeps): void {
  app.get('/api/sources/:documentId', async (req, reply) => {
    privateHeaders(req, reply);
    const account = await deps.requireAccount(req);
    const { documentId } = req.params as { documentId: string };
    const q = req.query as Record<string, string>;
    const gen = await deps.getGeneration?.();
    const doc = gen?.documents.get(documentId);
    const allowed = async (d: { id: string; path: string; classification: string | null; workstream: string | null; version: string | null; status: string | null }) => {
      if (q.version && d.version !== q.version) return false;
      const binding = deps.loadBinding ? await deps.loadBinding(account.id) : null;
      if (!binding) return false;
      return deps.canRead(deps.policy, binding, d as never);
    };
    if (doc && await allowed(doc)) {
      return reply.send({ documentId: doc.id, title: doc.title, status: doc.status, version: doc.version, path: doc.path, locator: q.locator ?? null });
    }
    const historical = deps.resolveHistorical?.(documentId);
    if (historical && await allowed(historical)) {
      return reply.send({ documentId: historical.id, title: historical.title, status: historical.status, version: historical.version, path: historical.path, locator: q.locator ?? null, historical: true });
    }
    throw notFound('Source not available'); // indistinguishable for missing/inaccessible
  });
}
