import { useEffect, useMemo, useState } from 'react';
import { createApiClient, ApiError, type ApiClient } from './api/client';
import { useRoute } from './router';
import { HostShell, type HostTab } from './components/chrome';
import { SignIn } from './pages/SignIn';
import { UsersPage } from './pages/Users';
import { UserDetailPage } from './pages/UserDetail';
import { PreviewPage } from './pages/Preview';
import { ErrorsPage } from './pages/Errors';
import { FeaturesPage } from './pages/Features';
import { AuditLogPage } from './pages/AuditLog';

// Access gate: probe /api/host/users on shell load.
// 401 -> sign-in screen (not signed in); 403 -> access denied (signed in,
// not a host admin — never redirect to sign-in); 404 -> Host Admin is
// disabled (routes not registered when HOST_ADMIN_ENABLED=false).
type GateState = 'checking' | 'ok' | 'sign-in' | 'forbidden' | 'disabled' | 'error';

export function AccessGate({ api, children }: { api: ApiClient; children: React.ReactNode }) {
  const [gate, setGate] = useState<GateState>('checking');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.listUsers({ limit: 1 }).then(
      () => { if (!cancelled) setGate('ok'); },
      (e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.category === 'unauthenticated') setGate('sign-in');
        else if (e instanceof ApiError && e.category === 'forbidden') setGate('forbidden');
        else if (e instanceof ApiError && e.category === 'not_found') setGate('disabled');
        else { setGate('error'); setError(e instanceof ApiError ? e.message : 'Could not check access.'); }
      },
    );
    return () => { cancelled = true; };
  }, [api]);

  const brandedFrame = (content: ReactNode) => (
    <>
      <header className="shell-header wordmark-band">
        <span className="wordmark">Erwin Host</span>
      </header>
      <main className="frame">{content}</main>
    </>
  );

  if (gate === 'checking') return brandedFrame(<p role="status">Checking access…</p>);
  if (gate === 'sign-in') return <SignIn />;
  if (gate === 'forbidden') return brandedFrame(
    <section className="panel" role="alert">
      <h1>Host admin required</h1>
      <p>You are signed in, but your account does not have host admin access.</p>
    </section>
  );
  if (gate === 'disabled') return brandedFrame(
    <section className="panel">
      <h1>Host Admin is disabled</h1>
      <p>Host administration is not enabled on this server. Set HOST_ADMIN_ENABLED=true and restart the server.</p>
    </section>
  );
  if (gate === 'error') return brandedFrame(
    <section className="panel" role="alert">
      <h1>Access check failed</h1><p>{error}</p>
    </section>
  );
  return <>{children}</>;
}

const TAB_BY_ROUTE: Record<string, HostTab> = {
  users: 'Users', 'user-detail': 'Users', 'user-preview': 'Users', errors: 'Errors', features: 'Features', audit: 'Audit Log',
};

export function App({ api }: { api?: ApiClient }) {
  const client = useMemo(() => api ?? createApiClient(), [api]);
  const { route } = useRoute();
  if (route.name === 'sign-in') return <SignIn />;
  return (
    <AccessGate api={client}>
      <HostShell current={TAB_BY_ROUTE[route.name] ?? 'Users'} api={client}>
        {route.name === 'users' && <UsersPage api={client} />}
        {route.name === 'user-detail' && <UserDetailPage api={client} id={route.id} />}
        {route.name === 'user-preview' && <PreviewPage api={client} id={route.id} />}
        {route.name === 'errors' && <ErrorsPage api={client} />}
        {route.name === 'features' && <FeaturesPage api={client} />}
        {route.name === 'audit' && <AuditLogPage api={client} />}
      </HostShell>
    </AccessGate>
  );
}
