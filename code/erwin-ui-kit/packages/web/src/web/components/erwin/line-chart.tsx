import { DataFallback } from "./data-fallback";

export interface LinePoint {
  label: string;
  value: number | null;
}

interface LineChartProps {
  caption: string;
  points: LinePoint[];
  max: number;
  unit?: string;
}

const WIDTH = 600;
const HEIGHT = 240;
const PAD = 16;

// Line chart. The drawing is decorative. Each point is a focusable button with its value as the label.
// The data table below carries the full series, so the chart is never the only source.
export function LineChart({ caption, points, max, unit }: LineChartProps) {
  const step = points.length > 1 ? (WIDTH - PAD * 2) / (points.length - 1) : 0;
  const placed = points.map((point, index) => {
    const x = PAD + index * step;
    const y = point.value === null ? null : HEIGHT - PAD - (Math.min(max, Math.max(0, point.value)) / max) * (HEIGHT - PAD * 2);
    return { ...point, x, y };
  });
  const drawn = placed.filter((p) => p.y !== null).map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <figure className="erwin-chart">
      <figcaption style={{ fontWeight: 600 }}>{caption}</figcaption>
      <div style={{ position: "relative", width: "100%", aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
        <svg className="erwin-line-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, height: "100%" }}>
          <line x1={PAD} x2={WIDTH - PAD} y1={HEIGHT - PAD} y2={HEIGHT - PAD} stroke="var(--erwin-muted)" strokeWidth="1" />
          {drawn && <polyline points={drawn} fill="none" stroke="var(--erwin-ink)" strokeWidth="3" strokeLinejoin="round" />}
        </svg>
        {placed.map((point) =>
          point.y === null ? null : (
            <button
              key={point.label}
              type="button"
              className="erwin-line-chart__point"
              aria-label={`${point.label}: ${point.value}${unit ? ` ${unit}` : ""}`}
              style={{
                position: "absolute",
                left: `${(point.x / WIDTH) * 100}%`,
                top: `${(point.y / HEIGHT) * 100}%`,
                transform: "translate(-50%, -50%)",
                width: 44,
                height: 44,
                background: "transparent",
                border: 0,
                padding: 0,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: "block",
                  width: 12,
                  height: 12,
                  margin: "16px auto",
                  borderRadius: "50%",
                  background: "var(--erwin-earth)",
                  border: "2px solid var(--erwin-white)",
                }}
              />
            </button>
          ),
        )}
      </div>
      <ul className="erwin-chart__axis" aria-hidden="true">
        {points.map((point) => (
          <li key={point.label}>{point.label}</li>
        ))}
      </ul>
      <DataFallback>
        <table className="erwin-table">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col" className="is-numeric">Value</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.label}>
                <th scope="row">{point.label}</th>
                <td className="is-numeric">
                  {point.value === null ? "Not measured" : `${point.value.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataFallback>
    </figure>
  );
}
