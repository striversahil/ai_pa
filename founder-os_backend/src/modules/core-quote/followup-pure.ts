// core-quote/followup-pure.ts — pure scheduling state for quote follow-ups.
// Mirror: founder-os_frontend/src/core-quote/followup.ts (names + rules).
export type FollowUpState =
  | 'overdue' | 'due_today' | 'scheduled' | 'follow_up_due' | 'unscheduled' | 'no_update';

export const FOLLOWUP_DUE_DAYS = 3;
export const FOLLOWUP_DUE_MS = FOLLOWUP_DUE_DAYS * 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const istDay = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

/** Follow-up state from the latest human note's promised next date/time. */
export function computeFollowUpState(input: {
  nextFollowUpAt?: string | null;
  latestNoteAt?: string | null;
  hasNote?: boolean;
}, now = Date.now()): FollowUpState {
  const at = Date.parse(String(input.nextFollowUpAt ?? ''));
  if (Number.isFinite(at) && at > 0) {
    if (at < now) return 'overdue';
    if (istDay(at) === istDay(now)) return 'due_today';
    return 'scheduled';
  }
  const noteAt = Date.parse(String(input.latestNoteAt ?? ''));
  if (!input.hasNote && !Number.isFinite(noteAt)) return 'no_update';
  if (Number.isFinite(noteAt) && now - noteAt >= FOLLOWUP_DUE_MS) return 'follow_up_due';
  return 'unscheduled';
}

export function isFollowUpDue(state: string): boolean {
  return state === 'overdue' || state === 'due_today' || state === 'follow_up_due' || state === 'no_update';
}

/** Validate/normalize an incoming next-follow-up timestamp. Returns '' when
 *  absent/invalid; callers decide whether it is required. */
export function cleanNextFollowUpAt(raw: unknown): string {
  const v = String(raw ?? '').trim();
  if (!v) return '';
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}
