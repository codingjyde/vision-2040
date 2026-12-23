import { Badge } from "./status-badge";
import { cx } from "./cx";

export interface DecisionCardProps {
  kind: "blocker" | "decision";
  title: string;
  summary: string;
  owner: string;
  due: string;
  headingLevel?: 2 | 3 | 4;
}

const kindLabel = { blocker: "Blocker", decision: "Decision needed" };

// Decision or blocker card. The kind is a text label and a coloured edge, never colour alone.
export function DecisionCard({ kind, title, summary, owner, due, headingLevel = 3 }: DecisionCardProps) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  return (
    <article className={cx("erwin-decision", `erwin-decision--${kind}`)}>
      <div className="erwin-decision__meta">
        <Badge>{kindLabel[kind]}</Badge>
        <span>Owner: {owner}</span>
        <span>Due: {due}</span>
      </div>
      <Heading style={{ margin: 0 }}>{title}</Heading>
      <p style={{ margin: 0 }}>{summary}</p>
    </article>
  );
}
