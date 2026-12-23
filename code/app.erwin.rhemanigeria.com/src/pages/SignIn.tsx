import { queryParam } from '../router';
import { Wordmark } from '../components/chrome';

const ERROR_COPY: Record<string, string> = {
  unprovisioned: 'Your account has not been provisioned yet. Please contact your administrator, then try again.',
  auth_failed: 'Sign-in did not complete. Please try again.',
};

export function SignIn() {
  const error = queryParam('error');
  const message = error ? (ERROR_COPY[error] ?? 'Sign-in did not complete. Please try again.') : null;
  return (
    <main className="intro">
      <div className="intro-card">
        <div className="intro-art">
          <img src="/erwin.webp" alt="Erwin" />
        </div>
        <div className="intro-content">
          <h1><Wordmark size="clamp(3.4rem, 7vw, 5rem)" /></h1>
          <p className="descriptor">Your Vision 2040 project assistant</p>
          <p className="tagline">Find the information. Move the work forward.</p>
          {message ? (
            <p role="alert" className="note">{message}</p>
          ) : null}
          <p>
            <a className="button" href="/auth/google?returnTo=%2Fconversations">Sign in with Google</a>
          </p>
        </div>
      </div>
    </main>
  );
}
