import { ScrollArea } from "../../components/erwin";

const palette = [
  { name: "Erwin Ink", token: "--erwin-ink", value: "#29283F", text: "#FFFFFF" },
  { name: "Rhema Earth", token: "--erwin-earth", value: "#8A604D", text: "#FFFFFF" },
  { name: "Paper Grey", token: "--erwin-paper", value: "#F3F3F1", text: "#29283F" },
  { name: "Clear White", token: "--erwin-white", value: "#FFFFFF", text: "#29283F" },
  { name: "Line", token: "--erwin-line", value: "#D8D7D3", text: "#29283F" },
  { name: "Muted", token: "--erwin-muted", value: "#545363", text: "#FFFFFF" },
];

const typeScale = [
  { label: "3xl · 36px", size: "2.25rem", weight: 700, sample: "Vision 2040 overview" },
  { label: "2xl · 28px", size: "1.75rem", weight: 700, sample: "Phase gate decisions" },
  { label: "xl · 22px", size: "1.375rem", weight: 700, sample: "Reporting cadence" },
  { label: "base · 16px", size: "1rem", weight: 400, sample: "Find the information. Move the work forward." },
  { label: "sm · 14px", size: "0.875rem", weight: 600, sample: "Last updated 3 days ago" },
];

const spacing = [4, 8, 12, 16, 24, 32, 48, 64];

const longList = Array.from({ length: 12 }, (_, i) => `Example document ${i + 1}: programme note`);

const linkStyle = {
  minHeight: 44,
  display: "inline-flex",
  alignItems: "center",
  padding: "var(--space-2) var(--space-4)",
};

// Foundations: colour, type, spacing, focus and scrolling. Brand tokens exactly as approved.
export function FoundationsSection() {
  return (
    <section id="foundations" className="erwin-section" aria-labelledby="foundations-heading">
      <h2 id="foundations-heading">Foundations</h2>
      <span className="erwin-example-label">Brand tokens</span>

      <h3 id="colour-heading">Colour</h3>
      <ul
        aria-labelledby="colour-heading"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
          gap: "var(--space-3)",
          listStyle: "none",
          padding: 0,
          margin: 0,
        }}
      >
        {palette.map((swatch) => (
          <li key={swatch.token} className="erwin-card" style={{ padding: "var(--space-3)" }}>
            <div
              style={{
                background: swatch.value,
                color: swatch.text,
                height: 64,
                borderRadius: "var(--radius-md)",
                display: "flex",
                alignItems: "flex-end",
                padding: "var(--space-2)",
                fontSize: "var(--text-sm)",
                fontWeight: 600,
                border: "1px solid var(--erwin-line)",
              }}
            >
              {swatch.value}
            </div>
            <p style={{ margin: "var(--space-2) 0 0", fontWeight: 600 }}>{swatch.name}</p>
            <code style={{ fontSize: "var(--text-xs)", color: "var(--erwin-muted)" }}>{swatch.token}</code>
          </li>
        ))}
      </ul>

      <h3 id="type-heading">Typography</h3>
      <span className="erwin-example-label">Manrope, with Garamond for the wordmark</span>
      <div className="erwin-card" aria-labelledby="type-heading">
        {typeScale.map((row) => (
          <div key={row.label} style={{ marginBottom: "var(--space-4)" }}>
            <span style={{ fontSize: "var(--text-xs)", color: "var(--erwin-muted)" }}>{row.label}</span>
            <div style={{ fontSize: row.size, fontWeight: row.weight, lineHeight: 1.3 }}>{row.sample}</div>
          </div>
        ))}
      </div>

      <h3 id="spacing-heading">Spacing</h3>
      <div className="erwin-card" style={{ display: "grid", gap: "var(--space-2)" }} aria-labelledby="spacing-heading">
        {spacing.map((px) => (
          <div key={px} style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
            <code style={{ width: 56, fontSize: "var(--text-xs)" }}>{px}px</code>
            <span aria-hidden="true" style={{ display: "block", height: 12, width: px, background: "var(--erwin-earth)" }} />
          </div>
        ))}
      </div>

      <h3 id="focus-heading">Focus and touch targets</h3>
      <p>Tab through these. Each has a visible ring and at least 44px of height.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)" }}>
        <a href="#focus-heading" className="erwin-card" style={linkStyle}>
          Example link
        </a>
        <a href="#scroll-heading" className="erwin-card" style={linkStyle}>
          Example link two
        </a>
      </div>

      <h3 id="scroll-heading">Scroll area</h3>
      <ScrollArea label="Example documents">
        <ul style={{ margin: 0, paddingLeft: "var(--space-5)" }}>
          {longList.map((item) => (
            <li key={item} style={{ minHeight: 44, display: "flex", alignItems: "center" }}>
              {item}
            </li>
          ))}
        </ul>
      </ScrollArea>
    </section>
  );
}
