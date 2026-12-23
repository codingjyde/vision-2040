import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Button } from "./button";
import { cx } from "./cx";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

interface DropdownMenuProps {
  triggerLabel: string;
  items: MenuItem[];
}

// Dropdown menu: arrow keys move between items, Escape closes, and focus returns to the trigger.
export function DropdownMenu({ triggerLabel, items }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();

  useEffect(() => {
    if (open) itemRefs.current[0]?.focus();
    // Focus moves to the active item only when the menu opens.
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  // Focus leaving the wrapper closes the menu. Escape handling lives in
  // onKeyDown and returns focus to the trigger.
  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }

  function move(next: number) {
    const count = items.length;
    const index = (next + count) % count;
    setActive(index);
    itemRefs.current[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(active + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(active - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      move(0);
    } else if (event.key === "End") {
      event.preventDefault();
      move(items.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  return (
    <div ref={wrapRef} className="erwin-popover-wrap" onBlur={onBlur}>
      <Button
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={() => {
          setActive(0);
          setOpen((value) => !value);
        }}
      >
        {triggerLabel}
      </Button>
      {open && (
        <ul id={`${id}-menu`} role="menu" aria-label={triggerLabel} className="erwin-menu" onKeyDown={onKeyDown}>
          {items.map((item, index) => (
            <li key={item.label} role="none">
              <button
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                type="button"
                role="menuitem"
                tabIndex={index === active ? 0 : -1}
                className={cx("erwin-menu__item", item.destructive && "erwin-menu__item--destructive")}
                onClick={() => {
                  item.onSelect();
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
