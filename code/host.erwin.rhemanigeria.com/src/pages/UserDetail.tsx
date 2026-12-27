import { useCallback, useEffect, useState } from 'react';
import { ApiError, deriveUserStatus, formatDateTime, formatRoleLabel, type ApiClient, type HostRoleGrant, type HostUserDetail, type Reconstruction, type RoleGrantHistoryEntry } from '../api/client';
import { navigate, redirectToLogin } from '../router';
import { Dialog, StatusBadge } from '../components/ui';

const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

function initialsOf(label: string): string {
  const parts = label.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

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
  const [statusActionOpen, setStatusActionOpen] = useState(false);
  const [statusReason, setStatusReason] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [timestamp, setTimestamp] = useState('');
  const [reconstruction, setReconstruction] = useState<Reconstruction | null>(null);
  const [reconstructionError, setReconstructionError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [grantDetail, setGrantDetail] = useState<HostRoleGrant | null>(null);

  const loadUser = useCallback(async () => {
    try {
      setUser(await api.getUser(id));
      setAvatarFailed(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setError(msg(e, 'Could not load user detail.'));
    }
  }, [api, id]);

  // Fetch history only on explicit actions (initial load, Search, Next).
  // Filter state is read at action time; changing a filter resets the cursor.
  const loadHistory = useCallback(async (filters: { from?: string; to?: string; limit?: number }, cur?: string) => {
    setHistoryError(null);
    try {
      const res = await api.getRoleHistory(id, { ...filters, cursor: cur });
      setHistory(res.items); setHistoryCursor(res.nextCursor);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setHistoryError(msg(e, 'Could not load permission history.'));
    }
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
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setActionError(msg(e, 'The role could not be revoked.'));
    } finally { setRevokeBusy(false); }
  }

  async function doStatusChange(isSuspended: boolean) {
    if (!statusReason.trim()) return;
    setStatusBusy(true); setStatusError(null);
    try {
      if (isSuspended) await api.reinstateUser(id, statusReason.trim());
      else await api.suspendUser(id, statusReason.trim());
      setStatusActionOpen(false); setStatusReason('');
      await loadUser();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setStatusError(msg(e, isSuspended ? 'Could not reinstate access.' : 'Could not suspend access.'));
    } finally { setStatusBusy(false); }
  }

  async function doPointInTime(e: React.FormEvent) {
    e.preventDefault();
    setReconstructionError(null); setReconstruction(null);
    if (!timestamp) { setReconstructionError('Enter a date and time.'); return; }
    const parsed = new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) { setReconstructionError('Enter a valid date and time.'); return; }
    try { setReconstruction(await api.getPermissionsAt(id, parsed.toISOString())); }
    catch (err) {
      if (err instanceof ApiError && err.status === 401) { redirectToLogin(); return; }
      setReconstructionError(msg(err, 'Point-in-time lookup failed.'));
    }
  }

  if (error) return <section className="panel"><h1>User detail</h1><p role="alert">{error}</p><button className="button secondary" type="button" onClick={() => navigate('/users')}>Back to users</button></section>;
  if (!user) return <section className="panel"><p role="status">Loading user detail…</p></section>;

  const activeRoles = user.roles
    .filter((r) => r.active)
    .sort((a, b) => {
      const aAll = a.workstream === null ? 0 : 1;
      const bAll = b.workstream === null ? 0 : 1;
      if (aAll !== bAll) return aAll - bAll;
      const wsCmp = (a.workstream ?? '').localeCompare(b.workstream ?? '');
      if (wsCmp !== 0) return wsCmp;
      const roleCmp = a.role.localeCompare(b.role);
      if (roleCmp !== 0) return roleCmp;
      const aTime = a.grantedAt ?? '\uffff';
      const bTime = b.grantedAt ?? '\uffff';
      return aTime.localeCompare(bTime);
    });
  const status = deriveUserStatus(user);
  const isSuspended = status === 'Suspended';
  const displayName = user.displayName?.trim() || null;
  const headingLabel = displayName ?? user.googleEmail;

  return (
    <div className="stack ud-page">
      <button className="ud-back-link" type="button" onClick={() => navigate('/users')}>
        <span aria-hidden="true">←</span> Back to Users
      </button>

      <section className="panel ud-hero">
        <div className="ud-hero-main">
          {user.avatarUrl && !avatarFailed ? (
            <img
              className="ud-avatar ud-avatar--img"
              src={user.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <span className="ud-avatar" aria-hidden="true">{initialsOf(headingLabel)}</span>
          )}
          <div className="ud-hero-copy">
            <div className="ud-hero-title-row">
              <h1>{headingLabel}</h1>
              <StatusBadge status={status} />
            </div>
            <p className="note">
              {displayName ? `${user.googleEmail} · ` : ''}Signed up {formatDateTime(user.createdAt)}
            </p>
          </div>
        </div>
        <div className="ud-hero-actions">
          <button className="button ud-btn ud-btn--neutral" type="button" onClick={() => navigate(`/users/${encodeURIComponent(id)}/preview`)}>
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            Read-only preview
          </button>
          <button
            className={`button ud-btn ${isSuspended ? 'ud-btn--neutral' : 'ud-btn--danger-outline'}`}
            type="button"
            onClick={() => { setStatusError(null); setStatusReason(''); setStatusActionOpen((open) => !open); }}
          >
            {!isSuspended ? (
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="m4.9 4.9 14.2 14.2" />
              </svg>
            ) : null}
            {isSuspended ? 'Reinstate access' : 'Suspend access'}
          </button>
        </div>
      </section>

      {statusActionOpen ? (
        <section className="panel" aria-labelledby="status-action-heading">
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void doStatusChange(isSuspended); }}>
            <h2 id="status-action-heading">{isSuspended ? 'Reinstate user access' : 'Suspend user access'}</h2>
            <p className="note">
              {isSuspended
                ? 'This restores sign-in access for this account.'
                : 'This disables sign-in access and signs out all active sessions immediately.'}
            </p>
            <div>
              <label htmlFor="status-reason">Reason (required)</label>
              <textarea id="status-reason" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} required />
            </div>
            {statusError ? <p role="alert" className="note">{statusError}</p> : null}
            <div className="controls">
              <button className="button" type="submit" disabled={statusBusy || !statusReason.trim()}>
                {isSuspended ? 'Confirm reinstate' : 'Confirm suspend'}
              </button>
              <button className="button secondary" type="button" disabled={statusBusy} onClick={() => setStatusActionOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <div className="ud-grid">
        <div className="stack">
          <section className="panel ud-card" aria-labelledby="account-heading">
            <div className="ud-card-head">
              <h2 id="account-heading">Account &amp; Session Details</h2>
              <span className="mono note">ID: {user.id}</span>
            </div>
            <dl className="ud-meta-grid">
              <div>
                <dt>Email</dt>
                <dd className="mono">{user.googleEmail}</dd>
              </div>
              <div>
                <dt>Authentication</dt>
                <dd>Google SSO</dd>
              </div>
              <div>
                <dt>Last login</dt>
                <dd>{formatDateTime(user.lastLoginAt)}</dd>
              </div>
              <div>
                <dt>Last active</dt>
                <dd>{formatDateTime(user.lastActiveAt)}</dd>
              </div>
              <div>
                <dt>Active sessions</dt>
                <dd>{user.sessionCount}</dd>
              </div>
              <div>
                <dt>Memberships</dt>
                <dd>
                  {user.memberships.length
                    ? user.memberships.map((m) => `${m.workstream}${m.active ? '' : ' (inactive)'}`).join(', ')
                    : 'No memberships'}
                </dd>
              </div>
              {isSuspended ? (
                <>
                  <div>
                    <dt>Suspended at</dt>
                    <dd>{formatDateTime(user.suspendedAt)}</dd>
                  </div>
                  <div>
                    <dt>Suspension reason</dt>
                    <dd>{user.suspensionReason ?? '—'}</dd>
                  </div>
                </>
              ) : null}
            </dl>

            <div className="ud-sub-section">
              <h3>Document Read Grants</h3>
              {user.documentReadGrants.length ? (
                <div className="ud-chip-list">
                  {user.documentReadGrants.map((g) => (
                    <span className="badge mono-badge" key={g.id}>
                      {g.documentPath}{g.active ? '' : ' (inactive)'}
                    </span>
                  ))}
                </div>
              ) : <p className="note">No document read grants.</p>}
            </div>
          </section>

          <section className="panel ud-card" aria-labelledby="active-roles-heading">
            <div className="ud-card-head">
              <div>
                <h2 id="active-roles-heading">Active Role Grants ({activeRoles.length})</h2>
                <p className="note">Workstream and cross-cutting permissions currently assigned to this user.</p>
              </div>
              <button
                className="button ud-grant-trigger"
                type="button"
                onClick={() => document.getElementById('grant-role')?.focus()}
              >
                + Grant role
              </button>
            </div>
            {actionError ? <p role="alert" className="note">{actionError}</p> : null}
            {activeRoles.length ? (
              <div className="ud-role-grid">
                {activeRoles.map((r) => (
                  <article className="ud-role-card" key={r.id}>
                    <div className="ud-role-card-body">
                      <h3>{formatRoleLabel(r.role)}</h3>
                      <p className="ud-role-scope mono">
                        Scope: {r.workstream ?? 'All Workstreams'}{r.documentType ? ` · ${r.documentType}` : ''}
                      </p>
                      <p className="note mono">
                        Granted by{' '}
                        <button
                          type="button"
                          className="link-button ud-inline-link mono"
                          onClick={() => setGrantDetail(r)}
                        >
                          {r.grantedByLabel || r.grantedBy || 'System'}
                        </button>
                      </p>
                      {r.grantedAt ? <p className="note mono">{formatDateTime(r.grantedAt)}</p> : null}
                    </div>
                    <div className="ud-role-card-foot">
                      <button
                        className="button ud-btn ud-btn--revoke"
                        type="button"
                        onClick={() => { setActionError(null); setRevokeReason(''); setRevokeTarget(r); }}
                      >
                        Revoke
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <p className="note">No active role grants.</p>}

            {revokeTarget ? (
              <form onSubmit={(e) => { e.preventDefault(); void doRevoke(); }} className="stack ud-inline-form" aria-labelledby="revoke-heading">
                <h3 id="revoke-heading">Revoke {formatRoleLabel(revokeTarget.role)}?</h3>
                <p className="note">This records a revocation in the permission history. It cannot be undone from this page.</p>
                <div><label htmlFor="revoke-reason">Reason (required)</label>
                  <textarea id="revoke-reason" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} required /></div>
                <div className="controls">
                  <button className="button" type="submit" disabled={revokeBusy || !revokeReason.trim()}>Revoke role</button>
                  <button className="button secondary" type="button" disabled={revokeBusy} onClick={() => setRevokeTarget(null)}>Cancel</button>
                </div>
              </form>
            ) : null}

            <div className="ud-sub-section">
              <GrantRoleForm api={api} id={id} onGranted={() => { void loadUser(); void loadHistory(currentHistoryFilters()); }} />
            </div>
          </section>
        </div>

        <aside className="stack">
          <section className="panel ud-card" aria-labelledby="pit-heading">
            <div className="ud-side-section">
              <h2 id="pit-heading">Point-in-Time Lookup</h2>
              <p className="note">Inspect the exact roles and grants held at any timestamp.</p>
              <form className="ud-pit-form" onSubmit={(e) => void doPointInTime(e)}>
                <label className="ud-field-label" htmlFor="pit-timestamp">Timestamp</label>
                <div className="ud-pit-row">
                  <input id="pit-timestamp" type="datetime-local" value={timestamp} onChange={(e) => setTimestamp(e.target.value)} />
                  <button className="button ud-btn ud-btn--slate" type="submit">Look up</button>
                </div>
              </form>
              {reconstructionError ? <p role="alert" className="note">{reconstructionError}</p> : null}
              {reconstruction ? (
                <div className="ud-snapshot" aria-live="polite">
                  <p className="ud-snapshot-title mono">Reconstruction</p>
                  <h4>Roles</h4>
                  {reconstruction.roles.length
                    ? <ul>{reconstruction.roles.map((r, i) => <li key={r.id ?? i}>{formatRoleLabel(r.role)}{r.workstream ? ` (${r.workstream})` : ''}{r.documentType ? ` — ${r.documentType}` : ''} — {r.active ? 'active' : 'inactive'}</li>)}</ul>
                    : <p className="note">No roles.</p>}
                  <h4>Workstream grants</h4>
                  {reconstruction.workstreamGrants.length
                    ? <ul>{reconstruction.workstreamGrants.map((w) => <li key={w}>{w}</li>)}</ul>
                    : <p className="note">No workstream grants.</p>}
                  <h4>Document read grants</h4>
                  {reconstruction.documentReadGrants.length
                    ? <ul>{reconstruction.documentReadGrants.map((d) => <li key={d}>{d}</li>)}</ul>
                    : <p className="note">No document read grants.</p>}
                </div>
              ) : null}
            </div>

            <div className="ud-sub-section" aria-labelledby="history-heading">
              <h2 id="history-heading">Permission History</h2>
              <form className="ud-history-filters" onSubmit={(e) => { e.preventDefault(); void loadHistory(currentHistoryFilters()); }}>
                <div>
                  <label htmlFor="history-from">From</label>
                  <input id="history-from" type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); setHistoryCursor(undefined); }} />
                </div>
                <div>
                  <label htmlFor="history-to">To</label>
                  <input id="history-to" type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); setHistoryCursor(undefined); }} />
                </div>
                <div>
                  <label htmlFor="history-limit">Limit</label>
                  <div className="ud-limit-row">
                    <select id="history-limit" value={limit} onChange={(e) => { setLimit(e.target.value); setHistoryCursor(undefined); }}>
                      <option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option>
                    </select>
                    <button className="button ud-btn ud-btn--load-history" type="submit">Load history</button>
                  </div>
                </div>
              </form>
              {historyError ? <p role="alert" className="note">{historyError}</p> : null}
              {history.length ? (
                <>
                  <ul className="ud-history-list">
                    {[...history].sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt)).map((entry) => (
                      <li className="ud-history-item" key={entry.id}>
                        <div className="ud-history-row">
                          <span className="ud-history-title">
                            <span>{entry.action}</span> {formatRoleLabel(entry.role)}{entry.workstream ? ` (${entry.workstream})` : ''}
                          </span>
                          <span className="note mono">{formatDateTime(entry.effectiveAt)}</span>
                        </div>
                        <p className="note">
                          Actor: <span>{entry.changedByAccountId ?? 'System'}</span> · Reason: {entry.reason ?? '—'}
                          {entry.documentType ? ` · Doc: ${entry.documentType}` : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                  {historyCursor ? (
                    <button className="button secondary small" type="button" onClick={() => void loadHistory(currentHistoryFilters(), historyCursor)}>Next</button>
                  ) : null}
                </>
              ) : !historyError ? <p className="note">No permission history entries.</p> : null}
            </div>
          </section>
        </aside>
      </div>
      {grantDetail ? (
        <Dialog titleId="grant-detail-heading" title="Role grant details" onClose={() => setGrantDetail(null)}>
          <dl className="record">
            <dt>Role</dt><dd>{formatRoleLabel(grantDetail.role)}</dd>
            <dt>Workstream</dt><dd>{grantDetail.workstream ?? 'All Workstreams'}</dd>
            <dt>Document Type</dt><dd>{grantDetail.documentType ?? '—'}</dd>
            <dt>Granted by</dt><dd className="mono">{grantDetail.grantedByLabel || grantDetail.grantedBy || 'System'}</dd>
            {grantDetail.grantedBy && grantDetail.grantedByLabel && grantDetail.grantedBy !== grantDetail.grantedByLabel ? (
              <><dt>Granted by ID</dt><dd className="mono">{grantDetail.grantedBy}</dd></>
            ) : null}
            <dt>Granted at</dt><dd>{formatDateTime(grantDetail.grantedAt ?? null)}</dd>
            <dt>Status</dt><dd><StatusBadge status={grantDetail.active ? 'Active' : 'Inactive'} /></dd>
            <dt>Grant ID</dt><dd className="mono">{grantDetail.id}</dd>
          </dl>
          <div className="controls">
            <button className="button secondary" type="button" onClick={() => setGrantDetail(null)}>Close</button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

const EXISTING_ROLES = [
  'contributor',
  'decision_approver',
  'host_admin',
  'team_member',
  'workstream_contributor',
  'workstream_lead',
] as const;

const EXISTING_WORKSTREAMS = [
  'WS01', 'WS02', 'WS03', 'WS04', 'WS05', 'WS06', 'WS07', 'WS08', 'WS09',
] as const;

const EXISTING_DOCUMENT_TYPES = [
  'decision_record',
] as const;

const ALL_WORKSTREAMS_VALUE = '__ALL__';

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
    if (!role || !workstream || !reason.trim()) { setError('Role, workstream, and a reason are required.'); return; }
    setError(null);
    setPending({
      role,
      workstream: workstream === ALL_WORKSTREAMS_VALUE ? null : workstream,
      documentType: documentType || null,
      reason: reason.trim(),
    });
  }
  async function doGrant() {
    if (!pending) return;
    setBusy(true); setError(null);
    try {
      await api.grantRole(id, pending);
      setRole(''); setWorkstream(''); setDocumentType(''); setReason(''); setPending(null);
      onGranted();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { redirectToLogin(); return; }
      setError(msg(err, 'The role could not be granted.'));
    } finally { setBusy(false); }
  }
  return (
    <div className="ud-grant-wrap" aria-labelledby="grant-heading">
      <div className="ud-grant-head">
        <h3 id="grant-heading">Grant Role</h3>
        <p className="note">Assign a workstream role and optional document-type scope. All grants are recorded in the audit log.</p>
      </div>
      <form onSubmit={(e) => void submit(e)} noValidate className="ud-grant-form ud-grant-card">
        <div className="ud-grant-fields">
          <div>
            <label htmlFor="grant-role">Role</label>
            <select id="grant-role" value={role} onChange={(e) => setRole(e.target.value)} required>
              <option value="">Select a role…</option>
              {EXISTING_ROLES.map((r) => (
                <option key={r} value={r}>{formatRoleLabel(r)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="grant-workstream">Workstream</label>
            <select id="grant-workstream" value={workstream} onChange={(e) => setWorkstream(e.target.value)} required>
              <option value="">Select a workstream…</option>
              <option value={ALL_WORKSTREAMS_VALUE}>All Workstreams</option>
              {EXISTING_WORKSTREAMS.map((ws) => (
                <option key={ws} value={ws}>{ws}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="grant-document-type">Document Type</label>
            <select id="grant-document-type" value={documentType} onChange={(e) => setDocumentType(e.target.value)}>
              <option value="">All document types</option>
              {EXISTING_DOCUMENT_TYPES.map((dt) => (
                <option key={dt} value={dt}>{dt}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="ud-reason-block">
          <div className="ud-reason-head">
            <label htmlFor="grant-reason">Reason</label>
            <span className="note">Required for audit log</span>
          </div>
          <textarea
            id="grant-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Assigned as WS02 backup approver for Q1 cutover"
            required
          />
        </div>
        {error ? <p role="alert" className="note">{error}</p> : null}
        <div className="ud-grant-actions">
          <button className="button ud-grant-trigger" type="submit" disabled={busy}>Grant Role</button>
        </div>
      </form>
      {pending ? (
        <section className="ud-inline-form" aria-labelledby="grant-confirm-heading">
          <h3 id="grant-confirm-heading">Confirm grant</h3>
          <dl className="record">
            <dt>Role</dt><dd>{formatRoleLabel(pending.role)}</dd>
            <dt>Workstream</dt><dd>{pending.workstream ?? 'All Workstreams'}</dd>
            <dt>Document Type</dt><dd>{pending.documentType ?? 'All document types'}</dd>
            <dt>Reason</dt><dd>{pending.reason}</dd>
          </dl>
          <div className="controls">
            <button className="button" type="button" disabled={busy} onClick={() => void doGrant()}>Confirm grant</button>
            <button className="button secondary" type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
