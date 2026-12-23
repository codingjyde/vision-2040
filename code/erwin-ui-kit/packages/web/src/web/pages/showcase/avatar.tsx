import { Avatar, AvatarIntroCard, Card } from "../../components/erwin";

// Avatar and motion. The avatar is Erwin's likeness, used only in these places.
// State is shown by a ring and a breathing pulse, which stop under prefers-reduced-motion.
export function AvatarSection() {
  return (
    <section id="avatar" className="erwin-section" aria-labelledby="avatar-heading">
      <h2 id="avatar-heading">Avatar and motion</h2>
      <span className="erwin-example-label">Example</span>

      <Card title="Sizes and states" eyebrow="Minimum 32px">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-5)", alignItems: "flex-end" }}>
          <figure style={{ margin: 0, display: "grid", gap: "var(--space-2)", justifyItems: "center" }}>
            <Avatar size={32} />
            <figcaption className="erwin-helper">32px idle</figcaption>
          </figure>
          <figure style={{ margin: 0, display: "grid", gap: "var(--space-2)", justifyItems: "center" }}>
            <Avatar size={48} state="thinking" />
            <figcaption className="erwin-helper">Thinking</figcaption>
          </figure>
          <figure style={{ margin: 0, display: "grid", gap: "var(--space-2)", justifyItems: "center" }}>
            <Avatar size={64} state="streaming" />
            <figcaption className="erwin-helper">Streaming</figcaption>
          </figure>
        </div>
        <p className="erwin-helper">
          The avatar is decorative beside messages. The state is also stated in text in the message byline.
        </p>
      </Card>

      <AvatarIntroCard title="Example: first visit">
        Erwin can help you find decisions, check phase gates and draft reporting notes. Example copy.
      </AvatarIntroCard>

      <Card title="Motion" eyebrow="Reduced motion">
        <p>
          Motion is short (150 to 300ms) and only shows state. With reduced motion on, the avatar pulse,
          the loader dots and smooth scrolling all stop. The state stays visible through the static ring
          and the text labels.
        </p>
      </Card>
    </section>
  );
}
