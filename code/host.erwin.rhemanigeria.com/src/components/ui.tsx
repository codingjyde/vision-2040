import { useEffect, useRef, type ReactNode } from 'react';

// Shared layout primitives for Erwin Host. Styling lives in styles/tokens.css.

export function PageHead({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-heading">
      <div className="stack">
        <h1>{title}</h1>
        {note ? <p>{note}</p> : null}
      </div>
      {children ? <div className="controls">{children}</div> : null}
    </div>
  );
}

export function Panel({ id, title, actions, children }: {
  id?: string; title?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="panel" aria-labelledby={title && id ? id : undefined}>
      {title ? (
        <div className="panel-head">
          <h2 id={id}>{title}</h2>
          {actions ? <div className="cluster">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function StatStrip({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="stat-strip">
      {items.map((item) => (
        <div className="stat" key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === 'Active' || status === 'Enabled' ? 'approved'
    : status === 'Suspended' || status === 'Disabled' ? 'blocked'
      : status === 'Invited / Pending' ? 'proposed' : 'neutral';
  return <span className={`status ${tone}`}>{status}</span>;
}

// Modal dialog, or a right-hand drawer when `drawer` is set. Escape and the
// backdrop close it unless `busy`. Focus moves into the dialog on open.
export function Dialog({ titleId, title, onClose, busy = false, drawer = false, children }: {
  titleId: string; title: ReactNode; onClose: () => void; busy?: boolean; drawer?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !busy) onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div className={`overlay${drawer ? ' overlay--drawer' : ''}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className={`dialog${drawer ? ' drawer' : ''}`} role="dialog" aria-modal="true"
        aria-labelledby={titleId} tabIndex={-1}>
        <div className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose} disabled={busy}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
