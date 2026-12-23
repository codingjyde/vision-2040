// Error categories for Erwin server responses. Spec: specs/001-system-architecture.
export type ErrorCategory =
  | 'unauthenticated' | 'forbidden' | 'not_found' | 'validation' | 'conflict'
  | 'rate_limited' | 'provider_unavailable' | 'unavailable' | 'stale_revision' | 'internal';

const STATUS: Record<ErrorCategory, number> = {
  unauthenticated: 401, forbidden: 403, not_found: 404, validation: 422,
  conflict: 409, rate_limited: 429, provider_unavailable: 502,
  unavailable: 503, stale_revision: 409, internal: 500,
};

export class AppError extends Error {
  constructor(public readonly category: ErrorCategory, message: string, public readonly statusCode: number = STATUS[category]) {
    super(message); this.name = 'AppError';
  }
}
export const unauthenticated = (m = 'Authentication required') => new AppError('unauthenticated', m);
export const forbidden = (m = 'Not permitted') => new AppError('forbidden', m);
export const notFound = (m = 'Not found') => new AppError('not_found', m);
export const validationError = (m = 'Validation failed') => new AppError('validation', m);
// Phase 1: date/cursor validation returns 400, not the 422 validationError default.
// Category stays 'validation'; only the status differs, by design.
export const badRequest = (m = 'Bad request') => new AppError('validation', m, 400);
export const conflict = (m = 'Conflict') => new AppError('conflict', m);
export const unavailable = (m = 'Service unavailable') => new AppError('unavailable', m);
