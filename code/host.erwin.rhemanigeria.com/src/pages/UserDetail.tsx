import { useEffect, useState } from 'react';
import { ApiError, deriveUserStatus, formatDateTime, type ApiClient, type HostUserDetail } from '../api/client';
import { navigate } from '../router';

// Chunk 1 stub: shows getUser data only. Chunk 2 expands this into the
// full detail view (permissions history, preview, role management).
export function UserDetailPage({ api, id }: { api: ApiClient; id: string }) {
  const [user, setUser] = useState<HostUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.getUser(id).then(
      (u) => { if (!cancelled) setUser(u); },
      (e: unknown) => { if (!cancelled) setError(e instanceof ApiError ? e.message : 'Could not load user detail.'); },
    );
    return () => { cancelled = true; };
  }, [api, id]);

  if (error) return <section className="panel"><h1>User detail</h1><p role="alert">{error}</p><button className="button secondary" type="button" onClick={() => navigate('/users')}>Back to users</button></section>;
  if (!user) return <section className="panel"><p role="status">Loading user detail…</p></section>;
  return (
    <section className="panel">
      <h1>{user.googleEmail}</h1>
      <p><span className={`status ${deriveUserStatus(user) === 'Active' ? 'approved' : deriveUserStatus(user) === 'Suspended' ? 'blocked' : 'proposed'}`}>{deriveUserStatus(user)}</span></p>
      <dl className="record">
        <dt>Sign-up date</dt><dd>{formatDateTime(user.createdAt)}</dd>
        <dt>Last login</dt><dd>{formatDateTime(user.lastLoginAt)}</dd>
        <dt>Last active</dt><dd>{formatDateTime(user.lastActiveAt)}</dd>
        <dt>Active sessions</dt><dd>{user.sessionCount}</dd>
        <dt>Suspended at</dt><dd>{formatDateTime(user.suspendedAt)}</dd>
        <dt>Suspension reason</dt><dd>{user.suspensionReason ?? '—'}</dd>
      </dl>
      <h2>Document read grants</h2>
      {user.documentReadGrants.length
        ? <ul>{user.documentReadGrants.map((g) => <li key={g.id}>{g.documentPath}{g.active ? '' : ' (inactive)'}</li>)}</ul>
        : <p className="note">No document read grants.</p>}
      <h2>Active roles</h2>
      {user.roles.filter((r) => r.active).length
        ? <ul>{user.roles.filter((r) => r.active).map((r) => <li key={r.id}>{r.role}</li>)}</ul>
        : <p className="note">No active roles.</p>}
      <h2>Memberships</h2>
      {user.memberships.length
        ? <ul>{user.memberships.map((m) => <li key={m.workstream}>{m.workstream}</li>)}</ul>
        : <p className="note">No memberships.</p>}
      <p className="note">Full user detail arrives in the next phase.</p>
      <button className="button secondary" type="button" onClick={() => navigate('/users')}>Back to users</button>
    </section>
  );
}
