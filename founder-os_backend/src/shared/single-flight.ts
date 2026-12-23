/**
 * single-flight.ts — share one computation between concurrent requests safely.
 *
 * WHY (2026-12-23): Cloudflare binds every promise to the request that created
 * it. When that request is cancelled (tab closed, screen changed) or simply
 * ends, its promises may NEVER settle, and any other request awaiting one hangs
 * until its own viewer gives up. Live traces showed dispatch, session and
 * notification requests stuck for minutes on 2 ms of CPU for exactly this.
 *
 * So a waiter never awaits another request's promise: it polls a plain result
 * record on its own timer, and after `waitMs` it stops waiting and computes for
 * itself. Never put a shared `Promise` in module state (guard `single-flight`).
 */
export interface Flight {
  startedAt: number;
  done: boolean;
  ok: boolean;
  value?: unknown;
  error?: unknown;
}

/** Longest anyone waits for somebody else's computation. */
export const FLIGHT_WAIT_MS = 4000;
const POLL_MS = 15;

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Poll `done()` on this request's own timer; false when `waitMs` ran out. */
export async function pollUntil(done: () => boolean, waitMs: number, pollMs = POLL_MS): Promise<boolean> {
  const until = Date.now() + waitMs;
  while (!done()) {
    if (Date.now() >= until) return false;
    await sleep(pollMs);
  }
  return true;
}

export async function shareFlight<T>(
  flights: Map<string, Flight>, key: string, run: () => Promise<T>, waitMs = FLIGHT_WAIT_MS,
): Promise<T> {
  for (let cur = flights.get(key); cur; cur = flights.get(key)) {
    const seen = cur;
    const left = seen.startedAt + waitMs - Date.now();
    if (!seen.done && (left <= 0 || !(await pollUntil(() => seen.done, left)))) {
      // Abandoned (or too slow). Unless someone already took over, we do.
      if (flights.get(key) === seen) break;
      continue;
    }
    if (seen.ok) return seen.value as T;
    throw seen.error;
  }
  const mine: Flight = { startedAt: Date.now(), done: false, ok: false };
  flights.set(key, mine);
  try {
    const value = await run();
    mine.value = value;
    mine.ok = true;
    return value;
  } catch (e) {
    mine.error = e;
    throw e;
  } finally {
    mine.done = true;
    if (flights.get(key) === mine) flights.delete(key);
  }
}
