import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./button";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  actions?: ReactNode;
}

// Dialog: a native modal <dialog>. The browser traps focus, closes on Escape and restores focus.
export function Dialog({ open, onClose, title, description, children, actions }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="erwin-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      onClose={onClose}
    >
      <div className="erwin-dialog__inner">
        <div>
          <h2 id={`${id}-title`} style={{ margin: 0 }}>
            {title}
          </h2>
          {description && (
            <p id={`${id}-desc`} className="erwin-helper" style={{ marginTop: "var(--space-2)" }}>
              {description}
            </p>
          )}
        </div>
        {children}
        <div className="erwin-dialog__actions">
          {actions ?? (
            <Button variant="secondary" onClick={() => ref.current?.close()}>
              Close
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}

// Sheet: a bottom sheet on mobile and a right-hand drawer from 768px.
export function Sheet({ open, onClose, title, description, children, actions }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="erwin-sheet"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      onClose={onClose}
    >
      <div className="erwin-sheet__inner" style={{ display: "grid", gap: "var(--space-4)" }}>
        <div>
          <h2 id={`${id}-title`} style={{ margin: 0 }}>
            {title}
          </h2>
          {description && (
            <p id={`${id}-desc`} className="erwin-helper" style={{ marginTop: "var(--space-2)" }}>
              {description}
            </p>
          )}
        </div>
        {children}
        <div className="erwin-dialog__actions">
          {actions ?? (
            <Button variant="secondary" onClick={() => ref.current?.close()}>
              Close
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
