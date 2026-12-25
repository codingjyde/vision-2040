import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type ErrorCounts, type ErrorEvent, type ErrorEventDetail, type ErrorsQuery } from '../api/client';
import { PageHead } from '../components/ui';
import { redirectToLogin } from '../router';

const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

type SeverityFilter = 'all' | '5xx' | '4xx';

function severityTone(statusCode: number | null): string {
  if (statusCode !== null && statusCode >= 500) return 'blocked';
  if (statusCode !== null && statusCode >= 400) return 'proposed';
  return 'neutral';
}

function severityLabel(statusCode: number | null, category: string | null): string {
  if (statusCode !== null && statusCode >= 500) return `${statusCode} Error`;
  if (statusCode !== null && statusCode >= 400) return `${statusCode} Warn`;
  return category ?? 'Event';
}

export function ErrorsPage({ api }: { api: ApiClient }) {
  const [events, setEvents] = useState<ErrorEvent[]>([]);
  const [totalErrors, setTotalErrors] = useState<number | null>(null);
  const [counts, setCounts] = useState<ErrorCounts | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [cursorStack, setCursorStack] = useState<(string | undefined)[]>([]);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<'server' | 'web' | ''>('');
  const [severity, setSeverity] = useState<SeverityFilter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ErrorEventDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const load = useCallback(async (filters: Omit<ErrorsQuery, 'cursor'>, cur?: string) => {
    setLoading(true); setError(null);
    try {
      const res = await api.listErrors({ ...filters, cursor: cur });
      setEvents(res.items);
      setTotalErrors(typeof res.total === 'number' ? res.total : null);
      if (res.counts) setCounts(res.counts);
      setNextCursor(res.nextCursor);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setError(msg(e, 'Could not load errors.'));
    } finally { setLoading(false); }
  }, [api]);

  const currentFilters = useCallback((limitOverride = pageSize, sourceOverride = source, sevOverride = severity): Omit<ErrorsQuery, 'cursor'> => ({
    source: sourceOverride || undefined,
    severity: sevOverride === 'all' ? undefined : sevOverride,
    limit: limitOverride,
  }), [source, pageSize, severity]);

  useEffect(() => { void load({ limit: 10 }); }, [load]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setSelected(null); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function applyFilters(nextSource = source, nextLimit = pageSize, nextSeverity = severity) {
    setCursorStack([]);
    setNextCursor(undefined);
    void load(currentFilters(nextLimit, nextSource, nextSeverity), undefined);
  }
  function goNext() {
    if (!nextCursor) return;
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

  async function showDetail(id: string) {
    setDetailError(null);
    try { setSelected(await api.getError(id)); } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setDetailError(msg(e, 'Could not load error detail.'));
    }
  }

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

  function downloadJson(ev: ErrorEventDetail) {
    const payload = {
      id: ev.id,
      statusCode: ev.statusCode,
      category: ev.category,
      source: ev.source,
      route: ev.route,
      accountId: ev.accountId,
      accountEmail: ev.accountEmail ?? null,
      correlationId: ev.correlationId,
      occurredAt: ev.occurredAt,
      message: ev.message,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `error-${ev.correlationId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const allCount = counts?.all ?? totalErrors ?? events.length;
  const criticalCount = counts?.critical ?? events.filter((ev) => ev.statusCode !== null && ev.statusCode >= 500).length;
  const warningCount = counts?.warning ?? events.filter((ev) => ev.statusCode !== null && ev.statusCode >= 400 && ev.statusCode < 500).length;
  const affectedUsers = counts?.affectedUsers ?? new Set(events.map((ev) => ev.accountId ?? '').filter(Boolean)).size;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) =>
      [ev.correlationId, ev.route, ev.category, ev.source, ev.accountId, ev.message]
        .some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  }, [events, search]);

  return (
    <div className="stack">
      <PageHead
        title="Errors & Exceptions"
        note="Recorded runtime exceptions and HTTP errors by correlation ID. Messages are redacted server-side."
      >
        <div className="segmented-pills" role="group" aria-label="Filter by severity">
          <button type="button" className={severity === 'all' ? 'is-active' : undefined} onClick={() => { setSeverity('all'); applyFilters(source, pageSize, 'all'); }}>
            All errors ({allCount})
          </button>
          <button type="button" className={severity === '5xx' ? 'is-active' : undefined} onClick={() => { setSeverity('5xx'); applyFilters(source, pageSize, '5xx'); }}>
            Critical ({criticalCount})
          </button>
          <button type="button" className={severity === '4xx' ? 'is-active' : undefined} onClick={() => { setSeverity('4xx'); applyFilters(source, pageSize, '4xx'); }}>
            Warnings ({warningCount})
          </button>
        </div>
      </PageHead>

      <dl className="stat-strip">
        <div className="stat stat--with-pill">
          <div><dt>Errors Detected</dt><dd>{allCount}</dd></div>
          <span className="status neutral">Redacted</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>5xx errors</dt><dd>{criticalCount}</dd></div>
          <span className="status blocked">Critical</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>4xx warnings</dt><dd>{warningCount}</dd></div>
          <span className="status proposed">Client</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Affected users</dt><dd>{affectedUsers}</dd></div>
          <span className="status neutral">Distinct</span>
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
            aria-label="Search errors"
            placeholder="Search correlation ID, route, category, or user..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Source"
          value={source}
          onChange={(e) => { const s = e.target.value as typeof source; setSource(s); applyFilters(s, pageSize); }}
        >
          <option value="">All sources</option>
          <option value="server">Server</option>
          <option value="web">Web</option>
        </select>
        <span className="note filter-count">Showing {filtered.length} error{filtered.length === 1 ? '' : 's'}</span>
      </form>

      {loading ? <p role="status">Loading errors…</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {detailError ? <p role="alert" className="form-error">{detailError}</p> : null}
      {!loading && !error && filtered.length === 0 ? <p role="status" className="note">No errors match these filters.</p> : null}

      {!loading && !error && filtered.length > 0 ? (
        <div className="panel audit-table-panel">
          <div className="table-scroll">
            <table className="users-table">
              <thead>
                <tr>
                  <th scope="col" className="col-tight">Timestamp</th>
                  <th scope="col" className="col-tight">Severity</th>
                  <th scope="col">Route / Message</th>
                  <th scope="col" className="col-tight">Source</th>
                  <th scope="col" className="col-tight">User</th>
                  <th scope="col" className="col-tight numeric">Correlation ID</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((ev) => (
                  <tr
                    key={ev.id}
                    className={selected?.id === ev.id ? 'is-selected' : undefined}
                    onClick={() => void showDetail(ev.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td className="mono-cell col-tight">{formatDateTime(ev.occurredAt)}</td>
                    <td className="col-tight">
                      <span className={`status ${severityTone(ev.statusCode)} mono-badge`}>
                        {severityLabel(ev.statusCode, ev.category)}
                      </span>
                    </td>
                    <td>
                      <span className="error-route-cell">
                        <strong>{ev.route ?? ev.category ?? '—'}</strong>
                        <span className="note"> — {ev.message}</span>
                      </span>
                    </td>
                    <td className="col-tight mono-cell">{ev.source}</td>
                    <td className="col-tight"><span className="mono-cell uuid-truncate" title={ev.accountId ?? undefined}>{ev.accountId ?? '—'}</span></td>
                    <td className="col-tight numeric"><span className="mono-cell uuid-truncate" title={ev.correlationId}>{ev.correlationId}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="audit-pager">
            <span className="note">
              Page {cursorStack.length + 1} · Showing {filtered.length} error{filtered.length === 1 ? '' : 's'}
            </span>
            <div className="audit-pager-controls">
              <select
                aria-label="Rows per page"
                value={String(pageSize)}
                onChange={(e) => { const n = Number(e.target.value); setPageSize(n); applyFilters(source, n); }}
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
      ) : null}

      {selected ? (
        <aside
          className="panel audit-inspector audit-inspector--floating"
          aria-label="Error inspector"
          style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}
        >
          <div className="panel-head audit-inspector-handle" onPointerDown={startDrag}>
            <div>
              <span className={`status ${severityTone(selected.statusCode)} mono-badge`}>
                {severityLabel(selected.statusCode, selected.category)}
              </span>
              <h2 className="inspector-route">{selected.route ?? selected.category ?? 'Error detail'}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close inspector" onClick={() => setSelected(null)}>×</button>
          </div>
          <dl className="record">
            <dt>Correlation ID</dt><dd className="mono-cell">{selected.correlationId}</dd>
            <dt>Source</dt><dd className="mono-cell">{selected.source}</dd>
            <dt>Occurred</dt><dd className="mono-cell">{formatDateTime(selected.occurredAt)}</dd>
            <dt>Account</dt><dd className="mono-cell">{selected.accountEmail ?? selected.accountId ?? '—'}</dd>
            <dt>Category</dt><dd className="mono-cell">{selected.category ?? '—'}</dd>
          </dl>
          <pre className="error-payload">{JSON.stringify({
            status: selected.statusCode,
            category: selected.category,
            route: selected.route,
            message: selected.message,
          }, null, 2)}</pre>
          <div className="form-actions">
            <button className="button secondary small" type="button" onClick={() => downloadJson(selected)}>JSON</button>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
