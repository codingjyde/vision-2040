import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { addDays, addMonths, formatMonth, monthGrid, parseISO, toISO } from "./dates";
import { Button } from "./button";

export interface CalendarDeadline {
  date: string;
  label: string;
}

interface MonthCalendarProps {
  // Selected day as an ISO string, or null for none.
  value: string | null;
  onChange: (iso: string) => void;
  deadlines?: CalendarDeadline[];
  today?: Date;
}

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Month calendar grid. One day is in the tab order (roving tabindex). Arrow keys move by day and week,
// Home and End go to the start and end of the week, PageUp and PageDown change month.
export function MonthCalendar({ value, onChange, deadlines = [], today }: MonthCalendarProps) {
  const now = useMemo(() => today ?? new Date(), [today]);
  const todayISO = toISO(now);
  const [focusISO, setFocusISO] = useState<string>(value ?? todayISO);
  const [month, setMonth] = useState<Date>(() => parseISO(value ?? todayISO));
  const [moved, setMoved] = useState(false);
  const buttons = useRef<Map<string, HTMLButtonElement>>(new Map());

  const deadlineMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const item of deadlines) map.set(item.date, [...(map.get(item.date) ?? []), item.label]);
    return map;
  }, [deadlines]);

  const days = monthGrid(month);

  useEffect(() => {
    if (!moved) return;
    buttons.current.get(focusISO)?.focus();
    setMoved(false);
  }, [focusISO, moved]);

  function move(iso: string) {
    const next = parseISO(iso);
    setFocusISO(iso);
    setMoved(true);
    if (next.getMonth() !== month.getMonth() || next.getFullYear() !== month.getFullYear()) {
      setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    const keys: Record<string, Date | null> = {
      ArrowLeft: addDays(date, -1),
      ArrowRight: addDays(date, 1),
      ArrowUp: addDays(date, -7),
      ArrowDown: addDays(date, 7),
      Home: addDays(date, -((date.getDay() + 6) % 7)),
      End: addDays(date, 6 - ((date.getDay() + 6) % 7)),
      PageUp: addMonths(date, -1),
      PageDown: addMonths(date, 1),
    };
    const target = keys[event.key];
    if (!target) return;
    event.preventDefault();
    move(toISO(target));
  }

  return (
    <div className="erwin-calendar">
      <div className="erwin-calendar__header">
        <Button variant="ghost" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
          ‹
        </Button>
        <p aria-live="polite" style={{ margin: 0, fontWeight: 600 }}>
          {formatMonth(month)}
        </p>
        <Button variant="ghost" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
          ›
        </Button>
      </div>
      <table className="erwin-calendar__grid" aria-label={`Calendar, ${formatMonth(month)}`}>
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th key={day} scope="col">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }, (_, week) => (
            <tr key={week}>
              {days.slice(week * 7, week * 7 + 7).map((date) => {
                const iso = toISO(date);
                const labels = deadlineMap.get(iso);
                const selected = value === iso;
                const classes = [
                  "erwin-calendar__day",
                  date.getMonth() !== month.getMonth() && "erwin-calendar__day--outside",
                  iso === todayISO && "erwin-calendar__day--today",
                  selected && "erwin-calendar__day--selected",
                  labels && "erwin-calendar__day--deadline",
                ]
                  .filter(Boolean)
                  .join(" ");
                const name = date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
                const ariaLabel = [name, iso === todayISO ? "today" : null, labels ? `deadline: ${labels.join(", ")}` : null]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <td key={iso}>
                    <button
                      type="button"
                      ref={(node) => {
                        if (node) buttons.current.set(iso, node);
                        else buttons.current.delete(iso);
                      }}
                      className={classes}
                      aria-label={ariaLabel}
                      aria-pressed={selected}
                      aria-current={iso === todayISO ? "date" : undefined}
                      tabIndex={iso === focusISO ? 0 : -1}
                      onFocus={() => setFocusISO(iso)}
                      onClick={() => {
                        setFocusISO(iso);
                        onChange(iso);
                      }}
                      onKeyDown={(event) => onKeyDown(event, date)}
                    >
                      {date.getDate()}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
