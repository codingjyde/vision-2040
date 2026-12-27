import { useEffect, useState } from 'react';
import { ApiError, formatDateTime, formatRoleLabel, type ApiClient, type PreviewBase } from '../api/client';
import { navigate, redirectToLogin } from '../router';
import { PageHead } from '../components/ui';

type Tab = 'dashboard' | 'tasks' | 'conversations';
const TABS: { key: Tab; label: string }[] = [
  { key: 'dashboard', label: 'Dashboard' }, { key: 'tasks', label: 'Tasks' }, { key: 'conversations', label: 'Conversations' },
];

function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object' && v !== null && !Array.isArray(v); }

function cellValue(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return formatDateTime(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (isRecord(v)) return JSON.stringify(v);
  return String(v);
}

function KeyedList({ title, items }: { title: string; items: unknown[] }) {
  if (!items.length) return <p className="note">No {title.toLowerCase()}.</p>;
  const recordItems = items.filter(isRecord);
  if (recordItems.length === items.length) {
    const keys = [...new Set(recordItems.flatMap((r) => Object.keys(r)))];
    return (
      <div className="table-scroll"><table className="users-table">
        <thead><tr>{keys.map((k) => <th scope="col" key={k}>{k}</th>)}</tr></thead>
        <tbody>{recordItems.map((r, i) => <tr key={String(r.id ?? i)}>{keys.map((k) => <td key={k}>{cellValue(r[k])}</td>)}</tr>)}</tbody>
      </table></div>
    );
  }
  return <ul>{items.map((item, i) => <li key={i}>{cellValue(item)}</li>)}</ul>;
}

export function PreviewPage({ api, id }: { api: ApiClient; id: string }) {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => { void api.getUser(id).then((u) => setEmail(u.googleEmail)).catch(() => undefined); }, [api, id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null); setData(null);
    const fetchTab = tab === 'dashboard' ? api.previewDashboard : tab === 'tasks' ? api.previewTasks : api.previewConversations;
    fetchTab(id).then(
      (res) => { if (!cancelled) { setData(res as unknown as Record<string, unknown>); setLoading(false); } },
      (e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
        setError(e instanceof ApiError ? e.message : 'Could not load preview.');
        setLoading(false);
      },
    );
    return () => { cancelled = true; };
  }, [api, id, tab]);

  const base = data as (PreviewBase & Record<string, unknown>) | null;
  return (
    <div className="stack">
      <PageHead title="User preview">
        <button className="button secondary" type="button" onClick={() => navigate(`/users/${encodeURIComponent(id)}`)}>Back to user detail</button>
      </PageHead>
      <div className="banner banner--preview" role="note" aria-label="Read-only preview notice">
        <p>Read-only preview as {email ?? id} — no actions can be taken.</p>
      </div>
      <section className="panel">
        <div className="segmented" role="tablist" aria-label="Preview sections"
          onKeyDown={(e) => {
            const index = TABS.findIndex((t) => t.key === tab);
            let next: number | null = null;
            if (e.key === 'ArrowRight') next = (index + 1) % TABS.length;
            else if (e.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
            else if (e.key === 'Home') next = 0;
            else if (e.key === 'End') next = TABS.length - 1;
            if (next !== null) {
              e.preventDefault();
              setTab(TABS[next]!.key);
              document.getElementById(`preview-tab-${TABS[next]!.key}`)?.focus();
            }
          }}>
          {TABS.map((t) => (
            <button key={t.key} id={`preview-tab-${t.key}`} type="button" role="tab" aria-selected={tab === t.key}
              aria-controls="preview-panel" tabIndex={tab === t.key ? 0 : -1}
              onClick={() => setTab(t.key)}>{t.label}</button>
          ))}
        </div>
        {loading ? <p role="status">Loading preview…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {!loading && !error && base ? (
          <div id="preview-panel" role="tabpanel" aria-labelledby={`preview-tab-${tab}`}>
            <dl className="record">
              <dt>User ID</dt><dd>{String(base.userId ?? id)}</dd>
              {typeof base.openTaskCount === 'number' ? <><dt>Open task count</dt><dd>{base.openTaskCount}</dd></> : null}
            </dl>
            <h2>Roles</h2>
            {base.roles?.length ? <ul>{base.roles.map((r) => <li key={r.id}>{formatRoleLabel(r.role)}{r.workstream ? ` (${r.workstream})` : ''}{r.documentType ? ` — ${r.documentType}` : ''}</li>)}</ul> : <p className="note">No active roles.</p>}
            <h2>Workstreams</h2>
            {base.workstreams?.length ? <ul>{base.workstreams.map((w) => <li key={w}>{w}</li>)}</ul> : <p className="note">No workstreams.</p>}
            {Array.isArray(data?.tasks) ? <><h2>Tasks</h2><KeyedList title="Tasks" items={data.tasks} /></> : null}
            {Array.isArray(data?.conversations) ? <><h2>Conversations</h2><KeyedList title="Conversations" items={data.conversations} /></> : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
