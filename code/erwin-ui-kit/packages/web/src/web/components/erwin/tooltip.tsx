import { cloneElement, isValidElement, useId, useState, type KeyboardEvent, type ReactElement } from "react";

interface TooltipProps {
  label: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
}

// Tooltip: appears on hover and keyboard focus, hides on Escape or when
// focus leaves the trigger. Supplementary only: the trigger must make
// sense without it.
export function Tooltip({ label, children }: TooltipProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  if (!isValidElement(children)) return children;
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") setVisible(false);
  }
  return (
    <span
      className="erwin-tooltip-wrap"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setVisible(false);
      }}
      onKeyDown={onKeyDown}
    >
      {cloneElement(children, { "aria-describedby": visible ? id : undefined })}
      {visible && (
        <span role="tooltip" id={id} className="erwin-tooltip">
          {label}
        </span>
      )}
    </span>
  );
}
