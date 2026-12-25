import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { navigate } from '../router';
import { createApiClient, type ApiClient } from '../api/client';

export function Wordmark({ reversed = false, size }: { reversed?: boolean; size?: string }) {
  return (
    <span className={`wordmark${reversed ? ' wordmark--reversed' : ''}`} style={size ? { fontSize: size } : undefined}>
      Erwin
    </span>
  );
}

// Ink header. Identity comes from GET /api/me (displayName || email);
// shows "Signed in" only while loading.
function initialsOf(label: string): string {
  const parts = label.trim().split(/[\s.@]+/).filter(Boolean);
  if (parts.length === 0) return 'HA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function ShellHeader({ api }: { api?: Pick<ApiClient, 'getMe' | 'logout'> }) {
  const [label, setLabel] = useState('Signed in');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const client = useMemo(() => api ?? createApiClient(), [api]);
  useEffect(() => {
    let cancelled = false;
    void client.getMe().then(
      (me) => {
        if (!cancelled) {
          setLabel(me.displayName || me.email);
          setAvatarUrl(me.avatarUrl ?? null);
          setAvatarFailed(false);
        }
      },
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
      <span className="brand">
        <Wordmark reversed />
        <span className="pill">DEVOPS</span>
        <span className="brand-divider" aria-hidden="true">|</span>
        <span className="brand-host">host.erwin.rhemanigeria.com</span>
      </span>
      <span className="header-account">
        {avatarUrl && !avatarFailed ? (
          <img
            className="account-avatar account-avatar--img"
            src={avatarUrl}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span className="account-avatar" aria-hidden="true">{initialsOf(label)}</span>
        )}
        <span className="account-meta">
          <span className="header-identity">{label}</span>
          <span className="account-role">Host Admin</span>
        </span>
        <button className="button ghost-light small" type="button" onClick={() => void signOut()}>Sign out</button>
      </span>
      {signOutError ? <span role="alert" className="header-error">{signOutError}</span> : null}
    </header>
  );
}

const TABS = [
  { label: 'Audit Log', href: '/audit' },
  { label: 'Errors', href: '/errors' },
  { label: 'Features', href: '/features' },
  { label: 'Users', href: '/users' },
] as const;

export type HostTab = (typeof TABS)[number]['label'];

export function Tabs({ current }: { current: HostTab }) {
  return (
    <div className="tabs-bar">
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
        <a
          className="tabs-external"
          href="http://127.0.0.1:20402/"
          target="_blank"
          rel="noreferrer"
        >
          Main app
        </a>
      </nav>
    </div>
  );
}

export function HostShell({ children, current, api }: {
  children: ReactNode; current: HostTab; api?: Pick<ApiClient, 'getMe' | 'logout'>;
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

// Centred card used by sign-in and the access-gate states: Ink art panel
// with the Erwin avatar, and the content on white.
export function GateFrame({ children, showHeader = true }: { children: ReactNode; showHeader?: boolean }) {
  return (
    <>
      {showHeader ? (
        <header className="shell-header erwin-on-ink">
          <span className="brand">
            <Wordmark reversed />
            <span className="pill">DEVOPS</span>
            <span className="brand-divider" aria-hidden="true">|</span>
            <span className="brand-host">host.erwin.rhemanigeria.com</span>
          </span>
        </header>
      ) : null}
      <main className="gate-main">
        <div className="gate-card">
          <div className="gate-art">
            <img src="/erwin.webp" alt="Erwin" className="gate-avatar" />
            <span className="gate-brand-row">
              <Wordmark reversed size="1.75rem" />
              <span className="pill">DEVOPS</span>
            </span>
          </div>
          <div className="gate-body">
            <div className="gate-panel">{children}</div>
          </div>
        </div>
      </main>
    </>
  );
}
