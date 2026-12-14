"use client";

import { useState, useRef, useEffect, useCallback, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  Check,
  X,
} from "lucide-react";

export type DateTimePickerMode = "date" | "datetime" | "time";
export type DateTimeValueFormat = "date" | "datetime" | "iso" | "time";

interface CustomDateTimePickerProps {
  value: string; // "YYYY-MM-DD", "YYYY-MM-DDTHH:mm", ISO string, or "HH:mm"
  onChange: (value: string) => void;
  mode?: DateTimePickerMode;
  includeTime?: boolean;
  valueFormat?: DateTimeValueFormat;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  size?: "sm" | "md";
  className?: string;
  triggerClassName?: string;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const DAY_NAMES = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const QUICK_HOURS = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
const QUICK_MINUTES = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];

interface ParsedValue {
  year: number;
  month: number; // 0-indexed
  day: number;
  hours24: number;
  minutes: number;
  valid: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatYMD(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad2(month + 1)}-${pad2(day)}`;
}

function parsePickerValue(raw: string, effectiveMode: DateTimePickerMode): ParsedValue | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();

  if (effectiveMode === "time") {
    const timeMatch = trimmed.match(/^(\d{1,2}):(\d{2})/);
    if (timeMatch) {
      const now = new Date();
      const h = Math.min(23, Math.max(0, parseInt(timeMatch[1], 10)));
      const m = Math.min(59, Math.max(0, parseInt(timeMatch[2], 10)));
      return {
        year: now.getFullYear(),
        month: now.getMonth(),
        day: now.getDate(),
        hours24: h,
        minutes: m,
        valid: true,
      };
    }
  }

  // Exact YYYY-MM-DD local date string (prevents UTC offset shift)
  const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10) - 1;
    const day = parseInt(ymdMatch[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { year, month, day, hours24: 9, minutes: 0, valid: true };
    }
  }

  // YYYY-MM-DDTHH:mm local datetime
  const ymdTimeMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (ymdTimeMatch && !trimmed.endsWith("Z") && !/[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const year = parseInt(ymdTimeMatch[1], 10);
    const month = parseInt(ymdTimeMatch[2], 10) - 1;
    const day = parseInt(ymdTimeMatch[3], 10);
    const hours24 = Math.min(23, parseInt(ymdTimeMatch[4], 10));
    const minutes = Math.min(59, parseInt(ymdTimeMatch[5], 10));
    return { year, month, day, hours24, minutes, valid: true };
  }

  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    day: d.getDate(),
    hours24: d.getHours(),
    minutes: d.getMinutes(),
    valid: true,
  };
}

export default function CustomDateTimePicker({
  value,
  onChange,
  mode,
  includeTime,
  valueFormat,
  placeholder,
  disabled = false,
  allowClear = true,
  size = "md",
  className = "",
  triggerClassName = "",
}: CustomDateTimePickerProps) {
  const effectiveMode: DateTimePickerMode =
    mode ?? (includeTime === false ? "date" : "datetime");
  const showCalendar = effectiveMode !== "time";
  const showTime = effectiveMode !== "date";
  const resolvedFormat: DateTimeValueFormat =
    valueFormat ??
    (effectiveMode === "date"
      ? "date"
      : effectiveMode === "time"
        ? "time"
        : "iso");

  const resolvedPlaceholder =
    placeholder ??
    (effectiveMode === "date"
      ? "Select date..."
      : effectiveMode === "time"
        ? "Select time..."
        : "Select date & time...");

  const parsed = parsePickerValue(value, effectiveMode);

  const [isOpen, setIsOpen] = useState(false);
  const [calendarPanel, setCalendarPanel] = useState<"days" | "monthYear">("days");
  const [viewYear, setViewYear] = useState<number>(2026);
  const [viewMonth, setViewMonth] = useState<number>(0);
  const [yearWindowStart, setYearWindowStart] = useState<number>(2018);
  const [draftDate, setDraftDate] = useState<{ year: number; month: number; day: number } | null>(null);
  const [todayInfo, setTodayInfo] = useState<{ day: number; month: number; year: number } | null>(null);
  const [hours, setHours] = useState<string>("09");
  const [minutes, setMinutes] = useState<string>("00");
  const [ampm, setAmpm] = useState<"AM" | "PM">("AM");
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const popoverWidth = showTime && showCalendar ? 316 : 292;
    const estimatedHeight = showTime && showCalendar ? 430 : showCalendar ? 340 : 250;

    const spaceBelow = viewportH - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const width = Math.min(popoverWidth, viewportW - 16);
    let left = rect.left;
    if (left + width > viewportW - 8) {
      left = Math.max(8, viewportW - width - 8);
    }

    if (openUpward) {
      setPopoverStyle({
        position: "fixed",
        bottom: `${Math.max(8, viewportH - rect.top + 6)}px`,
        left: `${left}px`,
        width: `${width}px`,
        zIndex: 9999,
      });
    } else {
      setPopoverStyle({
        position: "fixed",
        top: `${rect.bottom + 6}px`,
        left: `${left}px`,
        width: `${width}px`,
        zIndex: 9999,
      });
    }
  }, [showCalendar, showTime]);

  useEffect(() => {
    if (!isOpen) return;

    const handleViewport = () => updatePopoverPosition();
    window.addEventListener("scroll", handleViewport, true);
    window.addEventListener("resize", handleViewport);
    return () => {
      window.removeEventListener("scroll", handleViewport, true);
      window.removeEventListener("resize", handleViewport);
    };
  }, [isOpen, updatePopoverPosition]);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isOpen]);

  const emitValue = (
    year: number,
    month: number,
    day: number,
    hour12Str: string,
    minStr: string,
    meridiem: "AM" | "PM"
  ) => {
    const parsedH = parseInt(hour12Str || "12", 10);
    const safeH12 = Number.isNaN(parsedH) ? 12 : Math.min(12, Math.max(1, parsedH));
    const parsedM = parseInt(minStr || "0", 10);
    const safeM = Number.isNaN(parsedM) ? 0 : Math.min(59, Math.max(0, parsedM));
    let h24 = safeH12 % 12;
    if (meridiem === "PM") h24 += 12;

    if (resolvedFormat === "date") {
      onChange(formatYMD(year, month, day));
      return;
    }

    if (resolvedFormat === "time") {
      onChange(`${pad2(h24)}:${pad2(safeM)}`);
      return;
    }

    if (resolvedFormat === "datetime") {
      onChange(`${formatYMD(year, month, day)}T${pad2(h24)}:${pad2(safeM)}`);
      return;
    }

    const d = new Date(year, month, day, h24, safeM, 0, 0);
    onChange(d.toISOString());
  };

  const handleToggleOpen = () => {
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    const now = new Date();
    setTodayInfo({
      day: now.getDate(),
      month: now.getMonth(),
      year: now.getFullYear(),
    });

    if (parsed) {
      setDraftDate({ year: parsed.year, month: parsed.month, day: parsed.day });
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      setYearWindowStart(Math.floor(parsed.year / 12) * 12);
      setHours(pad2(parsed.hours24 % 12 || 12));
      setMinutes(pad2(parsed.minutes));
      setAmpm(parsed.hours24 >= 12 ? "PM" : "AM");
    } else {
      setDraftDate(null);
      setViewYear(now.getFullYear());
      setViewMonth(now.getMonth());
      setYearWindowStart(Math.floor(now.getFullYear() / 12) * 12);
      const h = now.getHours();
      setHours(pad2(h % 12 || 12));
      setMinutes(pad2(now.getMinutes()));
      setAmpm(h >= 12 ? "PM" : "AM");
    }

    setCalendarPanel("days");
    updatePopoverPosition();
    setIsOpen(true);
  };

  const handlePrevMonth = () => {
    if (calendarPanel === "monthYear") {
      setYearWindowStart((prev) => prev - 12);
      return;
    }
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarPanel === "monthYear") {
      setYearWindowStart((prev) => prev + 12);
      return;
    }
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    const nextDraft = { year: viewYear, month: viewMonth, day };
    setDraftDate(nextDraft);

    if (!showTime) {
      emitValue(nextDraft.year, nextDraft.month, nextDraft.day, hours, minutes, ampm);
      setIsOpen(false);
    }
  };

  const handleSetNowOrToday = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    const h24 = now.getHours();
    const h12Str = pad2(h24 % 12 || 12);
    const minStr = pad2(now.getMinutes());
    const mer: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";

    setDraftDate({ year: y, month: m, day: d });
    setViewYear(y);
    setViewMonth(m);
    setHours(h12Str);
    setMinutes(minStr);
    setAmpm(mer);
    emitValue(y, m, d, h12Str, minStr, mer);
    setIsOpen(false);
  };

  const handleApply = () => {
    const now = new Date();
    const base = draftDate ??
      (parsed
        ? { year: parsed.year, month: parsed.month, day: parsed.day }
        : { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() });

    emitValue(base.year, base.month, base.day, hours, minutes, ampm);
    setIsOpen(false);
  };

  const handleClear = () => {
    setDraftDate(null);
    onChange("");
    setIsOpen(false);
  };

  const formatDisplay = (): string | null => {
    if (!parsed) return null;
    if (effectiveMode === "time") {
      const h12 = parsed.hours24 % 12 || 12;
      const mer = parsed.hours24 >= 12 ? "PM" : "AM";
      return `${pad2(h12)}:${pad2(parsed.minutes)} ${mer}`;
    }

    const d = new Date(parsed.year, parsed.month, parsed.day, parsed.hours24, parsed.minutes);
    const dateStr = d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    if (!showTime) return dateStr;

    const h12 = parsed.hours24 % 12 || 12;
    const mer = parsed.hours24 >= 12 ? "PM" : "AM";
    return `${dateStr}, ${pad2(h12)}:${pad2(parsed.minutes)} ${mer}`;
  };

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayIndex = new Date(viewYear, viewMonth, 1).getDay();
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

  const isToday = (day: number) =>
    Boolean(
      todayInfo &&
        todayInfo.day === day &&
        todayInfo.month === viewMonth &&
        todayInfo.year === viewYear
    );

  const isSelected = (day: number) =>
    Boolean(
      draftDate &&
        draftDate.day === day &&
        draftDate.month === viewMonth &&
        draftDate.year === viewYear
    );

  const sizeClasses =
    size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs";

  const displayStr = formatDisplay();

  const popoverNode =
    isOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={popoverRef}
            style={popoverStyle}
            className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-lg ring-1 ring-black/10 p-3 font-sans text-[#0f172a]"
          >
            {showCalendar && (
              <>
                {/* Calendar Header with Quick Month & Year Switcher */}
                <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-[#96410f] bg-[#b85418] text-white -mx-3 -mt-3 px-3 pt-2 rounded-t-[3px]">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    className="p-1.5 rounded-[3px] text-white/90 hover:bg-[#9e4510] hover:text-white transition-colors cursor-pointer"
                    title={calendarPanel === "monthYear" ? "Previous 12 years" : "Previous month"}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setCalendarPanel((prev) => (prev === "days" ? "monthYear" : "days"))
                    }
                    className="inline-flex items-center gap-1 rounded-[3px] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#9e4510] transition-colors cursor-pointer"
                    title="Click to jump to Month / Year"
                  >
                    <span>
                      {calendarPanel === "monthYear"
                        ? `${yearWindowStart} – ${yearWindowStart + 11}`
                        : `${MONTH_NAMES[viewMonth]} ${viewYear}`}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        calendarPanel === "monthYear" ? "rotate-180 text-white" : "text-white/85"
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={handleNextMonth}
                    className="p-1.5 rounded-[3px] text-white/90 hover:bg-[#9e4510] hover:text-white transition-colors cursor-pointer"
                    title={calendarPanel === "monthYear" ? "Next 12 years" : "Next month"}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {calendarPanel === "monthYear" ? (
                  <div className="space-y-3 py-1">
                    {/* Month Grid */}
                    <div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b] mb-1.5">
                        Month
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {SHORT_MONTHS.map((mName, idx) => (
                          <button
                            key={mName}
                            type="button"
                            onClick={() => {
                              setViewMonth(idx);
                              setCalendarPanel("days");
                            }}
                            className={`rounded-[3px] py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              viewMonth === idx
                                ? "bg-[#b85418] text-white"
                                : "bg-[#f8fafc] border border-[#e2e8f0] text-[#0f172a] hover:bg-[#eef7fc] hover:border-[#83c7ed]"
                            }`}
                          >
                            {mName}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Year Grid */}
                    <div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b] mb-1.5">
                        Year
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {Array.from({ length: 12 }).map((_, idx) => {
                          const y = yearWindowStart + idx;
                          return (
                            <button
                              key={y}
                              type="button"
                              onClick={() => {
                                setViewYear(y);
                                setCalendarPanel("days");
                              }}
                              className={`rounded-[3px] py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer ${
                                viewYear === y
                                  ? "bg-[#b85418] text-white"
                                  : "bg-[#f8fafc] border border-[#e2e8f0] text-[#0f172a] hover:bg-[#eef7fc] hover:border-[#83c7ed]"
                              }`}
                            >
                              {y}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Days of Week Header */}
                    <div className="grid grid-cols-7 gap-1 text-center mb-1 bg-[#83c7ed] border border-[#60acd6] rounded-[3px] py-1">
                      {DAY_NAMES.map((d) => (
                        <span key={d} className="text-[10px] font-mono font-medium text-[#0f172a]">
                          {d}
                        </span>
                      ))}
                    </div>

                    {/* Calendar Days Grid */}
                    <div className="grid grid-cols-7 gap-1 text-center">
                      {Array.from({ length: firstDayIndex }).map((_, i) => (
                        <span
                          key={`prev_${i}`}
                          className="h-7 flex items-center justify-center text-[11px] text-[#94a3b8] font-mono"
                        >
                          {prevMonthDays - firstDayIndex + i + 1}
                        </span>
                      ))}

                      {Array.from({ length: daysInMonth }).map((_, i) => {
                        const day = i + 1;
                        const selected = isSelected(day);
                        const today = isToday(day);

                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => handleSelectDay(day)}
                            className={`h-7 w-7 mx-auto rounded-[3px] flex items-center justify-center text-xs font-mono font-medium transition-all cursor-pointer ${
                              selected
                                ? "bg-[#b85418] text-white shadow-2xs"
                                : today
                                  ? "border border-[#60acd6] bg-[#eef7fc] text-[#0f172a] hover:bg-[#dff1fb]"
                                  : "text-[#0f172a] hover:bg-[#eef7fc]"
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
            )}

            {/* Custom Interactive Time Selector */}
            {showTime && (
              <div className={showCalendar ? "mt-3 pt-3 border-t border-[#cbd5e1] space-y-2.5" : "space-y-2.5"}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[#991b1b] text-[11px] font-medium">
                    <Clock className="h-3.5 w-3.5 text-[#b85418]" />
                    <span>Time</span>
                  </div>

                  <div className="flex items-center gap-1.5 font-mono text-xs">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      placeholder="HH"
                      value={hours}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "");
                        if (val === "") {
                          setHours("");
                          return;
                        }
                        const num = parseInt(val, 10);
                        if (!Number.isNaN(num)) {
                          setHours(String(Math.min(12, Math.max(1, num))).padStart(val.length > 1 ? 2 : 1, "0"));
                        }
                      }}
                      className="w-10 rounded-[3px] border border-[#cbd5e1] bg-white py-1 text-center text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />

                    <span className="font-medium text-[#64748b]">:</span>

                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      placeholder="MM"
                      value={minutes}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "");
                        if (val === "") {
                          setMinutes("");
                          return;
                        }
                        const num = parseInt(val, 10);
                        if (!Number.isNaN(num)) {
                          setMinutes(String(Math.min(59, Math.max(0, num))).padStart(val.length > 1 ? 2 : 1, "0"));
                        }
                      }}
                      className="w-10 rounded-[3px] border border-[#cbd5e1] bg-white py-1 text-center text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />

                    <div className="inline-flex rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-0.5">
                      {(["AM", "PM"] as const).map((period) => (
                        <button
                          key={period}
                          type="button"
                          onClick={() => setAmpm(period)}
                          className={`rounded-[3px] px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            ampm === period
                              ? "bg-[#b85418] text-white"
                              : "text-[#475569] hover:text-[#0f172a]"
                          }`}
                        >
                          {period}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quick Clickable Hour & Minute Selector */}
                <div className="grid grid-cols-2 gap-2 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-2">
                  <div>
                    <div className="text-[10px] font-medium text-[#991b1b] mb-1">Hour</div>
                    <div className="grid grid-cols-4 gap-1">
                      {QUICK_HOURS.map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => setHours(h)}
                          className={`rounded-[3px] py-1 text-[11px] font-mono font-medium transition-colors cursor-pointer ${
                            pad2(parseInt(hours || "0", 10)) === h
                              ? "bg-[#b85418] text-white"
                              : "bg-white border border-[#e2e8f0] text-[#0f172a] hover:bg-[#eef7fc]"
                          }`}
                        >
                          {h}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium text-[#991b1b] mb-1">Minute</div>
                    <div className="grid grid-cols-4 gap-1">
                      {QUICK_MINUTES.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMinutes(m)}
                          className={`rounded-[3px] py-1 text-[11px] font-mono font-medium transition-colors cursor-pointer ${
                            pad2(parseInt(minutes || "-1", 10)) === m
                              ? "bg-[#b85418] text-white"
                              : "bg-white border border-[#e2e8f0] text-[#0f172a] hover:bg-[#eef7fc]"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="mt-3 pt-2.5 border-t border-[#cbd5e1] flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={handleSetNowOrToday}
                className="text-[#b85418] hover:underline font-medium cursor-pointer"
              >
                {showTime ? "Now" : "Today"}
              </button>

              <div className="flex items-center gap-2">
                {allowClear && (
                  <button
                    type="button"
                    onClick={handleClear}
                    className="rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[#1e293b] hover:bg-[#f1f5f9] font-medium cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                {showTime && (
                  <button
                    type="button"
                    onClick={handleApply}
                    className="rounded-[3px] border border-[#14532d] bg-[#15803d] px-3 py-1 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer flex items-center gap-1"
                  >
                    <Check className="h-3 w-3" />
                    <span>Apply</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative inline-block w-full text-xs font-sans ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={handleToggleOpen}
        className={`flex w-full items-center justify-between rounded-[3px] border border-[#cbd5e1] bg-white ${sizeClasses} text-left transition-all ${
          disabled
            ? "opacity-45 cursor-not-allowed bg-[#f1f5f9]"
            : "hover:border-[#94a3b8] cursor-pointer"
        } ${isOpen ? "border-[#0284c7] ring-2 ring-[#0284c7]/15" : ""} ${triggerClassName}`}
      >
        <div className="flex items-center gap-2 truncate pr-1">
          {effectiveMode === "time" ? (
            <Clock className="h-3.5 w-3.5 text-[#b85418] shrink-0" />
          ) : (
            <CalendarIcon className="h-3.5 w-3.5 text-[#b85418] shrink-0" />
          )}
          <span
            className={`truncate ${
              displayStr ? "text-[#0f172a] font-medium font-mono" : "text-[#64748b]"
            }`}
          >
            {displayStr || resolvedPlaceholder}
          </span>
        </div>

        {allowClear && value && !disabled && (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              handleClear();
            }}
            className="p-0.5 text-[#64748b] hover:text-[#0f172a] cursor-pointer rounded-[3px] shrink-0"
            title="Clear"
          >
            <X className="h-3 w-3" />
          </span>
        )}
      </button>

      {popoverNode}
    </div>
  );
}
