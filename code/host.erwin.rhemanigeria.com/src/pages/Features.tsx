import { useEffect, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type FeatureFlag } from '../api/client';

export function FeaturesPage({ api }: { api: ApiClient }) {
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ flag: FeatureFlag; enabled: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.listFeatures().then(
      (f) => { if (!cancelled) { setFlags(f); setLoading(false); } },
      (e: unknown) => { if (!cancelled) { setError(e instanceof ApiError ? e.message : 'Could not load feature flags.'); setLoading(false); } },
    );
    return () => { cancelled = true; };
  }, [api]);

  async function confirmToggle() {
    if (!pending || !reason.trim()) return;
    setBusy(true); setActionError(null);
    try {
      const updated = await api.setFeature(pending.flag.key, pending.enabled, reason.trim());
      setFlags((prev) => prev.map((f) => (f.key === updated.key ? updated : f)));
      setPending(null); setReason('');
    } catch (e) { setActionError(e instanceof ApiError ? e.message : 'The feature flag could not be changed.'); } finally { setBusy(false); }
  }

  return (
    <div className="stack">
      <div className="page-heading"><h1>Feature flags</h1><p className="note">Changes take effect from the server response only.</p></div>
      <section className="panel">
        {loading ? <p role="status">Loading feature flags…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {actionError ? <p role="alert" className="note">{actionError}</p> : null}
        {!loading && !error && flags.length === 0 ? <p role="status">No feature flags.</p> : null}
        {!loading && !error && flags.length > 0 ? (
          <div className="table-scroll"><table className="goals users-table">
            <thead><tr><th scope="col">Key</th><th scope="col">Description</th><th scope="col">Enabled</th><th scope="col">Updated</th><th scope="col">Updated by</th><th scope="col">Actions</th></tr></thead>
            <tbody>{flags.map((flag) => (
              <tr key={flag.key}><td>{flag.key}</td><td>{flag.description ?? '—'}</td><td>{flag.enabled ? 'Yes' : 'No'}</td>
                <td>{formatDateTime(flag.updatedAt)}</td><td>{flag.updatedByAccountId ?? '—'}</td>
                <td><button className="button secondary" type="button" onClick={() => { setActionError(null); setReason(''); setPending({ flag, enabled: !flag.enabled }); }}>
                  {flag.enabled ? 'Disable' : 'Enable'}</button></td></tr>
            ))}</tbody>
          </table></div>
        ) : null}
        {pending ? (
          <form onSubmit={(e) => { e.preventDefault(); void confirmToggle(); }} className="stack" aria-labelledby="feature-confirm-heading">
            <h2 id="feature-confirm-heading">{pending.enabled ? 'Enable' : 'Disable'} {pending.flag.key}?</h2>
            <div><label htmlFor="feature-reason">Reason (required)</label>
              <textarea id="feature-reason" value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
            <div className="controls">
              <button className="button" type="submit" disabled={busy || !reason.trim()}>{pending.enabled ? 'Enable' : 'Disable'} flag</button>
              <button className="button secondary" type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
