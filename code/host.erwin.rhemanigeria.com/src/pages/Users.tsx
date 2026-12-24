import { useCallback, useEffect, useState } from 'react';
import { ApiError, deriveUserStatus, formatDateTime, type ApiClient, type HostUser, type InviteRoleInput } from '../api/client';
import { navigate } from '../router';
import { Dialog, Panel, PageHead, StatStrip, StatusBadge } from '../components/ui';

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

export function UsersPage({ api }: { api: ApiClient }) {
  const [users, setUsers] = useState<HostUser[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'suspended' | ''>('');
  const [role, setRole] = useState('');
  const [cursor, setCursor] = useState<string | undefined>();
  const [cursorUsed, setCursorUsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'suspend' | 'reinstate'; user: HostUser } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitedEmail, setInvitedEmail] = useState<string | null>(null);

  // Fetch only on explicit actions (initial load, Search, Next, and
  // post-mutation refreshes). Typing in a filter never fetches; changing
  // any filter resets the cursor so the next explicit fetch is page 1.
  const load = useCallback(async (filters: { search?: string; status?: 'active' | 'suspended'; role?: string }, cur?: string) => {
    setLoading(true); setError(null);
    try {
      const res = await api.listUsers({ ...filters, cursor: cur });
      setUsers(res.items); setNextCursor(res.nextCursor); setCursor(cur); setCursorUsed(cur !== undefined);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load users.');
    } finally { setLoading(false); }
  }, [api]);

  const currentFilters = useCallback(() => ({
    search: search.trim() || undefined,
    status: status || undefined,
    role: role.trim() || undefined,
  }), [search, status, role]);

  // Initial page only; filter state is read at action time, not via effects.
  useEffect(() => { void load({}, undefined); }, [load]);

  function applyFilters() { void load(currentFilters(), undefined); }
  function goNext() { if (nextCursor) void load(currentFilters(), nextCursor); }

  async function doConfirm(reason: string) {
    if (!confirm) return;
    setActionBusy(true); setActionError(null);
    try {
      if (confirm.kind === 'suspend') await api.suspendUser(confirm.user.id, reason);
      else await api.reinstateUser(confirm.user.id, reason);
      setConfirm(null);
      await load(currentFilters(), cursor);
    } catch (e) {
      // Includes self-lockout: server 403 "Cannot suspend your own account".
      setActionError(e instanceof ApiError ? e.message : 'The action did not complete.');
    } finally { setActionBusy(false); }
  }

  const derived = users.map((u) => deriveUserStatus(u));
  const countOf = (s: string) => derived.filter((d) => d === s).length;

  return (
    <div className="stack">
      <PageHead title="Users" note="Every user account. Select an email to see their detail.">
        <button className="button" type="button" onClick={() => setInviteOpen(true)}>+ Invite user</button>
      </PageHead>

      <StatStrip items={[
        { label: 'Users on this page', value: users.length },
        { label: 'Active on this page', value: countOf('Active') },
        { label: 'Suspended on this page', value: countOf('Suspended') },
        { label: 'Pending on this page', value: countOf('Invited / Pending') },
      ]} />

      {invitedEmail ? (
        <p role="status" aria-live="polite" className="banner banner--status">Invited {invitedEmail}.</p>
      ) : null}

      <Panel id="users-heading" title="All users">
        <form className="filter-bar" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
          <div className="field field--grow">
            <label htmlFor="user-search">Search by email or id</label>
            <input id="user-search" type="search" value={search} onChange={(e) => { setSearch(e.target.value); setCursor(undefined); setCursorUsed(false); }} />
          </div>
          <div className="field field--narrow">
            <label htmlFor="user-status">Status</label>
            <select id="user-status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setCursor(undefined); setCursorUsed(false); }}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
          <div className="field field--narrow">
            <label htmlFor="user-role">Role</label>
            <input id="user-role" value={role} onChange={(e) => { setRole(e.target.value); setCursor(undefined); setCursorUsed(false); }} placeholder="Role name" />
          </div>
          <button className="button" type="submit">Search</button>
        </form>

        {loading ? <p role="status">Loading users…</p> : null}
        {error ? <p role="alert" className="form-error">{error}</p> : null}
        {!loading && !error && users.length === 0 ? <p role="status" className="note">No users match these filters.</p> : null}
        {!loading && !error && users.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="users-table">
                <thead>
                  <tr>
                    <th scope="col">Email</th>
                    <th scope="col">Status</th>
                    <th scope="col">Sign-up date</th>
                    <th scope="col">Last login</th>
                    <th scope="col">Last active</th>
                    <th scope="col">Active roles</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => {
                    const status = deriveUserStatus(user);
                    return (
                      <tr key={user.id}>
                        <th scope="row">
                          <button type="button" className="link-button" onClick={() => navigate(`/users/${encodeURIComponent(user.id)}`)}>{user.googleEmail}</button>
                        </th>
                        <td><StatusBadge status={status} /></td>
                        <td>{formatDateTime(user.createdAt)}</td>
                        <td>{formatDateTime(user.lastLoginAt)}</td>
                        <td>{formatDateTime(user.lastActiveAt)}</td>
                        <td>{user.roles.filter((r) => r.active).length
                          ? user.roles.filter((r) => r.active).map((r) => <span key={r.id} className="chip">{r.role}</span>)
                          : '—'}</td>
                        <td>
                          <div className="controls">
                            {user.active
                              ? <button className="button secondary small" type="button" onClick={() => { setActionError(null); setConfirm({ kind: 'suspend', user }); }}>Suspend</button>
                              : <button className="button secondary small" type="button" onClick={() => { setActionError(null); setConfirm({ kind: 'reinstate', user }); }}>Reinstate</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {cursorUsed ? <p className="note">Showing a later page. Search again to return to the first page.</p> : null}
            {nextCursor ? <div><button className="button secondary" type="button" onClick={goNext}>Next</button></div> : null}
          </>
        ) : null}
      </Panel>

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
