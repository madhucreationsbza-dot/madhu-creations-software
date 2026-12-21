import type { DropdownOption } from "@/components/SearchableDropdown";

export type AnalyticsDatePreset =
  | "today"
  | "yesterday"
  | "this_week"
  | "last_week"
  | "this_month"
  | "last_month"
  | "this_year"
  | "last_year"
  | "custom";

export const DATE_PRESET_OPTIONS: DropdownOption[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "this_week", label: "This Week" },
  { value: "last_week", label: "Last Week" },
  { value: "this_month", label: "This Month" },
  { value: "last_month", label: "Last Month" },
  { value: "this_year", label: "This Year" },
  { value: "last_year", label: "Last Year" },
  { value: "custom", label: "Custom Range" },
];

export function formatLocalIsoDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function getDateRangeForPreset(
  preset: AnalyticsDatePreset,
  customStart: string,
  customEnd: string
): { startMs: number; endMs: number } {
  const now = new Date();
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

  switch (preset) {
    case "today":
      return { startMs: startOfDay(now), endMs: endOfDay(now) };
    case "yesterday": {
      const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      return { startMs: startOfDay(y), endMs: endOfDay(y) };
    }
    case "this_week": {
      const diffToMonday = (now.getDay() + 6) % 7;
      const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      return { startMs: startOfDay(mon), endMs: endOfDay(sun) };
    }
    case "last_week": {
      const diffToMonday = (now.getDay() + 6) % 7;
      const thisMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
      const prevMon = new Date(thisMon.getFullYear(), thisMon.getMonth(), thisMon.getDate() - 7);
      const prevSun = new Date(prevMon.getFullYear(), prevMon.getMonth(), prevMon.getDate() + 6);
      return { startMs: startOfDay(prevMon), endMs: endOfDay(prevSun) };
    }
    case "this_month": {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "last_month": {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "this_year": {
      const first = new Date(now.getFullYear(), 0, 1);
      const last = new Date(now.getFullYear(), 11, 31);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "last_year": {
      const first = new Date(now.getFullYear() - 1, 0, 1);
      const last = new Date(now.getFullYear() - 1, 11, 31);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "custom": {
      const parseLocalDate = (iso: string): Date | null => {
        if (!iso) return null;
        const parts = iso.split("-").map(Number);
        if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
        return new Date(parts[0], parts[1] - 1, parts[2]);
      };
      const sDate = parseLocalDate(customStart);
      const eDate = parseLocalDate(customEnd);
      const startMs = sDate ? startOfDay(sDate) : 0;
      const endMs = eDate ? endOfDay(eDate) : Number.MAX_SAFE_INTEGER;
      return startMs <= endMs ? { startMs, endMs } : { startMs: endMs, endMs: startMs };
    }
  }
}

export function getDatePresetDisplayLabel(
  preset: AnalyticsDatePreset,
  customStart: string,
  customEnd: string
): string {
  if (preset === "custom") {
    return `${customStart || "..."} to ${customEnd || "..."}`;
  }
  return DATE_PRESET_OPTIONS.find((o) => o.value === preset)?.label || "Today";
}
