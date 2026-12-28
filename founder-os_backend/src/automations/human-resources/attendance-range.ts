// attendance-range.ts — pure helpers for the Attendance Summary range
// (allowance vs extra buckets, period windows, leave weights, averages).
// Mirrored by founder-os_frontend/src/hr/attendance-range.ts for display only.
import { periodRange, type PolicyPeriod } from './policy-parse';

export interface MetricSplit {
  taken: number;
  allowed: number;
  extra: number;
}

export function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** plain until extended: allowed = taken - extra (e.g. 2 allowed + 1 extra). */
export function splitMetric(takenInput: number, extraInput: number): MetricSplit {
  const taken = round2(takenInput);
  const extra = round2(Math.min(Math.max(0, extraInput), Math.max(0, taken)));
  return { taken, allowed: round2(taken - extra), extra };
}

/** Weight of a leave date in the Leave columns: full 1, half 0.5, short 0. */
export function leaveDurationWeight(durationType: string | null | undefined): number {
  if (String(durationType ?? 'full_day') === 'half_day') return 0.5;
  if (String(durationType ?? 'full_day') === 'short') return 0;
  return 1;
}

/** Every policy period window (month or year) touching [from, to]. */
export function periodWindows(period: PolicyPeriod, from: string, to: string): Array<{ start: string; end: string }> {
  if (!from || !to || to < from) return [];
  if (period === 'year') {
    const y1 = Number(from.slice(0, 4));
    const y2 = Number(to.slice(0, 4));
    const out: Array<{ start: string; end: string }> = [];
    for (let y = y1; y <= y2; y++) out.push({ start: `${y}-01-01`, end: `${y}-12-31` });
    return out;
  }
  const out: Array<{ start: string; end: string }> = [];
  let month = from.slice(0, 7);
  const last = to.slice(0, 7);
  while (month <= last) {
    out.push(periodRange('month', `${month}-01`));
    const [y, m] = month.split('-').map(Number);
    const next = new Date(Date.UTC(y, m, 1, 12));
    month = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  return out;
}

/** Dates beyond the allowance (`allowedCap`) are extra; cap 0 = plain count. */
export function extraDateSet(sortedDates: string[], allowedCap: number): Set<string> {
  const out = new Set<string>();
  const cap = Math.max(0, Math.floor(Number(allowedCap) || 0));
  if (cap <= 0) return out;
  sortedDates.forEach((date, index) => {
    if (index >= cap) out.add(date);
  });
  return out;
}

export function averageHours(totalHours: number, fullPunchedDays: number): number {
  const days = Number(fullPunchedDays) || 0;
  if (days <= 0) return 0;
  return round2((Number(totalHours) || 0) / days);
}

export function rangeDayCount(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
}
