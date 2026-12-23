import { useCallback, useEffect, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type AuditEvent, type AuditQuery } from '../api/client';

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
      setEvents(res.events); setNextCursor(res.nextCursor);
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
      <div className="page-heading"><h1>Audit log</h1><p className="note">Append-only record of host admin activity. Actor kind is fixed to host_admin.</p></div>
      <section className="panel">
        <form className="controls" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
          <div><label htmlFor="audit-actor">Actor ID</label><input id="audit-actor" value={actorId} onChange={(e) => { setActorId(e.target.value); resetCursor(); }} /></div>
          <div><label htmlFor="audit-action">Action</label><input id="audit-action" value={action} onChange={(e) => { setAction(e.target.value); resetCursor(); }} /></div>
          <div><label htmlFor="audit-subject">Subject ID</label><input id="audit-subject" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); resetCursor(); }} /></div>
          <div><label htmlFor="audit-from">From</label><input id="audit-from" type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); resetCursor(); }} /></div>
          <div><label htmlFor="audit-to">To</label><input id="audit-to" type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); resetCursor(); }} /></div>
          <div><label htmlFor="audit-limit">Limit</label><select id="audit-limit" value={limit} onChange={(e) => { setLimit(e.target.value); resetCursor(); }}>
            <option value="50">50</option><option value="100">100</option><option value="200">200</option></select></div>
          <p>Actor kind: <strong>host_admin</strong></p>
          <button className="button" type="submit">Search</button>
        </form>
        {loading ? <p role="status">Loading audit log…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {!loading && !error && events.length === 0 ? <p role="status">No audit events match these filters.</p> : null}
        {!loading && !error && events.length > 0 ? (
          <>
            <div className="table-scroll"><table className="goals users-table">
              <thead><tr><th scope="col">Created</th><th scope="col">Actor ID</th><th scope="col">Actor kind</th><th scope="col">Action</th><th scope="col">Subject type</th><th scope="col">Subject ID</th><th scope="col">Correlation ID</th></tr></thead>
              <tbody>{events.map((ev) => (
                <tr key={ev.id}><td>{formatDateTime(ev.createdAt)}</td><td>{ev.actorAccountId ?? '—'}</td><td>{ev.actorKind}</td>
                  <td>{ev.action}</td><td>{ev.subjectType}</td><td>{ev.subjectId}</td><td>{ev.correlationId}</td></tr>
              ))}</tbody>
            </table></div>
            {nextCursor ? <button className="button" type="button" onClick={goNext}>Next</button> : null}
          </>
        ) : null}
      </section>
    </div>
  );
}
