import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, type ButtonVariant } from "./button";

interface PopoverProps {
  triggerLabel: string;
  triggerVariant?: ButtonVariant;
  children: ReactNode;
}

// Popover: a disclosure panel. Escape and clicks outside close it, and focus returns to the trigger.
export function Popover({ triggerLabel, triggerVariant = "secondary", children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="erwin-popover-wrap">
      <Button
        ref={triggerRef}
        variant={triggerVariant}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen((value) => !value)}
      >
        {triggerLabel}
      </Button>
      <div id={`${id}-panel`} className="erwin-popover" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
