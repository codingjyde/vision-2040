export type AvatarState = 'idle' | 'thinking' | 'streaming';

// Chunk 1 renders the idle state only (circular crop of erwin.webp, as in
// docs/brand/erwin.css). `thinking` and `streaming` are defined now so
// callers can pass them; their animation lands in chunk 2 and is disabled
// under prefers-reduced-motion.
export function Avatar({ state = 'idle', size = 36 }: { state?: AvatarState; size?: number }) {
  void state;
  return <span className="avatar" role="img" aria-label="Erwin" style={{ width: size, height: size, flex: `0 0 ${size}px` }} />;
}
