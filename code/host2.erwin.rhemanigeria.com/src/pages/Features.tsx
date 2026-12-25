import { useEffect, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type FeatureFlag } from '../api/client';
import { Dialog, PageHead, Panel, StatStrip } from '../components/ui';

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

  const enabledCount = flags.filter((f) => f.enabled).length;
  return (
    <div className="stack">
      <PageHead title="Feature flags" note="Changes take effect from the server response only." />
      <StatStrip items={[
        { label: 'Flags on this page', value: flags.length },
        { label: 'Enabled', value: enabledCount },
        { label: 'Disabled', value: flags.length - enabledCount },
      ]} />
      <Panel id="flags-heading" title="All flags">
        {loading ? <p role="status">Loading feature flags…</p> : null}
        {error ? <p role="alert" className="form-error">{error}</p> : null}
        {actionError && !pending ? <p role="alert" className="form-error">{actionError}</p> : null}
        {!loading && !error && flags.length === 0 ? <p role="status" className="note">No feature flags.</p> : null}
        {!loading && !error && flags.length > 0 ? (
          <div className="table-scroll"><table className="users-table">
            <thead><tr><th scope="col">Key</th><th scope="col">Description</th><th scope="col">Enabled</th><th scope="col">Updated</th><th scope="col">Updated by</th><th scope="col">Actions</th></tr></thead>
            <tbody>{flags.map((flag) => (
              <tr key={flag.key}><th scope="row"><span className="flag-key">{flag.key}</span></th><td>{flag.description ?? '—'}</td>
                <td><span className={`status ${flag.enabled ? 'approved' : 'neutral'}`}>{flag.enabled ? 'Yes' : 'No'}</span></td>
                <td>{formatDateTime(flag.updatedAt)}</td><td className="mono-cell">{flag.updatedByAccountId ?? '—'}</td>
                <td className="row-actions"><button className="button secondary small" type="button" onClick={() => { setActionError(null); setReason(''); setPending({ flag, enabled: !flag.enabled }); }}>
                  {flag.enabled ? 'Disable' : 'Enable'}</button></td></tr>
            ))}</tbody>
          </table></div>
        ) : null}
      </Panel>
      {pending ? (
        <Dialog titleId="feature-confirm-heading" title={`${pending.enabled ? 'Enable' : 'Disable'} ${pending.flag.key}?`} busy={busy} onClose={() => setPending(null)}>
          <form onSubmit={(e) => { e.preventDefault(); void confirmToggle(); }} className="stack">
            <div><label htmlFor="feature-reason">Reason (required)</label>
              <textarea id="feature-reason" value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
            {actionError ? <p role="alert" className="form-error">{actionError}</p> : null}
            <div className="form-actions">
              <button className="button" type="submit" disabled={busy || !reason.trim()}>{pending.enabled ? 'Enable' : 'Disable'} flag</button>
              <button className="button secondary" type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}
