// Single lock order for every advisory-lock transaction (Phase B, R4/H3/H4).
// Always acquire in this sequence, taking only the locks relevant to the
// operation: (1) host-admin global, (2) approver, (3) per-account session,
// (4) per-draft. Never acquire out of order.
export const LOCK_ORDER = ['host_admin_global', 'approver', 'session', 'draft'] as const;
export const HOST_ADMIN_LOCK_KEY = 904006n;
export const APPROVER_LOCK_KEY = 904004n;
export function sessionLockKey(accountId: string): string { return `session:${accountId}`; }
export function draftLockKey(draftId: string): string { return `draft:${draftId}`; }
export interface LockQueryable { query(text: string, params?: unknown[]): Promise<unknown>; }
export async function takeHostAdminLock(q: LockQueryable): Promise<void> { await q.query('SELECT pg_advisory_xact_lock($1)', [HOST_ADMIN_LOCK_KEY]); }
export async function takeApproverLock(q: LockQueryable): Promise<void> { await q.query('SELECT pg_advisory_xact_lock($1)', [APPROVER_LOCK_KEY]); }
export async function takeSessionLock(q: LockQueryable, accountId: string): Promise<void> { await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [sessionLockKey(accountId)]); }
export async function takeDraftLock(q: LockQueryable, draftId: string): Promise<void> { await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [draftLockKey(draftId)]); }
