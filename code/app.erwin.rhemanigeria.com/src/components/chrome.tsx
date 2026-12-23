import { navigate } from '../router';
import { createApiClient } from '../api/client';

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
  { label: 'Dashboard', href: '/dashboard', serverRendered: true },
  { label: 'Conversations', href: '/conversations', serverRendered: false },
  { label: 'Tasks', href: '/tasks', serverRendered: true },
] as const;

export function Tabs({ current }: { current: 'dashboard' | 'conversations' | 'tasks' }) {
  return (
    <nav className="tabs" aria-label="Primary">
      {TABS.map((tab) => {
        const key = tab.label.toLowerCase() as 'dashboard' | 'conversations' | 'tasks';
        const isCurrent = key === current;
        if (tab.serverRendered) {
          // Dashboard and Tasks are server-rendered pages; leave the SPA.
          return (
            <a key={tab.label} href={tab.href} aria-current={isCurrent ? 'page' : undefined}>
              {tab.label}
            </a>
          );
        }
        return (
          <a
            key={tab.label}
            href={tab.href}
            aria-current={isCurrent ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault();
              navigate(tab.href);
            }}
          >
            {tab.label}
          </a>
        );
      })}
    </nav>
  );
}

export function AppShell({ children, current }: { children: React.ReactNode; current: 'dashboard' | 'conversations' | 'tasks' }) {
  return (
    <div>
      <ShellHeader />
      <Tabs current={current} />
      <main className="frame">{children}</main>
    </div>
  );
}
