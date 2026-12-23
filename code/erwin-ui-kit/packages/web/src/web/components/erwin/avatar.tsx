import type { CSSProperties, ReactNode } from "react";

export type AvatarState = "idle" | "thinking" | "streaming";

interface AvatarProps {
  size?: number;
  state?: AvatarState;
}

// Erwin avatar: circular crop of erwin.webp. Minimum 32px. The state is shown by a ring and a gentle breath,
// which both stop under prefers-reduced-motion, leaving a static ring as the indicator.
export function Avatar({ size = 36, state = "idle" }: AvatarProps) {
  const px = Math.max(32, size);
  return (
    <span className="erwin-avatar-wrap" data-state={state} style={{ "--avatar-size": `${px}px` } as CSSProperties}>
      <img className="erwin-avatar" src="/erwin.webp" alt="" width={px} height={px} />
    </span>
  );
}

interface AvatarIntroCardProps {
  title: string;
  children: ReactNode;
}

// Full-illustration intro card for empty or first-run states.
export function AvatarIntroCard({ title, children }: AvatarIntroCardProps) {
  return (
    <figure className="erwin-avatar-card" style={{ margin: 0 }}>
      <img src="/erwin.webp" alt="Erwin, the Vision 2040 project assistant" width={1024} height={1024} />
      <figcaption style={{ display: "grid", gap: "var(--space-2)" }}>
        <strong>{title}</strong>
        <span className="erwin-helper">{children}</span>
      </figcaption>
    </figure>
  );
}
