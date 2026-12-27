import type { FastifyInstance, FastifyRequest } from 'fastify';
import { unauthenticated, unavailable } from '../common/errors.js';
import { privateHeaders } from './http.js';
import type { IdentityStore } from '../repository-service/identity.js';
import type { ServerBinding } from '../repository-service/authorisation.js';

export interface MeDeps {
  identityStore: IdentityStore;
  requireAccount(req: FastifyRequest): Promise<{ id: string }>;
  loadBinding?: (accountId: string) => Promise<ServerBinding>;
  chatModel?: string | undefined;
}

export function registerMeRoutes(app: FastifyInstance, deps: MeDeps): void {
  app.get('/api/me', async (req, reply) => {
    privateHeaders(req, reply);
    const accountRef = await deps.requireAccount(req);
    const account = deps.identityStore.findAccountById
      ? await deps.identityStore.findAccountById(accountRef.id)
      : null;
    if (!account || !account.active) throw unauthenticated('Authentication required');
    let roles: string[] = [];
    let workstreams: string[] = [];
    if (deps.loadBinding) {
      try {
        const binding = await deps.loadBinding(account.id);
        roles = [...new Set(binding.roles.map((g) => g.role))];
        workstreams = [...new Set([...binding.workstreams, ...binding.roles.map((g) => g.workstream).filter((w): w is string => !!w)])];
      } catch {
        // Binding-lookup failure is not an empty binding: fail loudly with 503.
        throw unavailable('Binding lookup unavailable');
      }
    }
    return reply.send({ id: account.id, email: account.googleEmail, displayName: account.displayName ?? null, avatarUrl: account.avatarUrl ?? null, roles, workstreams, active: true, chatModel: deps.chatModel ?? null });
  });
}
