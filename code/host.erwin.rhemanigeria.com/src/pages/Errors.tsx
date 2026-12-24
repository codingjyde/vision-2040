import { useCallback, useEffect, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type ErrorEvent, type ErrorEventDetail, type ErrorsQuery } from '../api/client';
import { Dialog, PageHead, Panel, StatStrip } from '../components/ui';

const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function ErrorsPage({ api }: { api: ApiClient }) {
  const [events, setEvents] = useState<ErrorEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [accountId, setAccountId] = useState('');
  const [category, setCategory] = useState('');
  const [source, setSource] = useState<'server' | 'web' | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState('50');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ErrorEventDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Fetch only on explicit actions (initial load, Search, Next). Filter
  // state is read at action time; changing a filter resets the cursor.
  const load = useCallback(async (filters: Omit<ErrorsQuery, 'cursor'>, cur?: string) => {
    setLoading(true); setError(null);
    try {
      const res = await api.listErrors({ ...filters, cursor: cur });
      setEvents(res.items); setNextCursor(res.nextCursor);
    } catch (e) { setError(msg(e, 'Could not load errors.')); } finally { setLoading(false); }
  }, [api]);

  const currentFilters = useCallback((): Omit<ErrorsQuery, 'cursor'> => ({
    accountId: accountId.trim() || undefined, category: category.trim() || undefined,
    source: source || undefined,
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(to).toISOString() : undefined, limit: Number(limit),
  }), [accountId, category, source, from, to, limit]);

  useEffect(() => { void load({ limit: 50 }); }, [load]);

  function applyFilters() { void load(currentFilters(), undefined); }
  function goNext() { if (nextCursor) void load(currentFilters(), nextCursor); }
  const resetCursor = () => setNextCursor(undefined);

  async function showDetail(id: string) {
    setDetailError(null); setSelected(null);
    try { setSelected(await api.getError(id)); } catch (e) { setDetailError(msg(e, 'Could not load error detail.')); }
  }

  return (
    <div className="stack">
      <PageHead title="Errors" note="Recorded error events. Messages are shown as returned by the server, already redacted." />
      <StatStrip items={[
        { label: 'Events on this page', value: events.length },
        { label: 'Server events on this page', value: events.filter((ev) => ev.source === 'server').length },
        { label: 'Web events on this page', value: events.filter((ev) => ev.source === 'web').length },
      ]} />
      <Panel id="errors-heading" title="Recorded errors">
        <form className="filter-bar" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
          <div className="field field--grow"><label htmlFor="errors-account">Account ID</label><input id="errors-account" value={accountId} onChange={(e) => { setAccountId(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="errors-category">Category</label><input id="errors-category" value={category} onChange={(e) => { setCategory(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="errors-source">Source</label><select id="errors-source" value={source} onChange={(e) => { setSource(e.target.value as typeof source); resetCursor(); }}>
            <option value="">All</option><option value="server">server</option><option value="web">web</option></select></div>
          <div className="field field--narrow"><label htmlFor="errors-from">From</label><input id="errors-from" type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="errors-to">To</label><input id="errors-to" type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="errors-limit">Limit</label><select id="errors-limit" value={limit} onChange={(e) => { setLimit(e.target.value); resetCursor(); }}>
            <option value="50">50</option><option value="100">100</option><option value="200">200</option></select></div>
          <button className="button" type="submit">Search</button>
        </form>
        {loading ? <p role="status">Loading errors…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {!loading && !error && events.length === 0 ? <p role="status">No errors match these filters.</p> : null}
        {!loading && !error && events.length > 0 ? (
          <>
            <div className="table-scroll"><table className="users-table">
              <thead><tr><th scope="col">Occurred</th><th scope="col">Source</th><th scope="col">Category</th><th scope="col">Route</th><th scope="col">Status</th><th scope="col">Correlation ID</th><th scope="col">Account ID</th><th scope="col">Actions</th></tr></thead>
              <tbody>{events.map((ev) => (
                <tr key={ev.id}><td>{formatDateTime(ev.occurredAt)}</td><td>{ev.source}</td><td>{ev.category ?? '—'}</td><td>{ev.route ?? '—'}</td><td>{ev.statusCode ?? '—'}</td><td>{ev.correlationId}</td><td>{ev.accountId ?? '—'}</td>
                  <td><button className="button secondary small" type="button" onClick={() => void showDetail(ev.id)}>View details</button></td></tr>
              ))}</tbody>
            </table></div>
            {nextCursor ? <button className="button" type="button" onClick={goNext}>Next</button> : null}
          </>
        ) : null}
        {detailError ? <p role="alert" className="form-error">{detailError}</p> : null}
      </Panel>
      {selected ? (
        <Dialog titleId="error-detail-heading" title="Error detail" drawer onClose={() => setSelected(null)}>
            <dl className="record">
              <dt>Error ID</dt><dd>{selected.id}</dd>
              <dt>Correlation ID</dt><dd>{selected.correlationId}</dd>
              <dt>Route</dt><dd>{selected.route ?? '—'}</dd>
              <dt>Status code</dt><dd>{selected.statusCode ?? '—'}</dd>
              <dt>Account ID</dt><dd>{selected.accountId ?? '—'}</dd>
              {selected.accountEmail ? <><dt>Account email</dt><dd>{selected.accountEmail}</dd></> : null}
              <dt>Source</dt><dd>{selected.source}</dd>
              <dt>Category</dt><dd>{selected.category ?? '—'}</dd>
              <dt>Occurred</dt><dd>{formatDateTime(selected.occurredAt)}</dd>
              <dt>Message</dt><dd>{selected.message}</dd>
            </dl>
        </Dialog>
      ) : null}
    </div>
  );
}
