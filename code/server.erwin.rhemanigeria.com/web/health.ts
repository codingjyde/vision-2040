// Health endpoints (T012). /health/live never touches the database.
// /health/ready pings the database when configured, else 503 unavailable.
// Minimal disclosure: no versions, hosts, or error details.
import type { FastifyInstance } from 'fastify';
import { pingDatabase } from '../common/database.js';
import type pg from 'pg';
import { privateHeaders } from './http.js';

export function registerHealthRoutes(app: FastifyInstance, pool: pg.Pool | null): void {
  app.get('/health/live', async (req, reply) => { privateHeaders(req, reply); return { status: 'ok' }; });
  app.get('/health/ready', async (req, reply) => {
    privateHeaders(req, reply);
    if (await pingDatabase(pool)) return { status: 'ready' };
    return reply.code(503).send({ status: 'unavailable', category: 'unavailable' });
  });
}
