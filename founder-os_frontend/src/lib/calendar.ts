// ─────────────────────────────────────────────────────────────────────────────
// lib/calendar.ts — the ONE month grid + IST day math behind every calendar.
//
// Extracted from components/accounts/payment-calendar.ts (2026-12-04) so the
// Accounts payment-dues rail and the CRM dispatch floor's floating schedule
// window mount the SAME grid: one Monday-first month builder, one today clock,
// one month label. Pure date logic only — no React, no fetching, no domain
// types, so it stays safe in the Worker bundle and in guards.
// ─────────────────────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Today in IST as YYYY-MM-DD — the same clock the backend buckets with. */
export function istToday(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** Any instant → its IST calendar day (YYYY-MM-DD; '' when unparseable). */
export function istDayOf(iso: string | number | Date | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") return "";
  const t = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(t);
  } catch {
    return t.toISOString().slice(0, 10);
  }
}

/** Shift a YYYY-MM-DD day by whole days (UTC-safe; bad input returned as-is). */
export function shiftDay(day: string, n: number): string {
  const t = Date.parse(`${String(day ?? "").slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return String(day ?? "");
  return new Date(t + n * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-11-05" → "5 Nov 2026". */
export function fmtDayLong(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return date;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Whole days from `a` to `b` (negative when b is before a). UTC-safe. */
export function daysBetween(a: string, b: string): number {
  const pa = Date.parse(`${a.slice(0, 10)}T00:00:00Z`);
  const pb = Date.parse(`${b.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(pa) || Number.isNaN(pb)) return 0;
  return Math.round((pb - pa) / 86_400_000);
}

/** "2026-11-05" → "2026-11". */
export const monthOf = (date: string) => date.slice(0, 7);

/** Shift a "YYYY-MM" key by whole months (`delta` may be negative). */
export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const idx = (y || 1970) * 12 + ((m || 1) - 1) + delta;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}`;
}

/** "2026-11" → "November 2026". */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return key;
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

export interface DayCell {
  date: string;
  day: number;
  inMonth: boolean;
}

/**
 * Monday-first month grid, padded to whole weeks — exactly what every calendar
 * renders. Weeks are fixed at 7 so the header and the cells can never drift.
 */
export function monthGrid(key: string): DayCell[][] {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return [];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const monthDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday = 0
  const cells: DayCell[] = [];
  const push = (d: Date, inMonth: boolean) =>
    cells.push({ date: d.toISOString().slice(0, 10), day: d.getUTCDate(), inMonth });
  for (let i = lead; i > 0; i--) push(new Date(Date.UTC(y, m - 1, 1 - i)), false);
  for (let d = 1; d <= monthDays; d++) push(new Date(Date.UTC(y, m - 1, d)), true);
  while (cells.length % 7 !== 0) {
    const next = new Date(Date.UTC(y, m - 1, monthDays + (cells.length - lead - monthDays) + 1));
    push(next, false);
  }
  const weeks: DayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
