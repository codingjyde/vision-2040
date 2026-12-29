import { useEffect, useState } from 'react';

export function initialsOf(label: string): string {
  const parts = label.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function UserAvatar({
  label,
  avatarUrl,
  size = 32,
}: {
  label: string;
  avatarUrl?: string | null;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [avatarUrl]);
  const style = size === 32 ? undefined : { width: size, height: size, fontSize: `${Math.round(size * 0.375)}px` };
  if (avatarUrl && !failed) {
    return (
      <img
        className="shell-avatar shell-avatar--img"
        style={style}
        src={avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="shell-avatar" style={style} aria-hidden="true">
      {initialsOf(label)}
    </span>
  );
}
