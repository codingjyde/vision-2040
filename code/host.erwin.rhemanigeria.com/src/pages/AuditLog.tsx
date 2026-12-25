import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type AuditEvent, type AuditQuery } from '../api/client';
import { PageHead } from '../components/ui';
import { redirectToLogin } from '../router';

const ACTION_OPTIONS = [
  { label: 'All actions', value: '' },
  { label: 'Role granted', value: 'role.granted' },
  { label: 'Role revoked', value: 'role.revoked' },
  { label: 'User invited', value: 'user.invited' },
  { label: 'User suspended', value: 'user.suspended' },
  { label: 'User reinstated', value: 'user.reinstated' },
  { label: 'Feature toggled', value: 'feature.toggled' },
  { label: 'Preview viewed', value: 'preview.viewed' },
] as const;

const RANGE_OPTIONS = [
  { label: 'All time', hours: 0 },
  { label: 'Last 24 hours', hours: 24 },
  { label: 'Last 7 days', hours: 168 },
  { label: 'Last 30 days', hours: 720 },
] as const;

function actionTone(action: string): string {
  if (action.includes('suspend') || action.includes('denied') || action.includes('revok')) return 'blocked';
  if (action.includes('feature') || action.includes('flag') || action.includes('toggle')) return 'proposed';
  if (action.includes('grant') || action.includes('reinstat') || action.includes('invit')) return 'approved';
  return 'neutral';
}

export function AuditLogPage({ api }: { api: ApiClient }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [totalEvents, setTotalEvents] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [cursorStack, setCursorStack] = useState<(string | undefined)[]>([]);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [rangeHours, setRangeHours] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (filters: Omit<AuditQuery, 'cursor'>, cur?: string) => {
    setLoading(true); setError(null);
    try {
      const res = await api.listAudit({ ...filters, cursor: cur });
      setEvents(res.items);
      setTotalEvents(typeof res.total === 'number' ? res.total : null);
      setNextCursor(res.nextCursor);
      setSelectedId((prev) => (prev && res.items.some((e) => e.id === prev) ? prev : null));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setError(e instanceof ApiError ? e.message : 'Could not load audit log.');
    } finally { setLoading(false); }
  }, [api]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setSelectedId(null); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    const panel = e.currentTarget.closest('aside') as HTMLElement | null;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    const onMove = (ev: PointerEvent) => {
      const x = Math.max(8, Math.min(window.innerWidth - rect.width - 8, ev.clientX - offsetX));
      const y = Math.max(8, Math.min(window.innerHeight - rect.height - 8, ev.clientY - offsetY));
      setPos({ x, y });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const currentFilters = useCallback((limitOverride = pageSize): Omit<AuditQuery, 'cursor'> => {
    const from = rangeHours > 0 ? new Date(Date.now() - rangeHours * 3600_000).toISOString() : undefined;
    return { action: action || undefined, from, limit: limitOverride };
  }, [action, rangeHours, pageSize]);

  useEffect(() => { void load({ limit: 10 }); }, [load]);

  function applyFilters(nextAction = action, nextHours = rangeHours, nextLimit = pageSize) {
    const from = nextHours > 0 ? new Date(Date.now() - nextHours * 3600_000).toISOString() : undefined;
    setCursorStack([]);
    setNextCursor(undefined);
    void load({ action: nextAction || undefined, from, limit: nextLimit }, undefined);
  }
  function goNext() {
    if (!nextCursor) return;
    const currentCursor = cursorStack.length > 0 ? cursorStack[cursorStack.length - 1] : undefined;
    void currentCursor;
    setCursorStack((prev) => [...prev, nextCursor]);
    void load(currentFilters(), nextCursor);
  }
  function goPrev() {
    if (cursorStack.length === 0) return;
    const nextStack = cursorStack.slice(0, -1);
    const prevCursor = nextStack[nextStack.length - 1];
    setCursorStack(nextStack);
    void load(currentFilters(), prevCursor);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) =>
      [ev.actorAccountId, ev.action, ev.subjectType, ev.subjectId, ev.correlationId]
        .some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  }, [events, search]);

  const selected = selectedId ? (filtered.find((ev) => ev.id === selectedId) ?? null) : null;
  const roleCount = events.filter((ev) => ev.action.startsWith('role.') || ev.action.startsWith('account.')).length;
  const flagCount = events.filter((ev) => ev.action.startsWith('feature.') || ev.action.includes('flag')).length;
  const actorCount = new Set(events.map((ev) => ev.actorAccountId ?? '')).size;

  return (
    <div className="stack">
      <PageHead title="Audit log" note="Append-only record of host admin activity. Actor kind is fixed to host_admin." />

      <dl className="stat-strip">
        <div className="stat stat--with-pill">
          <div><dt>Audit events</dt><dd>{totalEvents ?? events.length}</dd></div>
          <span className="status neutral">Append-only</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Role mutations</dt><dd>{roleCount}</dd></div>
          <span className="status neutral">Reason-gated</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Flag toggles</dt><dd>{flagCount}</dd></div>
          <span className="status proposed">Runtime</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Distinct actors</dt><dd>{actorCount}</dd></div>
          <span className="status approved">host_admin</span>
        </div>
      </dl>

      <form className="audit-filter-bar" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
        <div className="audit-search-wrap">
          <svg className="audit-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            className="audit-search"
            type="search"
            aria-label="Filter audit events"
            placeholder="Filter by actor, target, logged reason, or correlation ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Action"
          value={action}
          onChange={(e) => { setAction(e.target.value); applyFilters(e.target.value, rangeHours); }}
        >
          {ACTION_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
        <select
          aria-label="Time range"
          value={String(rangeHours)}
          onChange={(e) => { const h = Number(e.target.value); setRangeHours(h); applyFilters(action, h); }}
        >
          {RANGE_OPTIONS.map((opt) => <option key={opt.hours} value={String(opt.hours)}>{opt.label}</option>)}
        </select>
      </form>

      {loading ? <p role="status">Loading audit log…</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!loading && !error && filtered.length === 0 ? <p role="status" className="note">No audit events match these filters.</p> : null}

      {!loading && !error && filtered.length > 0 ? (
        <>
          <div className="panel audit-table-panel">
            <div className="table-scroll">
              <table className="users-table">
                <thead>
                  <tr>
                    <th scope="col" className="col-tight">Timestamp</th>
                    <th scope="col" className="col-tight">Actor</th>
                    <th scope="col" className="col-tight">Action</th>
                    <th scope="col">Target</th>
                    <th scope="col" className="col-tight numeric">Correlation ID</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((ev) => (
                    <tr
                      key={ev.id}
                      className={selected?.id === ev.id ? 'is-selected' : undefined}
                      onClick={() => setSelectedId(ev.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td className="mono-cell col-tight">{formatDateTime(ev.createdAt)}</td>
                      <td className="col-tight">
                        <span className="mono-cell uuid-truncate" title={ev.actorAccountId ?? undefined}>{ev.actorAccountId ?? '—'}</span>
                        {' '}
                        <span className="note">({ev.actorKind})</span>
                      </td>
                      <td className="col-tight"><span className={`status ${actionTone(ev.action)} mono-badge`}>{ev.action}</span></td>
                      <td>
                        <span>{ev.subjectType}</span>
                        {ev.subjectId ? (<> <span className="mono-cell note uuid-truncate" title={ev.subjectId}>{ev.subjectId}</span></>) : null}
                      </td>
                      <td className="col-tight numeric"><span className="mono-cell uuid-truncate" title={ev.correlationId}>{ev.correlationId}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="audit-pager">
              <span className="note">
                Page {cursorStack.length + 1} · Showing {filtered.length} event{filtered.length === 1 ? '' : 's'}
              </span>
              <div className="audit-pager-controls">
                <select
                  aria-label="Rows per page"
                  value={String(pageSize)}
                  onChange={(e) => { const n = Number(e.target.value); setPageSize(n); applyFilters(action, rangeHours, n); }}
                >
                  <option value="10">10 / page</option>
                  <option value="25">25 / page</option>
                  <option value="50">50 / page</option>
                  <option value="100">100 / page</option>
                </select>
                <button className="button secondary small" type="button" onClick={goPrev} disabled={cursorStack.length === 0}>Previous</button>
                <button className="button secondary small" type="button" onClick={goNext} disabled={!nextCursor}>Next</button>
              </div>
            </div>
          </div>

          {selected ? (
            <aside
              className="panel audit-inspector audit-inspector--floating"
              aria-label="Audit entry inspector"
              style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}
            >
              <div className="panel-head audit-inspector-handle" onPointerDown={startDrag}>
                <div>
                  <h2>Audit entry inspector</h2>
                  <p className="mono-cell">{selected.correlationId}</p>
                </div>
                <div className="audit-inspector-actions">
                  <span className="status approved">Recorded</span>
                  <button type="button" className="icon-button" aria-label="Close inspector" onClick={() => setSelectedId(null)}>×</button>
                </div>
              </div>
              <dl className="record">
                <dt>Timestamp</dt><dd className="mono-cell">{formatDateTime(selected.createdAt)}</dd>
                <dt>Actor</dt><dd className="mono-cell">{selected.actorAccountId ?? '—'} ({selected.actorKind})</dd>
                <dt>Action</dt><dd className="mono-cell">{selected.action}</dd>
                <dt>Subject</dt><dd className="mono-cell">{selected.subjectType}{selected.subjectId ? `: ${selected.subjectId}` : ''}</dd>
                {selected.workstream ? (<><dt>Workstream</dt><dd>{selected.workstream}</dd></>) : null}
                <dt>Event ID</dt><dd className="mono-cell">{selected.id}</dd>
              </dl>
            </aside>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
