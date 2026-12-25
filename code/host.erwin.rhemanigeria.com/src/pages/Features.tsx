import { useEffect, useMemo, useState } from 'react';
import { ApiError, formatDateTime, type ApiClient, type FeatureFlag } from '../api/client';
import { Dialog, PageHead } from '../components/ui';
import { redirectToLogin } from '../router';

function isKillSwitch(key: string): boolean {
  return key === 'maintenance_mode' || key === 'conversations_enabled' || key === 'notifications_email';
}

export function FeaturesPage({ api }: { api: ApiClient }) {
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pending, setPending] = useState<{ flag: FeatureFlag; enabled: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.listFeatures().then(
      (f) => {
        if (!cancelled) {
          setFlags(f);
          setSelectedKey((prev) => prev ?? f[0]?.key ?? null);
          setLoading(false);
        }
      },
      (e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
        setError(e instanceof ApiError ? e.message : 'Could not load feature flags.');
        setLoading(false);
      },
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
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { redirectToLogin(); return; }
      setActionError(e instanceof ApiError ? e.message : 'The feature flag could not be changed.');
    } finally { setBusy(false); }
  }

  const enabledCount = flags.filter((f) => f.enabled).length;
  const killCount = flags.filter((f) => isKillSwitch(f.key)).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flags.filter((f) => {
      if (stateFilter === 'enabled' && !f.enabled) return false;
      if (stateFilter === 'disabled' && f.enabled) return false;
      if (!q) return true;
      return f.key.toLowerCase().includes(q) || (f.description ?? '').toLowerCase().includes(q);
    });
  }, [flags, search, stateFilter]);

  const selected = filtered.find((f) => f.key === selectedKey) ?? filtered[0] ?? null;

  return (
    <div className="stack">
      <PageHead
        title="Feature Flags"
        note="Control runtime capabilities and kill switches across the main app. Every toggle requires a logged reason."
      />

      <dl className="stat-strip">
        <div className="stat stat--with-pill">
          <div><dt>Total flags</dt><dd>{flags.length}</dd></div>
          <span className="status neutral">All scopes</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Enabled</dt><dd>{enabledCount}</dd></div>
          <span className="status approved">Live</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Disabled</dt><dd>{flags.length - enabledCount}</dd></div>
          <span className="status neutral">Off</span>
        </div>
        <div className="stat stat--with-pill">
          <div><dt>Kill switches</dt><dd>{killCount}</dd></div>
          <span className="status proposed">Guarded</span>
        </div>
      </dl>

      <form className="audit-filter-bar" onSubmit={(e) => e.preventDefault()}>
        <div className="audit-search-wrap">
          <svg className="audit-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            className="audit-search"
            type="search"
            aria-label="Filter feature flags"
            placeholder="Filter by flag key or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="State"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as typeof stateFilter)}
        >
          <option value="all">All states</option>
          <option value="enabled">Enabled</option>
          <option value="disabled">Disabled</option>
        </select>
      </form>

      {loading ? <p role="status">Loading feature flags…</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {actionError && !pending ? <p role="alert" className="form-error">{actionError}</p> : null}
      {!loading && !error && filtered.length === 0 ? <p role="status" className="note">No feature flags match these filters.</p> : null}

      {!loading && !error && filtered.length > 0 ? (
        <div className="audit-split">
          <div className="panel audit-table-panel">
            <div className="table-scroll">
              <table className="users-table">
                <thead>
                  <tr>
                    <th scope="col">Flag key</th>
                    <th scope="col" className="col-tight">Scope</th>
                    <th scope="col" className="col-tight">Updated</th>
                    <th scope="col" className="col-tight numeric">State</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((flag) => (
                    <tr
                      key={flag.key}
                      className={selected?.key === flag.key ? 'is-selected' : undefined}
                      onClick={() => setSelectedKey(flag.key)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <div className="flag-cell">
                          <span className="flag-key">{flag.key}</span>
                          {flag.description ? <span className="note flag-desc">{flag.description}</span> : null}
                        </div>
                      </td>
                      <td className="col-tight">
                        <span className={`status ${isKillSwitch(flag.key) ? 'proposed' : 'neutral'} mono-badge`}>
                          {isKillSwitch(flag.key) ? 'Kill switch' : 'Main App'}
                        </span>
                      </td>
                      <td className="col-tight mono-cell">{formatDateTime(flag.updatedAt)}</td>
                      <td className="col-tight numeric" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={flag.enabled}
                          aria-label={`${flag.enabled ? 'Disable' : 'Enable'} ${flag.key}`}
                          className={`flag-switch${flag.enabled ? ' is-on' : ''}`}
                          onClick={() => { setActionError(null); setReason(''); setPending({ flag, enabled: !flag.enabled }); }}
                        >
                          <span className="flag-switch-thumb" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selected ? (
            <aside className="panel flag-inspector" aria-label="Selected feature flag">
              <div className="stack">
                <div>
                  <p className="note">Selected flag</p>
                  <h2 className="flag-key flag-inspector-key">{selected.key}</h2>
                </div>
                <p className="note">{selected.description ?? 'No description provided.'}</p>
                <dl className="record">
                  <dt>Status</dt>
                  <dd><span className={`status ${selected.enabled ? 'approved' : 'neutral'}`}>{selected.enabled ? 'Enabled' : 'Disabled'}</span></dd>
                  <dt>Updated</dt>
                  <dd className="mono-cell">{formatDateTime(selected.updatedAt)}</dd>
                  <dt>Updated by</dt>
                  <dd className="mono-cell">{selected.updatedByAccountId ?? '—'}</dd>
                </dl>
                <div className="flag-security-note">
                  Security controls (authentication, CSRF, access policy enforcement, and audit logging) cannot be toggled off.
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      ) : null}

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
