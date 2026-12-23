import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../router';
import { createApiClient, type ApiClient } from '../api/client';

export function Wordmark({ reversed = false, size = '2rem' }: { reversed?: boolean; size?: string }) {
  return (
    <span className={`wordmark${reversed ? ' wordmark--reversed' : ''}`} style={{ fontSize: size }}>
      Erwin
    </span>
  );
}

// Ink bar labelled "Erwin Host", distinct from the main app. Identity
// comes from GET /api/me (displayName || email, right-aligned); shows
// "Signed in" only while loading.
export function ShellHeader({ api }: { api?: Pick<ApiClient, 'getMe' | 'logout'> }) {
  const [label, setLabel] = useState('Signed in');
  const [signOutError, setSignOutError] = useState('');
  const client = useMemo(() => api ?? createApiClient(), [api]);
  useEffect(() => {
    let cancelled = false;
    void client.getMe().then(
      (me) => { if (!cancelled) setLabel(me.displayName || me.email); },
      () => { /* keep fallback; access gate handles auth state */ },
    );
    return () => { cancelled = true; };
  }, [client]);
  async function signOut() {
    try { await client.logout(); } catch (e) { setSignOutError(e instanceof Error ? e.message : 'Sign out failed'); return; }
    window.location.assign('/login');
  }
  return (
    <header className="shell-header erwin-on-ink">
      <span className="host-brand">
        <Wordmark reversed />
        <span className="host-label">Host</span>
      </span>
      <span className="account">{label}</span>
      <button className="button secondary" type="button" onClick={() => void signOut()}>Sign out</button>{signOutError ? <span role="alert">{signOutError}</span> : null}
    </header>
  );
}

const TABS = [
  { label: 'Users', href: '/users' },
  { label: 'Errors', href: '/errors' },
  { label: 'Features', href: '/features' },
  { label: 'Audit Log', href: '/audit' },
] as const;

export type HostTab = (typeof TABS)[number]['label'];

export function Tabs({ current }: { current: HostTab }) {
  return (
    <nav className="tabs" aria-label="Primary">
      {TABS.map((tab) => (
        <a
          key={tab.label}
          href={tab.href}
          aria-current={tab.label === current ? 'page' : undefined}
          onClick={(event) => { event.preventDefault(); navigate(tab.href); }}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  );
}

export function HostShell({ children, current, api }: {
  children: React.ReactNode; current: HostTab; api?: Pick<ApiClient, 'getMe' | 'logout'>;
}) {
  return (
    <div>
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <ShellHeader api={api} />
      <Tabs current={current} />
      <main id="main-content" className="frame" tabIndex={-1}>{children}</main>
    </div>
  );
}
