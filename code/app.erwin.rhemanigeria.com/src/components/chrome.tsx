import { navigate } from '../router';
import { createApiClient } from '../api/client';
import { closeAllConnections } from '../realtime/events';

export function Wordmark({ reversed = false, size = '2rem' }: { reversed?: boolean; size?: string }) {
  return (
    <span className={`wordmark${reversed ? ' wordmark--reversed' : ''}`} style={{ fontSize: size }}>
      Erwin
    </span>
  );
}

// Ink bar, reversed white wordmark left, account display right. The server
// exposes no /me endpoint, so the shell shows a generic "Signed in" label
// once the /api/conversations probe succeeds; no user data is invented.
export function ShellHeader({ accountLabel = 'Signed in' }: { accountLabel?: string }) {
  async function signOut() {
    closeAllConnections();
    try { await createApiClient().logout(); } catch { /* redirect regardless */ }
    window.location.assign('/');
  }
  return (
    <header className="shell-header erwin-on-ink">
      <Wordmark reversed />
      <span className="account">{accountLabel}</span>
      <button className="button secondary" type="button" onClick={() => void signOut()}>Sign out</button>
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

export function AppShell({ children, current, tasksUpdated }: {
  children: React.ReactNode; current: 'dashboard' | 'conversations' | 'tasks'; tasksUpdated?: boolean;
}) {
  return (
    <div>
      <ShellHeader />
      <Tabs current={current} tasksUpdated={tasksUpdated} />
      <main className="frame">{children}</main>
    </div>
  );
}
