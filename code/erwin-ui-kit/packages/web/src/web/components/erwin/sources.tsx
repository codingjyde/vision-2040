import type { RecordStatus } from "./status-badge";
import { StatusBadge } from "./status-badge";

export interface SourceItem {
  id: string;
  title: string;
  status: RecordStatus;
  version: string;
  href: string;
}

// Inline marker that points to a source in the list below. It is a 44px target.
export function CitationMarker({ n, source }: { n: number; source: SourceItem }) {
  return (
    <a href={`#${source.id}`} className="erwin-citation__ref">
      [{n}]
    </a>
  );
}

interface SourcesProps {
  items: SourceItem[];
  heading?: string;
}

// Sources list: title, status, version and a link. Status is text, not colour alone.
export function Sources({ items, heading = "Sources" }: SourcesProps) {
  return (
    <section aria-labelledby="sources-heading" style={{ display: "grid", gap: "var(--space-2)" }}>
      <h3 id="sources-heading" style={{ fontSize: "var(--text-base)", margin: 0 }}>
        {heading}
      </h3>
      <ol className="erwin-citations" style={{ listStyle: "none" }}>
        {items.map((item, index) => (
          <li key={item.id} id={item.id} className="erwin-citation">
            <span className="erwin-citation__title">
              {index + 1}. {item.title}
            </span>
            <span className="erwin-citation__meta">
              <StatusBadge status={item.status} />
              <span>Version {item.version}</span>
              <a href={item.href} className="erwin-citation__ref">
                Open document
              </a>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
