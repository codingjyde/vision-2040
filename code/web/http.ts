import type { FastifyReply, FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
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
