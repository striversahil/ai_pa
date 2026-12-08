// campaigns/schedule.ts — display labels for a campaign's schedule.
// mirror: founder-os_backend/src/modules/campaigns/pure.ts (repeatLabel; the
// server computes liveNow/nextRun, this side only formats).
import type { Campaign } from "./api";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function repeatLabel(c: Pick<Campaign, "repeatKind" | "repeatEvery" | "weekdays">): string {
  if (c.repeatKind === "daily") return "Daily";
  if (c.repeatKind === "every_n") return c.repeatEvery === 2 ? "Alternate days" : `Every ${c.repeatEvery} days`;
  return c.weekdays.map((d) => DAY_NAMES[d]).join(", ");
}

export const WEEKDAYS = DAY_NAMES.map((label, value) => ({ value, label }));

/** "Mon 8 Dec, 10:30" in IST. */
export function fmtRun(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function fmtTalk(sec: number): string {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

export function pct(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";
}

/** Today in IST (YYYY-MM-DD) — the default start date. */
export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/**
 * True when a campaign starting today has a window that already closed (IST):
 * it will not dial until its next run day. The first test campaign (2026-12-08)
 * was saved at 15:16 for a 15:00–15:15 window and never ran.
 */
export function todaysWindowClosed(c: Pick<Campaign, "startDate" | "windowEnd">, now = Date.now()): boolean {
  const ist = new Date(now + 5.5 * 3600_000).toISOString();
  return c.startDate <= ist.slice(0, 10) && c.windowEnd <= ist.slice(11, 16);
}

/** Role suffix for a caller in the agent picker. */
export function callerLabel(a: { name: string; role?: string }): string {
  return a.role === "team_lead" ? `${a.name} · Team lead` : a.role === "sales_head" ? `${a.name} · Sales head` : a.name;
}
