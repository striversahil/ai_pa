/**
 * Debtors Tracker — collection-performance period presets (pure, no React).
 *
 * A performance period is an INCLUSIVE day pair (`from`..`to`), unlike the
 * as-of range where `from` is a comparison snapshot. The default is the last
 * completed calendar week (Mon–Sun); presets are relative to today so the
 * dashboard can fetch a period without switching the whole screen into a
 * read-only historical snapshot.
 */
import { todayIST } from "./promise";
import { addDaysIso, daysBetweenIso, DEBTORS_MAX_SPAN_DAYS, isIsoDate, monthStart } from "./range";

export type PerformancePreset = "last_week" | "this_week" | "last_7" | "this_month" | "custom";
export type FixedPerformancePreset = Exclude<PerformancePreset, "custom">;

export interface PerformancePeriod {
  preset: PerformancePreset;
  from: string;
  to: string;
}

export const PERFORMANCE_PRESETS: Array<{ key: FixedPerformancePreset; label: string }> = [
  { key: "last_week", label: "Last week (Mon–Sun)" },
  { key: "this_week", label: "This week" },
  { key: "last_7", label: "Last 7 days" },
  { key: "this_month", label: "This month" },
];

/** Monday of the week containing an ISO date (IST date-only, UTC maths). */
export function mondayOfIso(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export function periodForPreset(preset: FixedPerformancePreset, today = todayIST()): PerformancePeriod {
  if (preset === "this_week") return { preset, from: mondayOfIso(today), to: today };
  if (preset === "last_7") return { preset, from: addDaysIso(today, -6), to: today };
  if (preset === "this_month") return { preset, from: monthStart(today), to: today };
  const monday = mondayOfIso(today);
  return { preset: "last_week", from: addDaysIso(monday, -7), to: addDaysIso(monday, -1) };
}

/** Default live period: the last completed week (Mon–Sun). */
export function defaultPerformancePeriod(today = todayIST()): PerformancePeriod {
  return periodForPreset("last_week", today);
}

/** Clamp custom picks to today and keep `from` ≤ `to`; malformed values fall back. */
export function normalizePerformancePeriod(next: PerformancePeriod, today = todayIST()): PerformancePeriod {
  const preset: PerformancePreset = next.preset === "custom" || PERFORMANCE_PRESETS.some((p) => p.key === next.preset)
    ? next.preset
    : "last_week";
  let to = isIsoDate(next.to) ? next.to : today;
  if (to > today) to = today;
  let from = isIsoDate(next.from) ? next.from : addDaysIso(to, -6);
  if (from > to) from = to;
  const floor = addDaysIso(to, -DEBTORS_MAX_SPAN_DAYS);
  if (from < floor) from = floor;
  return { preset, from, to };
}

/** Which fixed preset (if any) the period currently matches. */
export function activePerformancePreset(period: Pick<PerformancePeriod, "from" | "to">, today = todayIST()): PerformancePreset {
  const hit = PERFORMANCE_PRESETS.find((p) => {
    const candidate = periodForPreset(p.key, today);
    return candidate.from === period.from && candidate.to === period.to;
  });
  return hit?.key ?? "custom";
}

const STORAGE_KEY = "debtors:performance:v1";

export function loadStoredPerformancePeriod(): PerformancePeriod | null {
  try {
    const raw = globalThis?.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PerformancePeriod> | null;
    const valid = isIsoDate(parsed?.from) && isIsoDate(parsed?.to);
    const today = todayIST();
    const toEffective = valid && parsed.to! > today ? today : parsed?.to;
    if (!valid || daysBetweenIso(parsed!.from!, toEffective!) > DEBTORS_MAX_SPAN_DAYS) {
      try { globalThis?.localStorage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      return null;
    }
    return normalizePerformancePeriod({
      preset: (parsed!.preset as PerformancePreset) ?? "custom",
      from: parsed!.from!,
      to: parsed!.to!,
    }, today);
  } catch {
    return null;
  }
}

export function storePerformancePeriod(period: PerformancePeriod): void {
  try {
    globalThis?.localStorage?.setItem(STORAGE_KEY, JSON.stringify(period));
  } catch {
    /* private mode / quota — the view still works for this session */
  }
}
