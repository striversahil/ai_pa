// work/format.ts — the task card's time-based filler (§11.2).
//
// Pure and dependency-free so it can be unit-tested and reused by every task
// card. `timeLeft` returns null when there is no parseable due date.

export interface TimeLeft {
  text: string;
  overdue: boolean;
}

export function timeLeft(dueAt: string | null | undefined, now: number = Date.now()): TimeLeft | null {
  if (!dueAt) return null;
  const t = Date.parse(dueAt);
  if (Number.isNaN(t)) return null;
  const diff = t - now;
  const overdue = diff < 0;
  const mins = Math.max(0, Math.round(Math.abs(diff) / 60_000));
  const days = Math.floor(mins / 1_440);
  const hours = Math.floor((mins % 1_440) / 60);
  const rest = mins % 60;
  const unit = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${rest}m` : `${rest}m`;
  return { text: overdue ? `${unit} overdue` : `${unit} left`, overdue };
}

/** The transitions the owner can take from a status (mirror of the backend
 *  state machine in `projectors.ts#TASK_TRANSITIONS`). */
export function nextStatuses(status: string): { to: "ACKNOWLEDGED" | "IN_PROGRESS" | "DONE" | "BLOCKED"; label: string }[] {
  switch (String(status).toUpperCase()) {
    case "OPEN":
      return [
        { to: "ACKNOWLEDGED", label: "Acknowledge" },
        { to: "IN_PROGRESS", label: "Start" },
      ];
    case "ACKNOWLEDGED":
      return [{ to: "IN_PROGRESS", label: "Start" }];
    case "IN_PROGRESS":
      return [
        { to: "DONE", label: "Mark done" },
        { to: "BLOCKED", label: "Block" },
      ];
    case "BLOCKED":
      return [{ to: "IN_PROGRESS", label: "Resume" }];
    default:
      return [];
  }
}
