import type { RecordStatus } from "./status-badge";
import { formatDate } from "./dates";
import { StatusBadge } from "./status-badge";

export interface TimelineItem {
  id: string;
  date: string;
  title: string;
  description?: string;
  status: RecordStatus;
}

// Timeline of dated events. Dates are ISO strings shown in full, and each item carries a text status.
export function Timeline({ items, label }: { items: TimelineItem[]; label: string }) {
  return (
    <ol className="erwin-timeline" aria-label={label}>
      {items.map((item) => (
        <li key={item.id} className={`erwin-timeline__item erwin-timeline__item--${item.status}`}>
          <time className="erwin-timeline__date" dateTime={item.date}>
            {formatDate(item.date)}
          </time>
          <p style={{ margin: 0, fontWeight: 600 }}>{item.title}</p>
          {item.description && <p style={{ margin: 0 }}>{item.description}</p>}
          <div>
            <StatusBadge status={item.status} />
          </div>
        </li>
      ))}
    </ol>
  );
}
