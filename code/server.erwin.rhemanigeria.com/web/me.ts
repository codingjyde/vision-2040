import type { FastifyInstance, FastifyRequest } from 'fastify';
import { unauthenticated } from '../common/errors.js';
import { privateHeaders } from './http.js';
import type { IdentityStore } from '../repository-service/identity.js';
import type { ServerBinding } from '../repository-service/authorisation.js';

export interface MeDeps {
  identityStore: IdentityStore;
  requireAccount(req: FastifyRequest): Promise<{ id: string }>;
  loadBinding?: (accountId: string) => Promise<ServerBinding>;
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
        roles = []; workstreams = [];
      }
    }
    return reply.send({ id: account.id, email: account.googleEmail, displayName: null, roles, workstreams, active: true });
  });
}
