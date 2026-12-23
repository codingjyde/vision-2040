import type { RecordStatus } from "./status-badge";

export interface BreakdownSegment {
  label: string;
  count: number;
  // Status segments use the status colours. Other segments use Erwin Ink or Rhema Earth.
  tone: RecordStatus | "ink" | "earth";
}

const toneColour: Record<BreakdownSegment["tone"], string> = {
  approved: "var(--status-approved-text)",
  draft: "var(--status-draft-text)",
  blocked: "var(--status-blocked-text)",
  ink: "var(--erwin-ink)",
  earth: "var(--erwin-earth)",
};

// Stacked bar plus a text legend with counts and shares. The bar is decorative; the legend carries the numbers.
export function StatusBreakdown({ caption, segments }: { caption: string; segments: BreakdownSegment[] }) {
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  const share = (count: number) => (total === 0 ? 0 : Math.round((count / total) * 100));
  return (
    <figure className="erwin-card" style={{ margin: 0, display: "grid", gap: "var(--space-3)" }}>
      <figcaption style={{ fontWeight: 600 }}>{caption}</figcaption>
      <div className="erwin-stack" aria-hidden="true">
        {segments.map((segment) => (
          <span
            key={segment.label}
            className="erwin-stack__segment"
            style={{ width: `${share(segment.count)}%`, background: toneColour[segment.tone] }}
          />
        ))}
      </div>
      <ul className="erwin-breakdown-legend" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {segments.map((segment) => (
          <li key={segment.label} style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
            <span
              aria-hidden="true"
              style={{ width: 12, height: 12, borderRadius: 3, background: toneColour[segment.tone], flexShrink: 0 }}
            />
            <span>
              {segment.label}: <strong>{segment.count}</strong> ({share(segment.count)}%)
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
