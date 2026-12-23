import type { ReactNode } from "react";
import { cx } from "./cx";

export type CalloutVariant = "info" | "warning" | "error" | "success";

interface CalloutProps {
  variant?: CalloutVariant;
  title: string;
  children?: ReactNode;
  className?: string;
}

// Alerts use a text title and a coloured edge. Errors are announced immediately.
export function Callout({ variant = "info", title, children, className }: CalloutProps) {
  return (
    <div
      className={cx("erwin-callout", `erwin-callout--${variant}`, className)}
      role={variant === "error" ? "alert" : undefined}
    >
      <p className="erwin-callout__title">{title}</p>
      {children && <div>{children}</div>}
    </div>
  );
}
