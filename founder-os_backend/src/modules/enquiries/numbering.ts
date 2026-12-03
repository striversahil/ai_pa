// numbering.ts — the Sales Controller's enquiry-number control (framework-free).
//
// The daily sequence is ONE Setting counter per IST day
// (store.allocateDailyNo increments it atomically). The controller never adds
// a second numbering source: it points that counter (next) or rewrites the
// day's series (rebase), so concurrent creates stay race-free.
//
// Founder decision 2026-12-03: the running series must be re-basable — a
// continuation of 8, 9, 10 becomes 2, 3, 4 — instead of the number being
// "decided automatically" with no way to change it.
export const NUMBERING_MAX = 9999;

/** Valid serial for both actions: a whole number 1..NUMBERING_MAX. */
export function parseSerial(v: unknown): number | null {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= NUMBERING_MAX ? n : null;
}

/** Day numbers at or past `next` — a plain jump into one of them is refused
 * (that is the rebase case, never a silent duplicate label). */
export function numbersAtOrAbove(rows: Array<{ dailyNo: number }>, next: number): number[] {
  return rows.filter((r) => Number(r.dailyNo) >= next).map((r) => Number(r.dailyNo));
}

/** Rebase plan: the day's numbered rows, oldest first, become
 * start..start+k-1 and the counter parks at start+k. An empty day only
 * moves the counter. null = the series would pass NUMBERING_MAX. */
export function planRebase<T extends { id: string; dailyNo: number }>(
  rows: T[],
  start: number,
): { rows: Array<{ id: string; dailyNo: number }>; next: number } | null {
  const end = start + rows.length - 1;
  if (end > NUMBERING_MAX) return null;
  return { rows: rows.map((r, i) => ({ id: r.id, dailyNo: start + i })), next: end + 1 };
  }