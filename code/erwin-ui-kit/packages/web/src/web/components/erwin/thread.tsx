import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";

interface ThreadProps {
  label: string;
  children: ReactNode;
}

// Conversation thread. It follows new messages only while the reader is at the bottom.
// If they have scrolled up, a Jump to latest button appears instead of moving the page under them.
export function Thread({ label, children }: ThreadProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  function measure() {
    const el = scrollerRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    atBottomRef.current = near;
    setAtBottom(near);
  }

  useEffect(() => {
    const el = scrollerRef.current;
    if (el && atBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [children]);

  function jumpToLatest() {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottomRef.current = true;
    setAtBottom(true);
  }

  return (
    <div className="erwin-thread">
      <div
        ref={scrollerRef}
        className="erwin-thread__scroller"
        role="log"
        aria-label={label}
        // The scroller has no focusable children, so it takes focus to be scrollable by keyboard.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onScroll={measure}
      >
        {children}
      </div>
      {!atBottom && (
        <Button variant="secondary" className="erwin-thread__jump" onClick={jumpToLatest}>
          Jump to latest
        </Button>
      )}
    </div>
  );
}
