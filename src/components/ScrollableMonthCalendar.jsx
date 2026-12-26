import { useEffect, useMemo, useRef } from "react";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS_BEFORE_AND_AFTER = 36;

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function getMonthCells(month) {
  const firstDay = startOfMonth(month);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(
    firstDay.getFullYear(),
    firstDay.getMonth() + 1,
    0
  ).getDate();

  return Array.from({ length: 42 }, (_, index) => {
    const day = index - startOffset + 1;

    return day > 0 && day <= daysInMonth
      ? new Date(firstDay.getFullYear(), firstDay.getMonth(), day)
      : null;
  });
}

export default function ScrollableMonthCalendar({
  ariaLabel = "Calendar months",
  focusDate,
  isOpen,
  renderDay,
}) {
  const scrollerRef = useRef(null);
  const monthRefs = useRef(new Map());
  const focusMonthKey = focusDate ? monthKey(focusDate) : null;
  const months = useMemo(() => {
    const todayMonth = startOfMonth(new Date());

    return Array.from(
      { length: MONTHS_BEFORE_AND_AFTER * 2 + 1 },
      (_, index) =>
        new Date(
          todayMonth.getFullYear(),
          todayMonth.getMonth() + index - MONTHS_BEFORE_AND_AFTER,
          1
        )
    );
  }, []);

  useEffect(() => {
    if (!isOpen || !focusDate) {
      return;
    }

    const target = monthRefs.current.get(focusMonthKey);

    if (!target) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      if (scrollerRef.current) {
        const scrollerBounds = scrollerRef.current.getBoundingClientRect();
        const targetBounds = target.getBoundingClientRect();

        scrollerRef.current.scrollTop += targetBounds.top - scrollerBounds.top;
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [focusMonthKey, isOpen]);

  return (
    <div
      aria-label={ariaLabel}
      className="scrollable-month-calendar"
      ref={scrollerRef}
    >
      {months.map((month) => {
        const key = monthKey(month);

        return (
          <section
            className="scrollable-month-calendar__month"
            key={key}
            ref={(node) => {
              if (node) {
                monthRefs.current.set(key, node);
              } else {
                monthRefs.current.delete(key);
              }
            }}
          >
            <strong className="scrollable-month-calendar__heading">
              {month.toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
              })}
            </strong>
            <div className="scrollable-month-calendar__grid">
              {WEEKDAYS.map((day) => (
                <div className="scrollable-month-calendar__weekday" key={day}>
                  {day}
                </div>
              ))}
              {getMonthCells(month).map((date, index) => renderDay(date, key, index))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
