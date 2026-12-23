import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "./Icon";

/** A date value is an ISO calendar day ("2026-12-23") or "" for no date. */
type IsoDay = string;

interface DateFieldProps {
  id: string;
  value: IsoDay;
  onChange: (value: IsoDay) => void;
  /** Count "today" in UTC instead of the browser's time zone (for UTC reports). */
  utc?: boolean;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

function parseIso(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]), m = Number(match[2]) - 1, d = Number(match[3]);
  const date = new Date(Date.UTC(y, m, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d ? { y, m, d } : null;
}

/** Shows an ISO day as dd/mm/yyyy. */
export function formatDay(value: IsoDay): string {
  const p = parseIso(value);
  return p ? `${pad(p.d)}/${pad(p.m + 1)}/${p.y}` : "";
}

/** Reads dd/mm/yyyy (also d/m/yyyy, dd-mm-yyyy, dd.mm.yyyy) or yyyy-mm-dd; null when it is not a real day. */
export function parseTypedDay(text: string): IsoDay | null {
  const t = text.trim();
  if (parseIso(t)) return t;
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (!match) return null;
  const iso = toIso(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  return parseIso(iso) ? iso : null;
}

function todayIso(utc: boolean): IsoDay {
  const now = new Date();
  return utc ? toIso(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) : toIso(now.getFullYear(), now.getMonth(), now.getDate());
}

function addDays(value: IsoDay, days: number): IsoDay {
  const p = parseIso(value)!;
  const date = new Date(Date.UTC(p.y, p.m, p.d + days));
  return toIso(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Monday-first 6×7 grid of ISO days for the month that holds `y`/`m`. */
function monthGrid(y: number, m: number): IsoDay[] {
  const first = new Date(Date.UTC(y, m, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(Date.UTC(y, m, 1 - offset + i));
    return toIso(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  });
}

export function DateField({ id, value, onChange, utc = false, disabled = false, ...aria }: DateFieldProps) {
  const [text, setText] = useState(formatDay(value));
  const [open, setOpen] = useState(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const [focusDay, setFocusDay] = useState<IsoDay>(value || todayIso(utc));
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => { setText(formatDay(value)); }, [value]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  useEffect(() => {
    if (open) gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)?.focus();
  }, [open, focusDay]);

  const today = todayIso(utc);
  const shown = parseIso(focusDay) ?? parseIso(today)!;
  const days = monthGrid(shown.y, shown.m);
  const monthLabel = `Tháng ${shown.m + 1}, ${shown.y}`;

  const commitText = () => {
    if (!text.trim()) { if (value) onChange(""); return; }
    const parsed = parseTypedDay(text);
    if (parsed) { if (parsed !== value) onChange(parsed); setText(formatDay(parsed)); }
    else setText(formatDay(value));
  };

  const openPicker = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    setAlignEnd(Boolean(rect && rect.left + 300 > window.innerWidth));
    setFocusDay(value || today);
    setOpen(true);
  };
  const close = () => { setOpen(false); toggleRef.current?.focus(); };
  const pick = (day: IsoDay) => { onChange(day); setOpen(false); toggleRef.current?.focus(); };
  const shiftMonth = (delta: number) => {
    const date = new Date(Date.UTC(shown.y, shown.m + delta, 1));
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    setFocusDay(toIso(date.getUTCFullYear(), date.getUTCMonth(), Math.min(shown.d, last)));
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in moves) { event.preventDefault(); setFocusDay(addDays(focusDay, moves[event.key])); }
    else if (event.key === "PageUp") { event.preventDefault(); shiftMonth(-1); }
    else if (event.key === "PageDown") { event.preventDefault(); shiftMonth(1); }
  };

  return (
    <div className={`date-field${open ? " is-open" : ""}${disabled ? " is-disabled" : ""}`} ref={rootRef}
      onKeyDown={event => { if (event.key === "Escape" && open) { event.stopPropagation(); close(); } }}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        value={text}
        disabled={disabled}
        aria-invalid={aria["aria-invalid"] || undefined}
        aria-describedby={aria["aria-describedby"]}
        onChange={event => setText(event.target.value)}
        onBlur={commitText}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); commitText(); } if (event.key === "ArrowDown" && event.altKey) { event.preventDefault(); openPicker(); } }}
      />
      <button ref={toggleRef} type="button" className="date-field-toggle" disabled={disabled}
        aria-label="Mở lịch chọn ngày" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPicker())}>
        <Icon name="calendar" size={16} />
      </button>
      {open && (
        <div className={`date-picker${alignEnd ? " is-end" : ""}`} role="dialog" aria-modal="false" aria-labelledby={titleId}>
          <div className="date-picker-head">
            <button type="button" className="date-picker-nav" aria-label="Tháng trước" onClick={() => shiftMonth(-1)}>
              <Icon name="chevron" size={15} className="date-picker-prev" />
            </button>
            <strong id={titleId} aria-live="polite">{monthLabel}</strong>
            <button type="button" className="date-picker-nav" aria-label="Tháng sau" onClick={() => shiftMonth(1)}>
              <Icon name="chevron" size={15} />
            </button>
          </div>
          <div className="date-picker-weekdays" aria-hidden="true">{WEEKDAYS.map(d => <span key={d}>{d}</span>)}</div>
          <div className="date-picker-grid" ref={gridRef} role="group" aria-label={monthLabel} onKeyDown={onGridKey}>
            {days.map(day => {
              const p = parseIso(day)!;
              const outside = p.m !== shown.m;
              return (
                <button key={day} type="button" data-day={day}
                  className={["date-picker-day", outside && "is-outside", day === today && "is-today", day === value && "is-selected"].filter(Boolean).join(" ")}
                  tabIndex={day === focusDay ? 0 : -1}
                  aria-pressed={day === value}
                  aria-label={`${formatDay(day)}${day === today ? " (hôm nay)" : ""}`}
                  onClick={() => pick(day)}>
                  {p.d}
                </button>
              );
            })}
          </div>
          <div className="date-picker-foot">
            <button type="button" className="date-picker-link" onClick={() => { onChange(""); setOpen(false); toggleRef.current?.focus(); }}>Xóa</button>
            <button type="button" className="date-picker-link" onClick={() => pick(today)}>Hôm nay</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Reads "9:5", "09:05" or "0905" as a 24-hour time; null when it is not one. */
export function parseTypedTime(text: string): string | null {
  const match = /^(\d{1,2})(?::?(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2] ?? "0");
  return h <= 23 && m <= 59 ? `${pad(h)}:${pad(m)}` : null;
}

interface DateTimeFieldProps extends Omit<DateFieldProps, "value" | "onChange"> {
  /** "2026-12-23T09:30" or "" for no value (the datetime-local format). */
  value: string;
  onChange: (value: string) => void;
}

/** A day from the Vietnamese calendar plus a 24-hour time (hh:mm). */
export function DateTimeField({ id, value, onChange, utc, disabled, ...aria }: DateTimeFieldProps) {
  const [day = "", time = ""] = value ? value.split("T") : [];
  const [timeText, setTimeText] = useState(time.slice(0, 5));
  useEffect(() => { setTimeText(time.slice(0, 5)); }, [time]);

  const commitTime = () => {
    if (!timeText.trim()) { if (day && time !== "00:00") onChange(`${day}T00:00`); setTimeText(day ? "00:00" : ""); return; }
    const parsed = parseTypedTime(timeText);
    if (!parsed) { setTimeText(time.slice(0, 5)); return; }
    setTimeText(parsed);
    if (day && parsed !== time.slice(0, 5)) onChange(`${day}T${parsed}`);
  };

  return (
    <div className="date-time-field">
      <DateField id={id} value={day} utc={utc} disabled={disabled} {...aria}
        onChange={next => onChange(next ? `${next}T${parseTypedTime(timeText) ?? "00:00"}` : "")} />
      <input
        id={`${id}-time`}
        className="date-time-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="hh:mm"
        aria-label="Giờ (24 giờ)"
        value={timeText}
        disabled={disabled || !day}
        aria-invalid={aria["aria-invalid"] || undefined}
        aria-describedby={aria["aria-describedby"]}
        onChange={event => setTimeText(event.target.value)}
        onBlur={commitTime}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); commitTime(); } }}
      />
    </div>
  );
}
