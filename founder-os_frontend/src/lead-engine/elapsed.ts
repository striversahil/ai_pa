// lead-engine/elapsed.ts — live pending time for a New Quick Capture lead.
//
// Starts at the server-stamped capture time (core_lead.createdAt) and is
// rendered as HH:MM:SS. Invalid/missing timestamps render nothing; clock skew
// (a future stamp) clamps to 00:00:00.

export function elapsedMs(createdAt: string | null | undefined, nowMs: number = Date.now()): number | null {
  const t = Date.parse(String(createdAt ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.max(0, nowMs - t);
}

export function formatElapsed(createdAt: string | null | undefined, nowMs: number = Date.now()): string {
  const ms = elapsedMs(createdAt, nowMs);
  if (ms === null) return "";
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, "0")).join(":");
}
