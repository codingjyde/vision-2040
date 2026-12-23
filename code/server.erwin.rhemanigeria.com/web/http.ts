import type { FastifyReply, FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { AppError, forbidden } from '../common/errors.js';
// Shared headers for private/auth responses: never cache, correlate by id.
export function privateHeaders(req: FastifyRequest, reply: FastifyReply): void {
  reply.header('Cache-Control', 'no-store');
  reply.header('X-Correlation-Id', req.id);
}
function appendSetCookie(reply: FastifyReply, value: string): void {
  const existing = reply.getHeader('set-cookie');
  const list = existing === undefined ? [] : Array.isArray(existing) ? [...existing] : [existing as string];
  list.push(value);
  reply.header('Set-Cookie', list);
}
export function setCookie(reply: FastifyReply, name: string, value: string, maxAge: number, secure: boolean, httpOnly = true): void {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  parts.push(`Max-Age=${maxAge}`);
  appendSetCookie(reply, parts.join('; '));
}
export function clearCookie(reply: FastifyReply, name: string, secure: boolean, httpOnly = true): void {
  const parts = [`${name}=`, 'Path=/', 'SameSite=Lax'];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  parts.push('Max-Age=0');
  appendSetCookie(reply, parts.join('; '));
}
export function readCookies(req: FastifyRequest): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}
export function safeEqual(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const ab = Buffer.from(a); const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function parseFormBody(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const k = decodeURIComponent((eq >= 0 ? pair.slice(0, eq) : pair).replace(/\+/g, ' '));
    const v = decodeURIComponent((eq >= 0 ? pair.slice(eq + 1) : '').replace(/\+/g, ' '));
    out[k] = v;
  }
  return out;
}
export function registerFormParser(app: { addContentTypeParser: (ct: string, opts: unknown, handler: (req: unknown, body: string, done: (e: Error | null, v?: unknown) => void) => void) => void }): void {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => { try { done(null, parseFormBody(body as string)); } catch (e) { done(e as Error); } });
}
export function errorEnvelope(err: unknown, req: FastifyRequest): { statusCode: number; body: { error: { category: string; message: string; correlationId: string } } } {
  if (err instanceof AppError) return { statusCode: err.statusCode, body: { error: { category: err.category, message: err.message, correlationId: req.id } } };
  if (err != null && typeof err === 'object') {
    const e = err as { code?: string; statusCode?: number; validation?: unknown };
    if (e.code === 'FST_ERR_VALIDATION' || e.statusCode === 400 || 'validation' in e) return { statusCode: 400, body: { error: { category: 'validation', message: 'Validation failed', correlationId: req.id } } };
  }
  return { statusCode: 500, body: { error: { category: 'internal', message: 'Internal error', correlationId: req.id } } };
}
export function sendError(err: unknown, req: FastifyRequest, reply: FastifyReply): FastifyReply {
  const e = errorEnvelope(err, req); return reply.code(e.statusCode).send(e.body);
}
export function notFoundEnvelope(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.code(404).send({ error: { category: 'not_found', message: 'Not found', correlationId: req.id } });
}
export function requireCsrf(req: FastifyRequest, account: { session?: { csrfToken: string } }): void {
  if (!account.session) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const header = req.headers['x-csrf-token'];
  const field = typeof body['erwin-csrf'] === 'string' ? body['erwin-csrf'] : (typeof body['csrfToken'] === 'string' ? body['csrfToken'] : undefined);
  const cookie = readCookies(req)['erwin-csrf'];
  const token = typeof header === 'string' ? header : field;
  if (typeof token !== 'string' || !cookie || !safeEqual(token, account.session.csrfToken) || !safeEqual(cookie, account.session.csrfToken)) throw forbidden('Anti-forgery check failed');
}
