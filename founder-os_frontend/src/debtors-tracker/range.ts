/**
 * Debtors Tracker — "as of" range presets (pure, no React).
 *
 * A range is two point-in-time dates: `to` is the snapshot shown everywhere,
 * `from` is the comparison point (then-vs-now). `{ from: null, to: null }` is
 * the live view, so nothing changes for staff who never touch the picker.
 *
 * Day maths runs on ISO strings in UTC so no browser timezone can shift a
 * date by a day (same rule as `promise.ts`).
 */
import { todayIST } from "./promise";

/** Longest historical comparison window the backend accepts.
 *  MIRROR: founder-os_backend/src/automations/debtors-tracker/as-of.ts
 *  AS_OF_MAX_SPAN_DAYS (366 * 5). Never send a `from` older than this. */
export const DEBTORS_MAX_SPAN_DAYS = 366 * 5;

export function isIsoDate(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

export interface DebtorsRange {
  /** Comparison date ("then"); null = live (no comparison). */
  from: string | null;
  /** Snapshot date ("now"); null = today. */
  to: string | null;
}

export const LIVE_RANGE: DebtorsRange = { from: null, to: null };

export function addDaysIso(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(t)) return iso;
  return new Date(t + Math.trunc(days) * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetweenIso(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/** Indian financial year starts 1 April. */
export function fyStart(iso: string): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  return month >= 4 ? `${year}-04-01` : `${year - 1}-04-01`;
}

export function isLiveRange(range: DebtorsRange): boolean {
  return !range.from && !range.to;
}

/** Snapshot date actually requested (today when unset). */
export function rangeTo(range: DebtorsRange, today = todayIST()): string {
  return isIsoDate(range.to) && range.to < today ? range.to : today;
}

/** Comparison date actually requested (null when it cannot be a comparison).
 *  Clamped to the backend-accepted window even if a caller bypassed normalizeRange. */
export function rangeFrom(range: DebtorsRange, today = todayIST()): string | null {
  const to = rangeTo(range, today);
  if (!isIsoDate(range.from) || !(range.from < to)) return null;
  const floor = addDaysIso(to, -DEBTORS_MAX_SPAN_DAYS);
  return range.from < floor ? floor : range.from;
}

export interface RangePreset {
  key: string;
  label: string;
  from: string | null;
  to: string | null;
}

/**
 * Presets relative to today. `firstInvoiceDate` powers "All time" (the ledger
 * cannot speak before it); when absent, All time falls back to the FY start.
 */
export function presetsFor(today: string, firstInvoiceDate?: string | null): RangePreset[] {
  const earliest =
    firstInvoiceDate && isIsoDate(firstInvoiceDate) && firstInvoiceDate < today ? firstInvoiceDate : fyStart(today);
  // "All time" must still respect the backend's 5-year comparison cap; clamp
  // the preset instead of letting the API reject the whole dashboard.
  const floor = addDaysIso(today, -DEBTORS_MAX_SPAN_DAYS);
  const allTimeFrom = earliest < floor ? floor : earliest;
  return [
    { key: "live", label: "Live", from: null, to: null },
    { key: "today", label: "Today", from: addDaysIso(today, -1), to: today },
    { key: "last30", label: "Last 30d", from: addDaysIso(today, -30), to: today },
    { key: "month", label: "This month", from: monthStart(today), to: today },
    { key: "fy", label: "This FY", from: fyStart(today), to: today },
    { key: "all", label: "All time", from: allTimeFrom, to: today },
  ];
}

/** Which preset (if any) the current range matches. */
export function activePresetKey(range: DebtorsRange, today: string, firstInvoiceDate?: string | null): string | null {
  if (isLiveRange(range)) return "live";
  const to = rangeTo(range, today);
  const from = rangeFrom(range, today);
  if (!from) return null;
  const hit = presetsFor(today, firstInvoiceDate).find((p) => p.from === from && p.to === to);
  return hit?.key ?? null;
}

/** Clamp a user-picked pair so the backend never has to reject it. */
export function normalizeRange(next: DebtorsRange, today = todayIST()): DebtorsRange {
  const to = isIsoDate(next.to) && next.to < today ? next.to : null;
  const effectiveTo = to ?? today;
  let from = isIsoDate(next.from) && next.from < effectiveTo ? next.from : null;
  const floor = addDaysIso(effectiveTo, -DEBTORS_MAX_SPAN_DAYS);
  if (from && from < floor) from = floor;
  return { from, to: to === today ? null : to };
}

/** Persist across reloads (the dashboard is the only reader). */
const STORAGE_KEY = "debtors:range:v1";

export function loadStoredRange(): DebtorsRange {
  try {
    const raw = globalThis?.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return LIVE_RANGE;
    const parsed = JSON.parse(raw) as Partial<DebtorsRange> | null;
    const from = parsed?.from ?? null;
    const to = parsed?.to ?? null;
    const today = todayIST();
    const badShape = (from !== null && !isIsoDate(from)) || (to !== null && !isIsoDate(to));
    const effectiveTo = isIsoDate(to) && to < today ? to : today;
    const rawFrom = isIsoDate(from) && from < effectiveTo ? from : null;
    const overCap = !!rawFrom && daysBetweenIso(rawFrom, effectiveTo) > DEBTORS_MAX_SPAN_DAYS;
    if (badShape || overCap) {
      // Stale range from an older build / previous All-time click: discard it
      // so the first visit loads live instead of failing with a 400.
      try { globalThis?.localStorage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      return LIVE_RANGE;
    }
    return normalizeRange({ from, to }, today);
  } catch {
    return LIVE_RANGE;
  }
}

export function storeRange(range: DebtorsRange): void {
  try {
    if (isLiveRange(range)) globalThis?.localStorage?.removeItem(STORAGE_KEY);
    else globalThis?.localStorage?.setItem(STORAGE_KEY, JSON.stringify(range));
  } catch {
    /* private mode / quota — the view still works for this session */
  }
}
