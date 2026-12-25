import { queryParam } from '../router';
import { GateFrame } from '../components/chrome';

const ERROR_COPY: Record<string, string> = {
  unprovisioned: 'Your account has not been provisioned yet. Please contact your administrator, then try again.',
  auth_failed: 'Sign-in did not complete. Please try again.',
};

// Erwin Host sign-in, in the same gate card as the access states.
export function SignIn() {
  const error = queryParam('error');
  const message = error ? (ERROR_COPY[error] ?? 'Sign-in did not complete. Please try again.') : null;
  return (
    <GateFrame>
      <div className="stack">
        <p className="note">Erwin Host — host administration</p>
        <h1>Sign in</h1>
        <p className="note">Use your Google account. Access is limited to host administrators.</p>
        {message ? <p role="alert" className="form-error">{message}</p> : null}
        <div>
          <a className="button" href="/auth/google?returnTo=%2Fusers">Sign in with Google</a>
        </div>
      </div>
    </GateFrame>
  );
}
