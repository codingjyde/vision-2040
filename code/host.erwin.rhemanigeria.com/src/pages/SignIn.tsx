import { queryParam } from '../router';
import { GateFrame } from '../components/chrome';

const ERROR_COPY: Record<string, string> = {
  unprovisioned: 'Your account has not been provisioned yet. Please contact your administrator, then try again.',
  auth_failed: 'Sign-in did not complete. Please try again.',
};

// Erwin Host sign-in, in the same gate card as the access states.
export function SignIn() {
  const error = queryParam('error');
  const rawReturn = queryParam('returnTo');
  const returnTo = rawReturn && rawReturn.startsWith('/') && !rawReturn.startsWith('//') && rawReturn !== '/login' ? rawReturn : '/audit';
  const message = error ? (ERROR_COPY[error] ?? 'Sign-in did not complete. Please try again.') : null;
  return (
    <GateFrame showHeader={false}>
      <div className="signin-layout">
        <div className="stack">
          <h1>Sign in to Erwin DevOps</h1>
          <p className="note">Authenticate with your Google account. Access requires an active <strong>Host Admin</strong> grant.</p>
          {message ? <p role="alert" className="form-error">{message}</p> : null}
        </div>
        <div className="signin-actions">
          <a className="button signin-btn" href={`/auth/google?returnTo=${encodeURIComponent(returnTo)}`}>Continue with Google</a>
          <div className="signin-footer">
            <p className="signin-caption">Restricted to authorised Google accounts.</p>
          </div>
        </div>
      </div>
    </GateFrame>
  );
}
