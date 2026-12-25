import { useCallback, useEffect, useState } from 'react';
import { ApiError, deriveUserStatus, formatDateTime, type ApiClient, type HostUser, type InviteRoleInput } from '../api/client';
import { navigate, redirectToLogin } from '../router';
import { Dialog, PageHead, StatusBadge } from '../components/ui';

interface RoleRow { role: string; workstream: string; documentType: string; }
const emptyRoleRow = (): RoleRow => ({ role: '', workstream: '', documentType: '' });

function ConfirmDialog({ kind, user, onCancel, onConfirm, busy, error }: {
  kind: 'suspend' | 'reinstate'; user: HostUser;
  onCancel: () => void; onConfirm: (reason: string) => void; busy: boolean; error: string | null;
}) {
  const [reason, setReason] = useState('');
  const verb = kind === 'suspend' ? 'Suspend' : 'Reinstate';
  return (
    <Dialog titleId="confirm-heading" title={`${verb} ${user.googleEmail}?`} onClose={onCancel} busy={busy}>
      <p className="note">{verb === 'Suspend'
        ? 'This revokes all active sessions for this user immediately.'
        : 'This restores access for this user.'}</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onConfirm(reason.trim()); }}>
        <div>
          <label htmlFor="action-reason">Reason (required)</label>
          <textarea id="action-reason" value={reason} onChange={(e) => setReason(e.target.value)} required />
        </div>
        {error ? <p role="alert" className="form-error">{error}</p> : null}
        <div className="form-actions">
          <button className="button" type="submit" disabled={busy || !reason.trim()}>{verb}</button>
          <button className="button secondary" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [5, 10, 25, 50] as const;

const apiStatusFor = (s: 'all' | 'active' | 'invited' | 'suspended'): 'active' | 'suspended' | undefined =>
  s === 'active' || s === 'suspended' ? s : undefined;

export function UsersPage({ api }: { api: ApiClient }) {
  const [users, setUsers] = useState<HostUser[]>([]);
  const [counts, setCounts] = useState<{ total: number; active: number; invited: number; suspended: number } | null>(null);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'invited' | 'suspended'>('all');
  const [cursor, setCursor] = useState<string | undefined>();
  const [cursorStack, setCursorStack] = useState<(string | undefined)[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'suspend' | 'reinstate'; user: HostUser } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitedEmail, setInvitedEmail] = useState<string | null>(null);

  const load = useCallback(async (filters: { search?: string; status?: 'active' | 'suspended' }, cur?: string, limit: number = pageSize) => {
    setLoading(true); setError(null);
    try {
      const res = await api.listUsers({ ...filters, limit, cursor: cur });
      setUsers(res.items); setNextCursor(res.nextCursor); setCursor(cur);
      if (!filters.search && !filters.status && !cur) {
        const d = res.items.map((u) => deriveUserStatus(u));
        setCounts({
          total: res.total ?? res.items.length,
          active: d.filter((s) => s === 'Active').length,
          invited: d.filter((s) => s === 'Invited / Pending').length,
          suspended: d.filter((s) => s === 'Suspended').length,
        });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setError(e instanceof ApiError ? e.message : 'Could not load users.');
    } finally { setLoading(false); }
  }, [api, pageSize]);

  const currentFilters = useCallback(() => ({
    search: search.trim() || undefined,
    status: apiStatusFor(statusFilter),
  }), [search, statusFilter]);

  useEffect(() => { void load({}, undefined, DEFAULT_PAGE_SIZE); }, [load]);

  function applyFilters(nextStatus: typeof statusFilter = statusFilter) {
    setStatusFilter(nextStatus);
    setCursorStack([]);
    void load({ search: search.trim() || undefined, status: apiStatusFor(nextStatus) }, undefined, pageSize);
  }
  function changePageSize(nextSize: number) {
    setPageSize(nextSize);
    setCursorStack([]);
    void load(currentFilters(), undefined, nextSize);
  }
  function goNext() {
    if (!nextCursor) return;
    setCursorStack((prev) => [...prev, cursor]);
    void load(currentFilters(), nextCursor, pageSize);
  }
  function goPrev() {
    if (cursorStack.length === 0) return;
    const prevCursor = cursorStack[cursorStack.length - 1];
    setCursorStack((prev) => prev.slice(0, -1));
    void load(currentFilters(), prevCursor, pageSize);
  }
  function goToPage(targetPage: number) {
    const currentPage = cursorStack.length + 1;
    if (targetPage === currentPage) return;
    if (targetPage === currentPage + 1 && nextCursor) { goNext(); return; }
    if (targetPage < currentPage) {
      const targetIdx = targetPage - 1;
      const targetCursor = cursorStack[targetIdx];
      setCursorStack((prev) => prev.slice(0, targetIdx));
      void load(currentFilters(), targetCursor, pageSize);
    }
  }

  async function doConfirm(reason: string) {
    if (!confirm) return;
    setActionBusy(true); setActionError(null);
    try {
      if (confirm.kind === 'suspend') await api.suspendUser(confirm.user.id, reason);
      else await api.reinstateUser(confirm.user.id, reason);
      setConfirm(null);
      await load(currentFilters(), cursor);
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'The action did not complete.');
    } finally { setActionBusy(false); }
  }

  const derived = users.map((u) => deriveUserStatus(u));
  const countOf = (s: string) => derived.filter((d) => d === s).length;
  const displayCounts = counts ?? {
    total: users.length,
    active: countOf('Active'),
    invited: countOf('Invited / Pending'),
    suspended: countOf('Suspended'),
  };
  const visibleUsers = statusFilter === 'invited'
    ? users.filter((u) => deriveUserStatus(u) === 'Invited / Pending')
    : statusFilter === 'active'
      ? users.filter((u) => deriveUserStatus(u) === 'Active')
      : users;

  return (
    <div className="stack">
      <PageHead
        title="Users & Access Control"
        note="Manage workspace invitations, workstream role grants, suspensions, and point-in-time permission history."
      >
        <button className="button" type="button" onClick={() => setInviteOpen(true)}>+ Invite user</button>
      </PageHead>

      <dl className="stat-strip">
        <div className="stat stat--with-pill">
          <div><dt>Total users</dt><dd>{displayCounts.total}</dd></div>
          <span className="status neutral">All accounts</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Active</dt><dd>{displayCounts.active}</dd></div>
          <span className="status approved">Verified</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Invited / Pending</dt><dd>{displayCounts.invited}</dd></div>
          <span className="status proposed">Awaiting SSO</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Suspended</dt><dd>{displayCounts.suspended}</dd></div>
          <span className="status rejected">Revoked</span>
        </div>
      </dl>

      {invitedEmail ? (
        <p role="status" aria-live="polite" className="banner banner--status">Invited {invitedEmail}.</p>
      ) : null}

      <div className="panel audit-table-panel">
        <form
          className="users-toolbar"
          onSubmit={(e) => { e.preventDefault(); applyFilters(); }}
        >
          <div className="audit-search-wrap users-search-wrap">
            <svg className="audit-search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              id="user-search"
              className="audit-search"
              type="search"
              aria-label="Search users"
              placeholder="Search name, email, or role..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCursor(undefined); setCursorStack([]); }}
            />
          </div>
          <div className="seg-tabs" role="tablist" aria-label="Filter users by status">
            {([
              ['all', `All (${displayCounts.total})`],
              ['active', 'Active'],
              ['invited', 'Invited'],
              ['suspended', 'Suspended'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={statusFilter === key}
                className={`seg-tab${statusFilter === key ? ' is-active' : ''}`}
                onClick={() => applyFilters(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="note users-showing">Showing {visibleUsers.length} of {displayCounts.total}</span>
        </form>

        {loading ? <p role="status" className="users-state">Loading users…</p> : null}
        {error ? <p role="alert" className="form-error users-state">{error}</p> : null}
        {!loading && !error && visibleUsers.length === 0 ? <p role="status" className="note users-state">No users match these filters.</p> : null}
        {!loading && !error && visibleUsers.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="users-table">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col" className="col-tight">Status</th>
                    <th scope="col" className="col-tight">Last active</th>
                    <th scope="col" className="col-tight numeric">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleUsers.map((user) => {
                    const st = deriveUserStatus(user);
                    const lastCol = st === 'Invited / Pending'
                      ? `Invited ${formatDateTime(user.createdAt).slice(0, 11)}`
                      : formatDateTime(user.lastActiveAt ?? user.lastLoginAt);
                    return (
                      <tr key={user.id} onClick={() => navigate(`/users/${encodeURIComponent(user.id)}`)} style={{ cursor: 'pointer' }}>
                        <th scope="row">
                          <button
                            type="button"
                            className="link-button users-cell-primary"
                            onClick={(e) => { e.stopPropagation(); navigate(`/users/${encodeURIComponent(user.id)}`); }}
                          >
                            {user.googleEmail}
                          </button>
                        </th>
                        <td className="col-tight"><StatusBadge status={st} /></td>
                        <td className="col-tight mono-cell">{lastCol}</td>
                        <td className="col-tight numeric">
                          <div className="controls users-actions">
                            <button
                              className="button secondary small"
                              type="button"
                              onClick={(e) => { e.stopPropagation(); navigate(`/users/${encodeURIComponent(user.id)}`); }}
                            >
                              Details
                            </button>
                            {user.active ? (
                              <button
                                className="button secondary small users-suspend-btn"
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setActionError(null); setConfirm({ kind: 'suspend', user }); }}
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                className="button secondary small"
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setActionError(null); setConfirm({ kind: 'reinstate', user }); }}
                              >
                                Reinstate
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {(() => {
              const currentPage = cursorStack.length + 1;
              const startIdx = visibleUsers.length === 0 ? 0 : cursorStack.length * pageSize + 1;
              const endIdx = visibleUsers.length === 0 ? 0 : startIdx + visibleUsers.length - 1;
              const total = Math.max(displayCounts.total, endIdx);
              const totalPages = Math.max(currentPage + (nextCursor ? 1 : 0), Math.ceil(total / pageSize) || 1);
              const pages: number[] = [];
              for (let p = 1; p <= Math.min(totalPages, 5); p++) pages.push(p);
              return (
                <div className="pager-bar">
                  <div className="pager-meta">
                    <span className="note">
                      Showing <strong>{startIdx}&ndash;{endIdx}</strong> of <strong>{total}</strong> users
                    </span>
                    <label className="pager-size-label" htmlFor="users-page-size">
                      <span className="note">Rows per page</span>
                      <select
                        id="users-page-size"
                        className="pager-size-select"
                        value={pageSize}
                        onChange={(e) => changePageSize(Number(e.target.value))}
                      >
                        {PAGE_SIZE_OPTIONS.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <nav className="pager-controls" aria-label="Pagination">
                    <button
                      className="pager-btn"
                      type="button"
                      onClick={goPrev}
                      disabled={cursorStack.length === 0}
                    >
                      &#x2039; Previous
                    </button>
                    {pages.map((p) => {
                      const reachable = p <= currentPage || (p === currentPage + 1 && Boolean(nextCursor));
                      return (
                        <button
                          key={p}
                          type="button"
                          className={`pager-page${p === currentPage ? ' is-current' : ''}`}
                          aria-current={p === currentPage ? 'page' : undefined}
                          disabled={!reachable}
                          onClick={() => goToPage(p)}
                        >
                          {p}
                        </button>
                      );
                    })}
                    <button
                      className="pager-btn"
                      type="button"
                      onClick={goNext}
                      disabled={!nextCursor}
                    >
                      Next &#x203A;
                    </button>
                  </nav>
                </div>
              );
            })()}
          </>
        ) : null}
      </div>

      {inviteOpen ? (
        <Dialog titleId="invite-heading" title="Invite user" drawer onClose={() => setInviteOpen(false)}>
          <InviteForm api={api} onInvited={(email) => {
            setInviteOpen(false); setInvitedEmail(email); void load(currentFilters(), cursor);
          }} />
        </Dialog>
      ) : null}

      {confirm ? (
        <ConfirmDialog kind={confirm.kind} user={confirm.user} busy={actionBusy} error={actionError}
          onCancel={() => setConfirm(null)} onConfirm={(reason) => void doConfirm(reason)} />
      ) : null}
    </div>
  );
}

export function InviteForm({ api, onInvited }: { api: ApiClient; onInvited: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [workstreams, setWorkstreams] = useState('');
  const [roles, setRoles] = useState<RoleRow[]>([emptyRoleRow()]);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function updateRole(index: number, patch: Partial<RoleRow>) {
    setRoles((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problems: string[] = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) problems.push('Enter a valid email address.');
    const parsedWorkstreams = workstreams.split(',').map((s) => s.trim()).filter(Boolean);
    if (parsedWorkstreams.length === 0) problems.push('Enter at least one workstream.');
    if (roles.some((r) => !r.role.trim())) problems.push('Every role row needs a role name.');
    if (!reason.trim()) problems.push('A reason is required.');
    setErrors(problems);
    if (problems.length) return;
    const payloadRoles: InviteRoleInput[] = roles.map((r) => ({
      role: r.role.trim(),
      workstream: r.workstream.trim() || null,
      documentType: r.documentType.trim() || null,
    }));
    setBusy(true); setFormError(null);
    try {
      const invited = await api.inviteUser({
        googleEmail: email.trim(), displayName: displayName.trim() || null,
        workstreams: parsedWorkstreams, roles: payloadRoles, reason: reason.trim(),
      });
      setEmail(''); setDisplayName(''); setWorkstreams(''); setRoles([emptyRoleRow()]); setReason('');
      onInvited(invited.googleEmail);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'The invite did not complete.');
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="stack">
      <div>
        <label htmlFor="invite-email">Email</label>
        <input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="invite-display-name">Display name (optional)</label>
        <input id="invite-display-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      </div>
      <div>
        <label htmlFor="invite-workstreams">Workstreams (comma-separated)</label>
        <input id="invite-workstreams" value={workstreams} onChange={(e) => setWorkstreams(e.target.value)} placeholder="e.g. Training, Governance" />
      </div>
      <fieldset>
        <legend>Roles</legend>
        {roles.map((row, i) => (
          <div className="role-row" key={i}>
            <div>
              <label htmlFor={`role-${i}`}>Role name</label>
              <input id={`role-${i}`} value={row.role} onChange={(e) => updateRole(i, { role: e.target.value })} required />
            </div>
            <div>
              <label htmlFor={`role-workstream-${i}`}>Workstream (optional)</label>
              <input id={`role-workstream-${i}`} value={row.workstream} onChange={(e) => updateRole(i, { workstream: e.target.value })} />
            </div>
            <div>
              <label htmlFor={`role-document-type-${i}`}>Document type (optional)</label>
              <input id={`role-document-type-${i}`} value={row.documentType} onChange={(e) => updateRole(i, { documentType: e.target.value })} />
            </div>
            {roles.length > 1 ? (
              <button className="button secondary small" type="button" onClick={() => setRoles((prev) => prev.filter((_, j) => j !== i))}>Remove role</button>
            ) : null}
          </div>
        ))}
        <div><button className="button secondary small" type="button" onClick={() => setRoles((prev) => [...prev, emptyRoleRow()])}>Add role</button></div>
      </fieldset>
      <div>
        <label htmlFor="invite-reason">Reason (required)</label>
        <textarea id="invite-reason" value={reason} onChange={(e) => setReason(e.target.value)} required />
      </div>
      {errors.length ? (
        <ul role="alert" aria-live="assertive" className="form-error">
          {errors.map((p) => <li key={p}>{p}</li>)}
        </ul>
      ) : null}
      {formError ? <p role="alert" aria-live="assertive" className="form-error">{formError}</p> : null}
      <div className="form-actions">
        <button className="button" type="submit" disabled={busy}>Invite user</button>
      </div>
    </form>
  );
}
