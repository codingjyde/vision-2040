import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../router';
import { createApiClient, type ApiClient } from '../api/client';
import { closeAllConnections } from '../realtime/events';

export function Wordmark({ reversed = false, size = '2rem' }: { reversed?: boolean; size?: string }) {
  return (
    <span className={`wordmark${reversed ? ' wordmark--reversed' : ''}`} style={{ fontSize: size }}>
      Erwin
    </span>
  );
}

// Ink bar, reversed white wordmark left, account display right. Fetches
// /api/me on load; shows "Signed in" until it resolves, and keeps that
// fallback on non-401 errors. A 401 is handled by the client redirect.
export function ShellHeader({ accountLabel, api }: { accountLabel?: string; api?: Pick<ApiClient, 'getMe' | 'logout'> }) {
  const [label, setLabel] = useState(accountLabel ?? 'Signed in');
  const [signOutError, setSignOutError] = useState('');
  const client = useMemo(() => api ?? createApiClient(), [api]);
  useEffect(() => {
    if (accountLabel !== undefined) return;
    let cancelled = false;
    void client.getMe().then(
      (me) => { if (!cancelled) setLabel(me.displayName || me.email); },
      () => { /* 401 redirects via client; other errors keep fallback */ },
    );
    return () => { cancelled = true; };
  }, [client, accountLabel]);
  async function signOut() {
    try { await client.logout(); } catch (e) { setSignOutError(e instanceof Error ? e.message : 'Sign out failed'); return; }
    closeAllConnections();
    window.location.assign('/');
  }
  return (
    <header className="shell-header erwin-on-ink">
      <Wordmark reversed />
      <span className="account">{label}</span>
      <button className="button secondary" type="button" onClick={() => void signOut()}>Sign out</button>{signOutError ? <span role="alert">{signOutError}</span> : null}
    </header>
  );
}

const TABS = [
  { label: 'Dashboard', href: '/app/dashboard' },
  { label: 'Conversations', href: '/conversations' },
  { label: 'Tasks', href: '/app/tasks' },
] as const;

// Dashboard and Tasks are SPA routes that embed the server-rendered HTML
// in an iframe (see pages/Dashboard.tsx and pages/Tasks.tsx). The Tasks
// badge is a transient "Updated" indicator set by task.* SSE events; the
// iframe itself reloads on those events.
export function Tabs({ current, tasksUpdated = false }: {
  current: 'dashboard' | 'conversations' | 'tasks'; tasksUpdated?: boolean;
}) {
  return (
    <nav className="tabs" aria-label="Primary">
      {TABS.map((tab) => {
        const key = tab.label.toLowerCase() as 'dashboard' | 'conversations' | 'tasks';
        return (
          <a
            key={tab.label}
            href={tab.href}
            aria-current={key === current ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault();
              navigate(tab.href);
            }}
          >
            {tab.label}
            {key === 'tasks' && tasksUpdated ? <span className="tab-badge"> Updated</span> : null}
          </a>
        );
      })}
    </nav>
  );
}

export function AppShell({ children, current, tasksUpdated, api }: {
  children: React.ReactNode; current: 'dashboard' | 'conversations' | 'tasks'; tasksUpdated?: boolean; api?: Pick<ApiClient, 'getMe' | 'logout'>;
}) {
  return (
    <div>
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <ShellHeader api={api} />
      <Tabs current={current} tasksUpdated={tasksUpdated} />
      <main id="main-content" className="frame" tabIndex={-1}>{children}</main>
    </div>
  );
}
