import type { ReactNode } from "react";
import { cx } from "./cx";

export type RecordStatus = "approved" | "draft" | "blocked";

const defaultLabels: Record<RecordStatus, string> = {
  approved: "Approved",
  draft: "Draft",
  blocked: "Blocked",
};

interface StatusBadgeProps {
  status: RecordStatus;
  label?: string;
  className?: string;
}

// Status is always shown as colour plus a text label, never colour alone.
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  return (
    <span className={cx("erwin-status", `erwin-status--${status}`, className)}>
      {label ?? defaultLabels[status]}
    </span>
  );
}

interface BadgeProps {
  children: ReactNode;
  className?: string;
}

// Neutral tag for categories such as document type or owner group.
export function Badge({ children, className }: BadgeProps) {
  return <span className={cx("erwin-badge", className)}>{children}</span>;
}
