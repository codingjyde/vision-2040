interface SkeletonProps {
  lines?: number;
  label?: string;
}

// Loading placeholder. The status region is announced once; the bars are hidden from assistive tech.
export function Skeleton({ lines = 3, label = "Loading content" }: SkeletonProps) {
  return (
    <output className="erwin-skeleton" style={{ width: "100%", display: "grid" }}>
      <span className="visually-hidden">{label}</span>
      <div aria-hidden="true" style={{ display: "grid", gap: "var(--space-2)" }}>
        {Array.from({ length: lines }, (_, index) => (
          <span
            key={index}
            className="erwin-skeleton__bar"
            style={{ width: index === lines - 1 ? "60%" : "100%" }}
          />
        ))}
      </div>
    </output>
  );
}
