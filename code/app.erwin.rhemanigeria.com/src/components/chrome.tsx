import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../router';
import { createApiClient, type ApiClient } from '../api/client';
import { closeAllConnections } from '../realtime/events';
import { Avatar } from './Avatar';

export function Wordmark({ reversed = false, size = '1.45rem' }: { reversed?: boolean; size?: string }) {
  return (
    <span className={`wordmark${reversed ? ' wordmark--reversed' : ''}`} style={{ fontSize: size }}>
      Erwin
    </span>
  );
}

function initialsOf(label: string): string {
  const parts = label.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function ShellHeader({ accountLabel, current, tasksUpdated = false, api }: {
  accountLabel?: string;
  current?: 'dashboard' | 'conversations' | 'tasks';
  tasksUpdated?: boolean;
  api?: Pick<ApiClient, 'getMe' | 'logout'>;
}) {
  const [label, setLabel] = useState(accountLabel ?? 'Signed in');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const client = useMemo(() => api ?? createApiClient(), [api]);
  useEffect(() => {
    if (accountLabel !== undefined) return;
    let cancelled = false;
    void client.getMe().then(
      (me) => {
        if (!cancelled) {
          setLabel(me.displayName || me.email);
          setAvatarUrl(me.avatarUrl ?? null);
          setAvatarFailed(false);
        }
      },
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
    <header className="shell-header">
      <a
        className="shell-brand"
        href="/conversations"
        onClick={(e) => { e.preventDefault(); navigate('/conversations'); }}
      >
        <Avatar state="idle" size={38} />
        <span className="shell-brand-copy">
          <Wordmark size="1.35rem" />
          <span className="shell-brand-sub">Vision 2040 · Assistant</span>
        </span>
      </a>
      {current ? <Tabs current={current} tasksUpdated={tasksUpdated} /> : null}
      <div className="shell-account">
        {avatarUrl && !avatarFailed ? (
          <img
            className="shell-avatar shell-avatar--img"
            src={avatarUrl}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span className="shell-avatar" aria-hidden="true">{initialsOf(label)}</span>
        )}
        <span className="account">{label}</span>
        <button className="button secondary shell-signout" type="button" onClick={() => void signOut()}>Sign out</button>
        {signOutError ? <span role="alert" className="shell-signout-error">{signOutError}</span> : null}
      </div>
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
      <ShellHeader current={current} tasksUpdated={tasksUpdated} api={api} />
      <main id="main-content" className="frame" tabIndex={-1}>{children}</main>
    </div>
  );
}
