"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "@/lib/cn";
import { CalendarIcon, ChevronIcon } from "./icons";

const firstDate = "0001-01-01";
const lastDate = "9999-12-31";
const monthLabel = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const dateLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" });
const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Karachi" });
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function dateAt(year: number, month: number, day: number) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function iso(date: Date) {
  if (date.getUTCFullYear() < 1) return firstDate;
  if (date.getUTCFullYear() > 9999) return lastDate;
  return date.toISOString().slice(0, 10);
}

function datesForMonth(date: Date) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const offset = (dateAt(year, month, 1).getUTCDay() + 6) % 7;
  const length = dateAt(year, month + 1, 0).getUTCDate();
  return Array.from({ length: Math.ceil((offset + length) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const day = week * 7 + weekday - offset + 1;
      return day < 1 || day > length ? null : dateAt(year, month, day);
    }),
  );
}

function moveByMonths(date: Date, amount: number) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + amount;
  return dateAt(year, month, Math.min(date.getUTCDate(), dateAt(year, month + 1, 0).getUTCDate()));
}

function positionCalendar(panel: HTMLElement, anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const edge = 8;
  const gap = 6;
  const below = window.innerHeight - rect.bottom - gap - edge;
  const above = rect.top - gap - edge;
  const height = panel.scrollHeight + 2;
  const opensBelow = below >= height || below >= above;
  const available = Math.max(0, opensBelow ? below : above);
  panel.style.maxHeight = `${available}px`;
  panel.style.left = `${Math.max(edge, Math.min(rect.left, document.documentElement.clientWidth - panel.offsetWidth - edge))}px`;
  panel.style.top = `${opensBelow ? rect.bottom + gap : Math.max(edge, rect.top - gap - panel.offsetHeight)}px`;
}

export function DateCalendar({
  input,
  label,
  disabled,
  required,
  minDate,
  maxDate,
  children,
}: {
  input: RefObject<HTMLInputElement | null>;
  label: string;
  disabled?: boolean;
  required?: boolean;
  minDate?: string | number;
  maxDate?: string | number;
  children: ReactNode;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const activeDay = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(false);
  const [cursor, setCursor] = useState<string>();
  const [today, setToday] = useState("");
  const [selected, setSelected] = useState("");
  const min = typeof minDate === "string" && minDate ? minDate : firstDate;
  const max = typeof maxDate === "string" && maxDate ? maxDate : lastDate;
  const open = cursor !== undefined;
  const date = cursor ? new Date(cursor) : null;
  const monthKey = cursor?.slice(0, 7) ?? "";

  useLayoutEffect(() => {
    const popover = panel.current;
    const field = input.current;
    if (!open || !popover || !field) return;
    const place = () => positionCalendar(popover, field);
    const onToggle = () => {
      if (!popover.matches(":popover-open")) setCursor(undefined);
    };
    popover.addEventListener("toggle", onToggle);
    if (!popover.matches(":popover-open")) popover.showPopover();
    place();
    const observer = new ResizeObserver(place);
    for (let anchor: HTMLElement | null = field; anchor; anchor = anchor.parentElement) {
      observer.observe(anchor);
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      popover.removeEventListener("toggle", onToggle);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [input, open]);

  useLayoutEffect(() => {
    if (!cursor || !panel.current || !input.current) return;
    positionCalendar(panel.current, input.current);
    if (focusDay.current) {
      focusDay.current = false;
      activeDay.current?.focus({ preventScroll: true });
    }
  }, [cursor, input]);

  function close(restoreFocus = true) {
    if (panel.current?.matches(":popover-open")) panel.current.hidePopover();
    setCursor(undefined);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }

  function show() {
    const field = input.current;
    if (!field || field.matches(":disabled") || field.readOnly) return;
    if (open) {
      close();
      return;
    }
    if (typeof panel.current?.showPopover !== "function") {
      field.focus();
      field.showPicker?.();
      return;
    }
    const currentDay = localDate.format(new Date());
    const initialDate = field.value || currentDay;
    setToday(currentDay);
    setSelected(field.value);
    focusDay.current = true;
    setCursor(initialDate < min ? min : initialDate > max ? max : initialDate);
  }

  function pick(value: string) {
    const field = input.current;
    if (
      !field ||
      field.matches(":disabled") ||
      field.readOnly ||
      (value && (value < min || value > max))
    )
      return;
    // Use the real input so controlled handlers, native validation, and FormData stay in sync.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    close();
  }

  function move(target: Date, keyboard = false) {
    const next = iso(target);
    const bounded = next < min ? min : next > max ? max : next;
    if (bounded === cursor) return;
    focusDay.current = keyboard;
    setCursor(bounded);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, from: Date) {
    const weekday = (from.getUTCDay() + 6) % 7;
    const days: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekday,
      End: 6 - weekday,
    };
    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      move(moveByMonths(from, (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1)), true);
    } else if (Object.hasOwn(days, event.key)) {
      event.preventDefault();
      move(
        dateAt(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + days[event.key]),
        true,
      );
    }
  }

  return (
    <div
      className="relative min-w-0"
      onKeyDown={(event) => {
        if (event.target === input.current && event.altKey && event.key === "ArrowDown") {
          event.preventDefault();
          show();
        }
      }}
      onBlur={(event) => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          close(false);
      }}
    >
      {children}
      <button
        ref={trigger}
        type="button"
        aria-label={`Open calendar for ${label}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={id}
        disabled={disabled}
        className="absolute inset-y-1 right-1 grid w-9 place-items-center rounded-md text-charcoal-600 transition-colors enabled:hover:bg-mist-100 enabled:hover:text-cobalt-700 focus-visible:outline-2 focus-visible:outline-cobalt-500 disabled:opacity-50"
        onClick={show}
      >
        <CalendarIcon className="size-[18px]" />
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label={`${label} calendar`}
        className="date-calendar fixed inset-auto m-0 w-[316px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-line-soft bg-white px-3 py-2 text-charcoal-900 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        {date && (
          <>
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <p className="text-small font-bold" aria-live="polite">
                {monthLabel.format(date)}
              </p>
              <div className="flex items-center gap-1">
                {[-1, 1].map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    aria-label={direction < 0 ? "Previous month" : "Next month"}
                    disabled={
                      direction < 0 ? monthKey <= min.slice(0, 7) : monthKey >= max.slice(0, 7)
                    }
                    className="grid size-9 place-items-center rounded-md transition-colors enabled:hover:bg-mist-100 focus-visible:outline-2 focus-visible:outline-cobalt-500 disabled:opacity-30"
                    onClick={() => move(moveByMonths(date, direction))}
                  >
                    <ChevronIcon className={cn("size-4", direction < 0 && "rotate-180")} />
                  </button>
                ))}
              </div>
            </div>
            <table
              role="grid"
              aria-label={monthLabel.format(date)}
              className="w-full table-fixed text-center text-small"
            >
              <thead>
                <tr>
                  {weekdays.map((weekday) => (
                    <th
                      key={weekday}
                      scope="col"
                      className="pb-1.5 text-xs font-semibold text-charcoal-600"
                    >
                      <abbr title={weekday} className="no-underline">
                        {weekday.slice(0, 2)}
                      </abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {datesForMonth(date).map((week, index) => (
                  <tr key={index}>
                    {week.map((cell, column) => {
                      if (!cell) return <td key={column} />;
                      const value = iso(cell);
                      const current = value === cursor;
                      return (
                        <td key={column} aria-selected={value === selected} className="p-0.5">
                          <button
                            ref={current ? activeDay : undefined}
                            type="button"
                            tabIndex={current ? 0 : -1}
                            disabled={value < min || value > max}
                            aria-label={dateLabel.format(cell)}
                            aria-current={value === today ? "date" : undefined}
                            className={cn(
                              "mx-auto grid size-8 place-items-center rounded-full tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cobalt-500 disabled:opacity-30",
                              value === selected
                                ? "bg-danger-500 font-semibold text-white"
                                : "enabled:hover:bg-mist-100",
                              value === today &&
                                value !== selected &&
                                "font-semibold ring-1 ring-inset ring-cobalt-300",
                            )}
                            onKeyDown={(event) => navigate(event, cell)}
                            onClick={() => pick(value)}
                          >
                            {cell.getUTCDate()}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2 flex justify-between gap-2 border-t border-line-soft px-1 pt-1">
              <button
                type="button"
                disabled={today < min || today > max}
                className="rounded-md px-2 py-2 text-xs font-semibold text-cobalt-700 enabled:hover:bg-mist-100 focus-visible:outline-2 focus-visible:outline-cobalt-500 disabled:opacity-40"
                onClick={() => pick(today)}
              >
                Today
              </button>
              {selected && !required && (
                <button
                  type="button"
                  className="rounded-md px-2 py-2 text-xs font-semibold text-charcoal-600 hover:bg-mist-100 focus-visible:outline-2 focus-visible:outline-cobalt-500"
                  onClick={() => pick("")}
                >
                  Clear date
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
