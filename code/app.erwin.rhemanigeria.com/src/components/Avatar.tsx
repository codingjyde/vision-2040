export type AvatarState = 'idle' | 'thinking' | 'streaming';

// Idle is the static circular crop (docs/brand/erwin.css). Thinking pulses
// gently; streaming shows animated dots. Animation is disabled under
// prefers-reduced-motion by the global media query in tokens.css.
export function Avatar({ state = 'idle', size = 36 }: { state?: AvatarState; size?: number }) {
  return (
    <span
      className={`avatar avatar--${state}`}
      role="img"
      aria-label={state === 'idle' ? 'Erwin' : `Erwin, ${state}`}
      data-state={state}
      style={{ width: size, height: size, flex: `0 0 ${size}px` }}
    >
      {state === 'streaming' ? (
        <span className="avatar-dots" aria-hidden="true"><span /><span /><span /></span>
      ) : null}
    </span>
  );
}
