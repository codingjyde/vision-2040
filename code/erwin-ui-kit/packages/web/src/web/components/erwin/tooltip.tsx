import { cloneElement, isValidElement, useId, type ReactElement } from "react";

interface TooltipProps {
  label: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
}

// Tooltip: appears on hover and keyboard focus. The trigger is described by the tooltip text.
// It is supplementary only: the trigger must make sense without it.
export function Tooltip({ label, children }: TooltipProps) {
  const id = useId();
  if (!isValidElement(children)) return children;
  return (
    <span className="erwin-tooltip-wrap">
      {cloneElement(children, { "aria-describedby": id })}
      <span role="tooltip" id={id} className="erwin-tooltip">
        {label}
      </span>
    </span>
  );
}
