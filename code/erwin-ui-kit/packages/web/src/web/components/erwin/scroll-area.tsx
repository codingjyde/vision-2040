import type { ReactNode } from "react";

interface ScrollAreaProps {
  label: string;
  maxHeight?: string;
  children: ReactNode;
}

// A keyboard-focusable scrolling region. It is labelled so screen reader users know what scrolls.
// The region is focusable so keyboard users can scroll it when no child is focusable.
export function ScrollArea({ label, maxHeight = "320px", children }: ScrollAreaProps) {
  return (
    <section
      className="erwin-scroll-area"
      aria-label={label}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      style={{ maxHeight }}
    >
      {children}
    </section>
  );
}
