import { useId, useState, type ReactNode } from "react";
import { cx } from "./cx";

export function ChevronIcon() {
  return (
    <svg className="erwin-accordion__icon" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface CollapsibleProps {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

// A single disclosure. The trigger is a button with aria-expanded and controls the region.
export function Collapsible({ title, children, defaultOpen = false, className }: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={cx("erwin-accordion__item", className)}>
      <h3 style={{ margin: 0, fontSize: "inherit", color: "inherit" }}>
        <button
          type="button"
          className="erwin-accordion__trigger"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          id={`${id}-trigger`}
          onClick={() => setOpen((value) => !value)}
        >
          <span>{title}</span>
          <ChevronIcon />
        </button>
      </h3>
      <section id={`${id}-panel`} aria-labelledby={`${id}-trigger`} hidden={!open} className="erwin-accordion__body">
        {children}
      </section>
    </div>
  );
}

interface AccordionProps {
  items: { id: string; title: string; content: ReactNode; defaultOpen?: boolean }[];
}

// A stack of collapsibles separated by hairlines.
export function Accordion({ items }: AccordionProps) {
  return (
    <div className="erwin-accordion">
      {items.map((item) => (
        <Collapsible key={item.id} title={item.title} defaultOpen={item.defaultOpen}>
          {item.content}
        </Collapsible>
      ))}
    </div>
  );
}
