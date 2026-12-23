import type { ReactNode } from "react";
import { cx } from "./cx";

interface CardProps {
  title?: string;
  headingLevel?: 2 | 3 | 4;
  eyebrow?: string;
  children: ReactNode;
  className?: string;
}

// Card / panel: white surface with a Line border. Titles are optional.
export function Card({ title, headingLevel = 3, eyebrow, children, className }: CardProps) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  return (
    <section className={cx("erwin-card", className)} style={{ display: "grid", gap: "var(--space-3)" }}>
      {eyebrow && <span className="erwin-example-label">{eyebrow}</span>}
      {title && <Heading style={{ margin: 0 }}>{title}</Heading>}
      {children}
    </section>
  );
}
