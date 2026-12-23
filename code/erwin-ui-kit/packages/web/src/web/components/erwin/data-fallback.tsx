import type { ReactNode } from "react";

interface DataFallbackProps {
  summary?: string;
  children: ReactNode;
}

// Every chart has a text alternative. The data sits in a disclosure, closed by default, and is always in the DOM.
export function DataFallback({ summary = "View the data as a table", children }: DataFallbackProps) {
  return (
    <details className="erwin-data-fallback">
      <summary>{summary}</summary>
      <div style={{ marginTop: "var(--space-2)" }}>{children}</div>
    </details>
  );
}
