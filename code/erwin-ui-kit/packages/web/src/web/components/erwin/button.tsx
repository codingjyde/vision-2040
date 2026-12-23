import type { ButtonHTMLAttributes, Ref } from "react";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  loadingLabel?: string;
  ref?: Ref<HTMLButtonElement>;
}

// Buttons are at least 44px tall. Loading shows a spinner and keeps the label for screen readers.
export function Button({
  variant = "primary",
  loading = false,
  loadingLabel = "Loading",
  disabled,
  className,
  children,
  type = "button",
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx("erwin-button", `erwin-button--${variant}`, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="erwin-button__spinner" aria-hidden="true" />}
      {loading ? loadingLabel : children}
    </button>
  );
}
