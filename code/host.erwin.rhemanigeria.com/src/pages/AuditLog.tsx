import { useCallback, useEffect, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type AuditEvent, type AuditQuery } from '../api/client';
import { PageHead, Panel, StatStrip } from '../components/ui';

export function AuditLogPage({ api }: { api: ApiClient }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [actorId, setActorId] = useState('');
  const [action, setAction] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState('50');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fetch only on explicit actions (initial load, Search, Next). Filter
  // state is read at action time; changing a filter resets the cursor.
  const load = useCallback(async (filters: Omit<AuditQuery, 'cursor'>, cur?: string) => {
    setLoading(true); setError(null);
    try {
      const res = await api.listAudit({ ...filters, cursor: cur });
      setEvents(res.items); setNextCursor(res.nextCursor);
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load audit log.'); } finally { setLoading(false); }
  }, [api]);

  const currentFilters = useCallback((): Omit<AuditQuery, 'cursor'> => ({
    actorId: actorId.trim() || undefined, action: action.trim() || undefined,
    subjectId: subjectId.trim() || undefined,
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(to).toISOString() : undefined, limit: Number(limit),
  }), [actorId, action, subjectId, from, to, limit]);

  useEffect(() => { void load({ limit: 50 }); }, [load]);

  function applyFilters() { void load(currentFilters(), undefined); }
  function goNext() { if (nextCursor) void load(currentFilters(), nextCursor); }
  const resetCursor = () => setNextCursor(undefined);

  return (
    <div className="stack">
      <PageHead title="Audit log" note="Append-only record of host admin activity. Actor kind is fixed to host_admin." />
      <StatStrip items={[
        { label: 'Events on this page', value: events.length },
        { label: 'Distinct actors on this page', value: new Set(events.map((ev) => ev.actorAccountId ?? '')).size },
      ]} />
      <Panel id="audit-heading" title="Events">
        <form className="filter-bar" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
          <div className="field field--grow"><label htmlFor="audit-actor">Actor ID</label><input id="audit-actor" value={actorId} onChange={(e) => { setActorId(e.target.value); resetCursor(); }} /></div>
          <div className="field field--grow"><label htmlFor="audit-action">Action</label><input id="audit-action" value={action} onChange={(e) => { setAction(e.target.value); resetCursor(); }} /></div>
          <div className="field field--grow"><label htmlFor="audit-subject">Subject ID</label><input id="audit-subject" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="audit-from">From</label><input id="audit-from" type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="audit-to">To</label><input id="audit-to" type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); resetCursor(); }} /></div>
          <div className="field field--narrow"><label htmlFor="audit-limit">Limit</label><select id="audit-limit" value={limit} onChange={(e) => { setLimit(e.target.value); resetCursor(); }}>
            <option value="50">50</option><option value="100">100</option><option value="200">200</option></select></div>
          <button className="button" type="submit">Search</button>
        </form>
        <p className="note">Actor kind: <strong>host_admin</strong></p>
        {loading ? <p role="status">Loading audit log…</p> : null}
        {error ? <p role="alert" className="form-error">{error}</p> : null}
        {!loading && !error && events.length === 0 ? <p role="status" className="note">No audit events match these filters.</p> : null}
        {!loading && !error && events.length > 0 ? (
          <>
            <div className="table-scroll"><table className="users-table">
              <thead><tr><th scope="col">Created</th><th scope="col">Actor ID</th><th scope="col">Actor kind</th><th scope="col">Action</th><th scope="col">Subject type</th><th scope="col">Subject ID</th><th scope="col">Correlation ID</th></tr></thead>
              <tbody>{events.map((ev) => (
                <tr key={ev.id}><td>{formatDateTime(ev.createdAt)}</td><td className="mono-cell">{ev.actorAccountId ?? '—'}</td><td>{ev.actorKind}</td>
                  <td className="mono-cell">{ev.action}</td><td>{ev.subjectType}</td><td className="mono-cell">{ev.subjectId}</td><td className="mono-cell">{ev.correlationId}</td></tr>
              ))}</tbody>
            </table></div>
            {nextCursor ? <div><button className="button secondary" type="button" onClick={goNext}>Next</button></div> : null}
          </>
        ) : null}
      </Panel>
    </div>
  );
}
