import { Button } from "./button";
import { cx } from "./cx";
import { StatusBadge, type RecordStatus } from "./status-badge";

export interface TaskRowProps {
  title: string;
  owner: string;
  due: string;
  status: RecordStatus;
  onApprove?: () => void;
  onEdit?: () => void;
}

// Task row. Drafts are dashed and show Approve and Edit. Approved and blocked rows are read-only here.
export function TaskRow({ title, owner, due, status, onApprove, onEdit }: TaskRowProps) {
  const draft = status === "draft";
  return (
    <article className={cx("erwin-task-row", draft && "erwin-task-row--draft")}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center", justifyContent: "space-between" }}>
        <h3 style={{ margin: 0, fontSize: "var(--text-base)" }}>{title}</h3>
        <StatusBadge status={status} />
      </div>
      <div className="erwin-task-row__meta">
        <span>Owner: {owner}</span>
        <span>Due: {due}</span>
      </div>
      {draft && (
        <div className="erwin-task-row__actions">
          <Button variant="primary" onClick={onApprove}>
            Approve<span className="visually-hidden">: {title}</span>
          </Button>
          <Button variant="secondary" onClick={onEdit}>
            Edit<span className="visually-hidden">: {title}</span>
          </Button>
        </div>
      )}
    </article>
  );
}
