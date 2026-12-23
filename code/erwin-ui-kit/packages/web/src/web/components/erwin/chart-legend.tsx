export interface LegendItem {
  label: string;
  color: string;
}

// Legend for charts. Each swatch is paired with its text label, so colour is never the only cue.
export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="erwin-legend" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label}>
          <span className="erwin-legend__swatch" style={{ background: item.color }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
