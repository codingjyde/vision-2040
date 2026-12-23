import { DataFallback } from "./data-fallback";

export interface BarDatum {
  label: string;
  value: number | null;
  tone?: "ink" | "earth";
}

interface BarChartProps {
  caption: string;
  items: BarDatum[];
  max: number;
  unit?: string;
}

function format(value: number, unit?: string): string {
  return `${value.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
}

// Bar chart. Each bar is a focusable button with a text label. The table below repeats every value.
export function BarChart({ caption, items, max, unit }: BarChartProps) {
  return (
    <figure className="erwin-chart">
      <figcaption style={{ fontWeight: 600 }}>{caption}</figcaption>
      <ul className="erwin-chart__bars" aria-label={`${caption}, bars`}>
        {items.map((item) => {
          const pct = item.value === null ? 0 : Math.min(100, Math.max(0, (item.value / max) * 100));
          return (
            <li key={item.label} className="erwin-chart__bar-item">
              {item.value === null ? (
                <span className="erwin-chart__value" style={{ bottom: 4, position: "absolute" }}>
                  Not measured
                </span>
              ) : (
                <>
                  <span className="erwin-chart__value" style={{ bottom: `calc(${pct}% + 4px)` }} aria-hidden="true">
                    {format(item.value, unit)}
                  </span>
                  <button
                    type="button"
                    className={`erwin-chart__bar${item.tone === "earth" ? " erwin-chart__bar--earth" : ""}`}
                    style={{ height: `${pct}%` }}
                    aria-label={`${item.label}: ${format(item.value, unit)}`}
                  />
                  <span
                    className="erwin-chart__tip"
                    aria-hidden="true"
                    style={{ bottom: `calc(${pct}% + 28px)` }}
                  >
                    {item.label}: {format(item.value, unit)}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <ul className="erwin-chart__axis" aria-hidden="true">
        {items.map((item) => (
          <li key={item.label}>{item.label}</li>
        ))}
      </ul>
      <DataFallback>
        <table className="erwin-table">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col" className="is-numeric">Value</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.label}>
                <th scope="row">{item.label}</th>
                <td className="is-numeric">{item.value === null ? "Not measured" : format(item.value, unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataFallback>
    </figure>
  );
}
