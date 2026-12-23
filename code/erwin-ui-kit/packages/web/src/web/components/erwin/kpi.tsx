import type { ReactNode } from "react";
import { ProgressBar } from "./progress";

interface KpiCardProps {
  label: string;
  value: number | null;
  unit?: string;
  target?: number;
  maxForBar?: number;
  note: string;
}

// KPI card. A null value is shown as "Not measured". It is never displayed as 0.
export function KpiCard({ label, value, unit, target, maxForBar, note }: KpiCardProps) {
  const formatted = value === null ? null : value.toLocaleString("en-GB");
  return (
    <section className="erwin-kpi" aria-label={label}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      {formatted === null ? (
        <p className="erwin-kpi__value erwin-kpi__value--unmeasured" style={{ margin: 0 }}>
          Not measured
        </p>
      ) : (
        <p className="erwin-kpi__value" style={{ margin: 0 }}>
          {formatted}
          {unit && <span style={{ fontSize: "var(--text-base)", fontWeight: 600 }}> {unit}</span>}
        </p>
      )}
      {target !== undefined && maxForBar !== undefined && (
        <ProgressBar label={`${label} progress`} value={value} max={maxForBar} target={target} unitLabel={unit} />
      )}
      <span className="erwin-helper">{note}</span>
    </section>
  );
}

export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="erwin-kpi-grid">{children}</div>;
}
