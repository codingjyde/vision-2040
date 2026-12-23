import type { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

// Empty state: says what is missing and what to do next. Plain English, no decoration.
export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="erwin-empty">
      <p className="erwin-empty__title">{title}</p>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
