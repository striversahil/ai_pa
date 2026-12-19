// attendance-auto.ts — pure day-status derivation from punch + shift + policy.
// No DB import so the guard suite can bundle it directly.
//
// Founder request 2026-12-19:
//  • check-in times are device-punch only and frozen from HR edits;
//  • a check-in after shift start + grace is late automatically, and a late
//    longer than the policy's maxLateMinutes becomes half_day when configured;
//  • exceeding the period's allowed late count applies the policy action
//    (half_day / full_day -> half_day / absent) to the excess late days;
//  • approved leaves auto-populate absents (full day) / half day / short leave;
//  • HR may override a status only with a mandatory remark (override wins).
import { lateMinutes } from './shifts-parse';
import { lateStatusFor, type PolicyLateRule } from './policy-parse';
import { ATTENDANCE_STATUSES, type AttendanceStatus } from './types';

export interface AutoDay {
  date: string;
  status: AttendanceStatus;
}

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return (ATTENDANCE_STATUSES as readonly string[]).includes(String(value ?? ''));
}

/** Base status for one punched day (no leave, no manual override). Null when
 *  the employee has no check-in time. */
export function autoStatusFromPunch(
  inTime: string | null | undefined,
  shift: any,
  lateRule?: PolicyLateRule | null,
): AttendanceStatus | null {
  if (!String(inTime ?? '').trim()) return null;
  const late = lateMinutes(inTime, shift);
  if (late === null || late <= 0) return 'present';
  if (!lateRule) return 'late';
  const status = lateStatusFor(lateRule, late);
  return status === 'half_day' ? 'half_day' : 'late';
}

/** Leave-driven status for one covered date. */
export function leaveStatusFor(leave: any): AttendanceStatus | null {
  if (!leave) return null;
  const duration = String(leave.durationType ?? 'full_day');
  if (duration === 'half_day') return 'half_day';
  if (duration === 'short') return 'short_leave';
  return 'absent';
}

/** Apply the period's late allowance: excess `late` days convert to the
 *  policy action (half_day -> half_day, full_day -> absent). `applyTo: once`
 *  converts only the first excess late; `each` converts every excess late.
 *  Returns date -> penalty status for the converted dates. */
export function applyLatePenalty(
  days: AutoDay[],
  rule: PolicyLateRule | null | undefined,
): Map<string, AttendanceStatus> {
  const out = new Map<string, AttendanceStatus>();
  if (!rule || rule.action === 'warn') return out;
  const penalty: AttendanceStatus = rule.action === 'full_day' ? 'absent' : 'half_day';
  const allowed = Math.max(0, Number(rule.allowedLates) || 0);
  const ordered = [...days].filter((d) => d && d.date).sort((a, b) => a.date.localeCompare(b.date));
  let count = 0;
  for (const day of ordered) {
    if (day.status !== 'late') continue;
    count += 1;
    if (count <= allowed) continue;
    if (rule.applyTo === 'once' && count > allowed + 1) break;
    out.set(day.date, penalty);
  }
  return out;
}

/** Effective status for one day. Priority: leave > HR override > punch-derived
 *  (with the period's late penalty) > legacy stored status. Null = unmarked. */
export function resolveDayStatus(input: {
  date: string;
  inTime?: string | null;
  storedStatus?: string | null;
  overrideStatus?: string | null;
  leave?: any | null;
  shift?: any;
  lateRule?: PolicyLateRule | null;
  penalty?: Map<string, AttendanceStatus> | null;
}): AttendanceStatus | null {
  if (input.leave) return leaveStatusFor(input.leave);
  if (isAttendanceStatus(input.overrideStatus)) return input.overrideStatus;
  const auto = autoStatusFromPunch(input.inTime, input.shift, input.lateRule);
  if (auto) {
    if (auto === 'late' && input.penalty?.has(input.date)) {
      return input.penalty.get(input.date) as AttendanceStatus;
    }
    return auto;
  }
  if (isAttendanceStatus(input.storedStatus)) return input.storedStatus;
  return null;
}
