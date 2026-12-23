interface ProgressBarProps {
  label: string;
  value: number | null;
  max: number;
  target?: number;
  unitLabel?: string;
}

// Progress bar with an optional target marker. An unmeasured value shows "Not measured", never 0.
export function ProgressBar({ label, value, max, target, unitLabel = "" }: ProgressBarProps) {
  if (value === null) {
    return (
      <div style={{ display: "grid", gap: "var(--space-1)" }}>
        <span style={{ fontWeight: 600 }}>{label}</span>
        <span className="erwin-kpi__value--unmeasured">Not measured</span>
      </div>
    );
  }
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const targetPct = target !== undefined ? Math.min(100, (target / max) * 100) : undefined;
  const valueText = `${value.toLocaleString("en-GB")} of ${max.toLocaleString("en-GB")}${unitLabel ? ` ${unitLabel}` : ""}`;
  return (
    <div style={{ display: "grid", gap: "var(--space-1)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "var(--space-3)", flexWrap: "wrap" }}>
        <span id={`${label}-label`} style={{ fontWeight: 600 }}>
          {label}
        </span>
        <span>{valueText}</span>
      </div>
      <div
        className="erwin-progress"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native progress element cannot carry the target marker, so the ARIA role is kept with explicit values
        role="progressbar"
        aria-labelledby={`${label}-label`}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText}
      >
        <div className="erwin-progress__fill" style={{ width: `${pct}%` }} />
        {targetPct !== undefined && (
          <span className="erwin-progress__target" style={{ left: `${targetPct}%` }} aria-hidden="true" />
        )}
      </div>
      {target !== undefined && (
        <span className="erwin-helper">Target: {target.toLocaleString("en-GB")}</span>
      )}
    </div>
  );
}
