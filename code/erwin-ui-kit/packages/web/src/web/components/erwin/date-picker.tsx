import { useEffect, useId, useRef, useState } from "react";
import { formatDate } from "./dates";
import { Button } from "./button";
import { MonthCalendar, type CalendarDeadline } from "./calendar";

interface DatePickerProps {
  label: string;
  value: string | null;
  onChange: (iso: string) => void;
  deadlines?: CalendarDeadline[];
  helper?: string;
}

// Date picker: a button shows the chosen date in full. It opens a calendar, which closes on selection.
// Focus returns to the button after a choice or Escape.
export function DatePicker({ label, value, onChange, deadlines, helper }: DatePickerProps) {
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
    <div ref={wrapRef} className="erwin-popover-wrap" style={{ display: "grid", gap: "var(--space-1)" }}>
      <span className="erwin-label" id={`${id}-label`}>
        {label}
      </span>
      <Button
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => setOpen((current) => !current)}
      >
        <span id={`${id}-value`}>{value ? formatDate(value) : "Choose a date"}</span>
      </Button>
      {helper && <span className="erwin-helper">{helper}</span>}
      <section id={`${id}-panel`} className="erwin-popover" hidden={!open} aria-label={label}>
        <MonthCalendar
          value={value}
          deadlines={deadlines}
          onChange={(iso) => {
            onChange(iso);
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      </section>
    </div>
  );
}
