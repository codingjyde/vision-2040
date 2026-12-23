import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { ToastContext, type ToastOptions } from "./toast-context";

interface ToastItem extends ToastOptions {
  id: number;
}

// Hosts the toast region. Toasts are announced politely and never time out.
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((options: ToastOptions) => {
    const id = nextId.current;
    nextId.current += 1;
    setItems((current) => [...current, { ...options, id }]);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <section className="erwin-toast-region" aria-label="Notifications" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className="erwin-toast">
            <span>{item.message}</span>
            <span style={{ display: "flex", gap: "var(--space-2)" }}>
              {item.actionLabel && (
                <button
                  type="button"
                  onClick={() => {
                    item.onAction?.();
                    dismiss(item.id);
                  }}
                >
                  {item.actionLabel}
                </button>
              )}
              <button type="button" aria-label={`Dismiss: ${item.message}`} onClick={() => dismiss(item.id)}>
                Dismiss
              </button>
            </span>
          </div>
        ))}
      </section>
    </ToastContext.Provider>
  );
}
