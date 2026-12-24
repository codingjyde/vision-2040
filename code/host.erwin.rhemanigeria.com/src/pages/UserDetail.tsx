import { useCallback, useEffect, useState } from 'react';
import { ApiError, deriveUserStatus, formatDateTime, type ApiClient, type HostRoleGrant, type HostUserDetail, type Reconstruction, type RoleGrantHistoryEntry } from '../api/client';
import { navigate } from '../router';
import { PageHead, Panel, StatStrip, StatusBadge } from '../components/ui';

const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function UserDetailPage({ api, id }: { api: ApiClient; id: string }) {
  const [user, setUser] = useState<HostUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RoleGrantHistoryEntry[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | undefined>();
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState('50');
  const [revokeTarget, setRevokeTarget] = useState<HostRoleGrant | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [timestamp, setTimestamp] = useState('');
  const [reconstruction, setReconstruction] = useState<Reconstruction | null>(null);
  const [reconstructionError, setReconstructionError] = useState<string | null>(null);

  const loadUser = useCallback(async () => {
    try { setUser(await api.getUser(id)); } catch (e) { setError(msg(e, 'Could not load user detail.')); }
  }, [api, id]);

  // Fetch history only on explicit actions (initial load, Search, Next).
  // Filter state is read at action time; changing a filter resets the cursor.
  const loadHistory = useCallback(async (filters: { from?: string; to?: string; limit?: number }, cur?: string) => {
    setHistoryError(null);
    try {
      const res = await api.getRoleHistory(id, { ...filters, cursor: cur });
      setHistory(res.items); setHistoryCursor(res.nextCursor);
    } catch (e) { setHistoryError(msg(e, 'Could not load permission history.')); }
  }, [api, id]);

  const currentHistoryFilters = useCallback(() => ({
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(to).toISOString() : undefined, limit: Number(limit),
  }), [from, to, limit]);

  useEffect(() => { void loadUser(); }, [loadUser]);
  useEffect(() => { void loadHistory({ limit: 50 }); }, [loadHistory]);

  async function doRevoke() {
    if (!revokeTarget || !revokeReason.trim()) return;
    setRevokeBusy(true); setActionError(null);
    try {
      await api.revokeRole(id, revokeTarget.id, revokeReason.trim());
      setRevokeTarget(null); setRevokeReason('');
      await loadUser(); await loadHistory(currentHistoryFilters());
    } catch (e) { setActionError(msg(e, 'The role could not be revoked.')); } finally { setRevokeBusy(false); }
  }

  async function doPointInTime(e: React.FormEvent) {
    e.preventDefault();
    setReconstructionError(null); setReconstruction(null);
    if (!timestamp) { setReconstructionError('Enter a date and time.'); return; }
    const parsed = new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) { setReconstructionError('Enter a valid date and time.'); return; }
    try { setReconstruction(await api.getPermissionsAt(id, parsed.toISOString())); }
    catch (err) { setReconstructionError(msg(err, 'Point-in-time lookup failed.')); }
  }

  if (error) return <section className="panel"><h1>User detail</h1><p role="alert">{error}</p><button className="button secondary" type="button" onClick={() => navigate('/users')}>Back to users</button></section>;
  if (!user) return <section className="panel"><p role="status">Loading user detail…</p></section>;

  const activeRoles = user.roles.filter((r) => r.active);
  const status = deriveUserStatus(user);
  return (
    <div className="stack">
      <PageHead title={user.googleEmail} note={<StatusBadge status={status} />}>
        <button className="button secondary" type="button" onClick={() => navigate(`/users/${encodeURIComponent(id)}/preview`)}>Read-only preview</button>
        <button className="button secondary" type="button" onClick={() => navigate('/users')}>Back to users</button>
      </PageHead>

      <StatStrip items={[
        { label: 'Active sessions', value: user.sessionCount },
        { label: 'Active roles', value: activeRoles.length },
        { label: 'Memberships', value: user.memberships.length },
        { label: 'Document read grants', value: user.documentReadGrants.length },
      ]} />

      <Panel id="account-heading" title="Account">
        <dl className="record">
          <dt>Account ID</dt><dd className="mono">{user.id}</dd>
          <dt>Sign-up date</dt><dd>{formatDateTime(user.createdAt)}</dd>
          <dt>Last login</dt><dd>{formatDateTime(user.lastLoginAt)}</dd>
          <dt>Last active</dt><dd>{formatDateTime(user.lastActiveAt)}</dd>
          <dt>Suspended at</dt><dd>{formatDateTime(user.suspendedAt)}</dd>
          <dt>Suspension reason</dt><dd>{user.suspensionReason ?? '—'}</dd>
        </dl>
      </Panel>

      <section className="panel" aria-labelledby="active-roles-heading">
        <h2 id="active-roles-heading">Active role grants</h2>
        {actionError ? <p role="alert" className="note">{actionError}</p> : null}
        {activeRoles.length ? (
          <div className="table-scroll"><table className="users-table">
            <thead><tr><th scope="col">Role</th><th scope="col">Workstream</th><th scope="col">Document type</th><th scope="col">Grant ID</th><th scope="col">Actions</th></tr></thead>
            <tbody>{activeRoles.map((r) => (
              <tr key={r.id}><td>{r.role}</td><td>{r.workstream ?? '—'}</td><td>{r.documentType ?? '—'}</td><td>{r.id}</td>
                <td><button className="button secondary" type="button" onClick={() => { setActionError(null); setRevokeReason(''); setRevokeTarget(r); }}>Revoke</button></td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="note">No active role grants.</p>}
        {revokeTarget ? (
          <form onSubmit={(e) => { e.preventDefault(); void doRevoke(); }} className="stack" aria-labelledby="revoke-heading">
            <h3 id="revoke-heading">Revoke {revokeTarget.role}?</h3>
            <p className="note">This records a revocation in the permission history. It cannot be undone from this page.</p>
            <div><label htmlFor="revoke-reason">Reason (required)</label>
              <textarea id="revoke-reason" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} required /></div>
            <div className="controls">
              <button className="button" type="submit" disabled={revokeBusy || !revokeReason.trim()}>Revoke role</button>
              <button className="button secondary" type="button" disabled={revokeBusy} onClick={() => setRevokeTarget(null)}>Cancel</button>
            </div>
          </form>
        ) : null}
      </section>

      <GrantRoleForm api={api} id={id} onGranted={() => { void loadUser(); void loadHistory(currentHistoryFilters()); }} />

      <section className="panel" aria-labelledby="history-heading">
        <h2 id="history-heading">Permission history</h2>
        <form className="controls" onSubmit={(e) => { e.preventDefault(); void loadHistory(currentHistoryFilters()); }}>
          <div><label htmlFor="history-from">From</label><input id="history-from" type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); setHistoryCursor(undefined); }} /></div>
          <div><label htmlFor="history-to">To</label><input id="history-to" type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); setHistoryCursor(undefined); }} /></div>
          <div><label htmlFor="history-limit">Limit</label><select id="history-limit" value={limit} onChange={(e) => { setLimit(e.target.value); setHistoryCursor(undefined); }}>
            <option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option></select></div>
          <button className="button" type="submit">Load history</button>
        </form>
        {historyError ? <p role="alert">{historyError}</p> : null}
        {history.length ? (
          <>
            <div className="table-scroll"><table className="users-table">
              <thead><tr><th scope="col">Effective at</th><th scope="col">Action</th><th scope="col">Role</th><th scope="col">Workstream</th><th scope="col">Document type</th><th scope="col">Actor</th><th scope="col">Reason</th></tr></thead>
              <tbody>{[...history].sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt)).map((entry) => (
                <tr key={entry.id}><td>{formatDateTime(entry.effectiveAt)}</td><td>{entry.action}</td><td>{entry.role}</td>
                  <td>{entry.workstream ?? '—'}</td><td>{entry.documentType ?? '—'}</td><td>{entry.changedByAccountId ?? '—'}</td><td>{entry.reason ?? '—'}</td></tr>
              ))}</tbody>
            </table></div>
            {historyCursor ? <button className="button" type="button" onClick={() => void loadHistory(currentHistoryFilters(), historyCursor)}>Next</button> : null}
          </>
        ) : !historyError ? <p className="note">No permission history entries.</p> : null}
      </section>

      <section className="panel" aria-labelledby="pit-heading">
        <h2 id="pit-heading">Point-in-time lookup</h2>
        <form className="controls" onSubmit={(e) => void doPointInTime(e)}>
          <div><label htmlFor="pit-timestamp">Timestamp</label><input id="pit-timestamp" type="datetime-local" value={timestamp} onChange={(e) => setTimestamp(e.target.value)} /></div>
          <button className="button" type="submit">Look up</button>
        </form>
        {reconstructionError ? <p role="alert">{reconstructionError}</p> : null}
        {reconstruction ? (
          <div aria-live="polite">
            <h3>Reconstruction</h3>
            <h4>Roles</h4>
            {reconstruction.roles.length ? <ul>{reconstruction.roles.map((r, i) => <li key={r.id ?? i}>{r.role}{r.workstream ? ` (${r.workstream})` : ''}{r.documentType ? ` — ${r.documentType}` : ''} — {r.active ? 'active' : 'inactive'}</li>)}</ul> : <p className="note">No roles.</p>}
            <h4>Workstream grants</h4>
            {reconstruction.workstreamGrants.length ? <ul>{reconstruction.workstreamGrants.map((w) => <li key={w}>{w}</li>)}</ul> : <p className="note">No workstream grants.</p>}
            <h4>Document read grants</h4>
            {reconstruction.documentReadGrants.length ? <ul>{reconstruction.documentReadGrants.map((d) => <li key={d}>{d}</li>)}</ul> : <p className="note">No document read grants.</p>}
          </div>
        ) : null}
      </section>

      <section className="panel">
        <h2>Memberships</h2>
        {user.memberships.length ? <ul>{user.memberships.map((m) => <li key={m.workstream}>{m.workstream}{m.active ? '' : ' (inactive)'}</li>)}</ul> : <p className="note">No memberships.</p>}
        <h2>Document read grants</h2>
        {user.documentReadGrants.length ? <ul>{user.documentReadGrants.map((g) => <li key={g.id}>{g.documentPath}{g.active ? '' : ' (inactive)'}</li>)}</ul> : <p className="note">No document read grants.</p>}
      </section>
    </div>
  );
}

export function GrantRoleForm({ api, id, onGranted }: { api: ApiClient; id: string; onGranted: () => void }) {
  const [role, setRole] = useState('');
  const [workstream, setWorkstream] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ role: string; workstream: string | null; documentType: string | null; reason: string } | null>(null);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!role.trim() || !reason.trim()) { setError('Role and a reason are required.'); return; }
    setError(null);
    setPending({ role: role.trim(), workstream: workstream.trim() || null, documentType: documentType.trim() || null, reason: reason.trim() });
  }
  async function doGrant() {
    if (!pending) return;
    setBusy(true); setError(null);
    try {
      await api.grantRole(id, pending);
      setRole(''); setWorkstream(''); setDocumentType(''); setReason(''); setPending(null);
      onGranted();
    } catch (err) { setError(msg(err, 'The role could not be granted.')); } finally { setBusy(false); }
  }
  return (
    <section className="panel" aria-labelledby="grant-heading">
      <h2 id="grant-heading">Grant role</h2>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className="stack">
          <div><label htmlFor="grant-role">Role</label><input id="grant-role" value={role} onChange={(e) => setRole(e.target.value)} required /></div>
          <div><label htmlFor="grant-workstream">Workstream (optional)</label><input id="grant-workstream" value={workstream} onChange={(e) => setWorkstream(e.target.value)} /></div>
          <div><label htmlFor="grant-document-type">Document type (optional)</label><input id="grant-document-type" value={documentType} onChange={(e) => setDocumentType(e.target.value)} /></div>
          <div><label htmlFor="grant-reason">Reason (required)</label><textarea id="grant-reason" value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
          {error ? <p role="alert">{error}</p> : null}
          <button className="button" type="submit" disabled={busy}>Grant role</button>
        </div>
      </form>
      {pending ? (
        <section aria-labelledby="grant-confirm-heading">
          <h3 id="grant-confirm-heading">Confirm grant</h3>
          <dl className="record">
            <dt>Role</dt><dd>{pending.role}</dd>
            <dt>Workstream</dt><dd>{pending.workstream ?? '—'}</dd>
            <dt>Document type</dt><dd>{pending.documentType ?? '—'}</dd>
            <dt>Reason</dt><dd>{pending.reason}</dd>
          </dl>
          <div className="controls">
            <button className="button" type="button" disabled={busy} onClick={() => void doGrant()}>Confirm grant</button>
            <button className="button secondary" type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </section>
      ) : null}
    </section>
  );
}
