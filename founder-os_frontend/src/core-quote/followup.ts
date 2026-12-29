// core-quote/followup.ts — quote follow-up schedule helpers (pure UI mirror).
// Mirror: founder-os_backend/src/modules/core-quote/followup-pure.ts
export type FollowUpState =
  | "overdue" | "due_today" | "scheduled" | "follow_up_due" | "unscheduled" | "no_update";

export const FOLLOWUP_DUE_DAYS = 3;

export const FOLLOWUP_META: Record<FollowUpState, { label: string; tone: "rose" | "amber" | "emerald" | "orange" | "zinc"; hint: string }> = {
  overdue: { label: "Overdue", tone: "rose", hint: "Scheduled follow-up time has passed" },
  due_today: { label: "Due today", tone: "amber", hint: "Scheduled for later today" },
  scheduled: { label: "Scheduled", tone: "emerald", hint: "Future follow-up scheduled" },
  follow_up_due: { label: "Follow-up due", tone: "orange", hint: "No next follow-up and no update for 3+ days" },
  unscheduled: { label: "No follow-up set", tone: "zinc", hint: "Recent update without a next follow-up date" },
  no_update: { label: "No update yet", tone: "zinc", hint: "No human follow-up recorded yet" },
};

export const FOLLOWUP_TONE: Record<string, string> = {
  rose: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  orange: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-400",
  zinc: "border-zinc-300 bg-zinc-500/10 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300",
};

export function isFollowUpDue(state: string): boolean {
  return state === "overdue" || state === "due_today" || state === "follow_up_due" || state === "no_update";
}

/** datetime-local value → ISO ('' when empty/invalid). */
export function localInputToIso(value: string): string {
  const v = String(value ?? "").trim();
  if (!v) return "";
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function localInputFromDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Default next-follow-up input: tomorrow 10:00 local time. */
export function defaultFollowUpInput(now = new Date()): string {
  const d = new Date(now.getTime() + 86_400_000);
  d.setHours(10, 0, 0, 0);
  return localInputFromDate(d);
}

/** Quick preset input N days ahead at 10:00 local (N=7 = next week). */
export function followUpPresetInput(daysAhead: number, now = new Date()): string {
  const d = new Date(now.getTime() + daysAhead * 86_400_000);
  d.setHours(10, 0, 0, 0);
  return localInputFromDate(d);
}

export function followUpTimeLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata",
  });
}

const IST_OFFSET_MS = 330 * 60_000;
const istDay = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

/** Mirror of backend followup-pure.ts#computeFollowUpState (fallback for rows
 *  loaded before the server attached followUpState). */
export function computeFollowUpState(input: {
  nextFollowUpAt?: string | null;
  latestNoteAt?: string | null;
  hasNote?: boolean;
}, now = Date.now()): FollowUpState {
  const at = Date.parse(String(input.nextFollowUpAt ?? ""));
  if (Number.isFinite(at) && at > 0) {
    if (at < now) return "overdue";
    if (istDay(at) === istDay(now)) return "due_today";
    return "scheduled";
  }
  const noteAt = Date.parse(String(input.latestNoteAt ?? ""));
  if (!input.hasNote && !Number.isFinite(noteAt)) return "no_update";
  if (Number.isFinite(noteAt) && now - noteAt >= FOLLOWUP_DUE_DAYS * 86_400_000) return "follow_up_due";
  return "unscheduled";
}
