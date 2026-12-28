// attendance-day.ts — pure-ish day helpers shared by the attendance record
// list and the range Summary (member label, hours, leave lookup, late penalty).
import { employeeDisplayName } from '../../shared/employee-name';
import { policyApplies, type HrPolicy, type PolicyLateRule } from './policy-parse';
import { applyLatePenalty, autoStatusFromPunch, isAttendanceStatus, type AutoDay } from './attendance-auto';
import { effectiveShift } from './shifts';
import type { AttendanceStatus } from './types';

export function memberLite(row: any) {
  return {
    id: String(row.id), name: row.name, displayName: employeeDisplayName(row),
    employeeCode: row.employeeCode ?? null,
    designation: row.designation ?? null, department: row.department ?? null,
    photoUrl: row.photoUrl ?? null, active: row.active !== false,
  };
}

export function attendanceJson(row: any) {
  return {
    id: String(row.id),
    memberId: String(row.memberId),
    date: row.date ?? null,
    inTime: row.inTime ?? null,
    outTime: row.outTime ?? null,
    status: row.status ?? 'present',
    notes: row.notes ?? null,
    overrideStatus: row.overrideStatus ?? null,
    adjustRemark: row.adjustRemark ?? null,
    adjustedBy: row.adjustedBy ?? null,
    updatedAt: row.updatedAt ?? null,
    // Reporting hours: only when BOTH in and out times are recorded.
    hours: row.inTime && row.outTime ? hoursBetween(row.inTime, row.outTime) : null,
  };
}

export function hoursBetween(inTime: string | null, outTime: string | null): number {
  if (!inTime || !outTime) return 0;
  const [ih, im] = inTime.split(':').map(Number);
  const [oh, om] = outTime.split(':').map(Number);
  const mins = (oh * 60 + om) - (ih * 60 + im);
  return mins > 0 ? Math.round((mins / 60) * 100) / 100 : 0;
}

export function lateRuleFor(policy: HrPolicy, employmentType: string | null): PolicyLateRule | null {
  return policyApplies(policy.lateRule, employmentType) ? policy.lateRule : null;
}

/** Approved leave covering a date (first match wins). */
export function leaveOn(leaves: any[], memberId: string, date: string): any | null {
  for (const leave of leaves) {
    if (String(leave.memberId) !== memberId) continue;
    if (String(leave.startDate) <= date && String(leave.endDate) >= date) return leave;
  }
  return null;
}

/** Late-penalty map for one employee over one policy window. Only auto `late`
 *  days count (manual overrides and leave-covered dates never convert). */
export function penaltyFor(
  member: any,
  policy: HrPolicy,
  windowRecords: any[],
  windowLeaves: any[],
  shifts: any[],
): Map<string, AttendanceStatus> {
  const rule = lateRuleFor(policy, member?.employmentType ?? null);
  if (!rule) return new Map();
  const id = String(member.id);
  const shift = effectiveShift(member, shifts);
  const days: AutoDay[] = [];
  for (const rec of windowRecords) {
    if (String(rec.memberId) !== id) continue;
    const d = String(rec.date);
    if (isAttendanceStatus(rec.overrideStatus)) continue;
    if (windowLeaves.some((l) => String(l.memberId) === id && String(l.startDate) <= d && String(l.endDate) >= d)) continue;
    const base = autoStatusFromPunch(rec.inTime, shift, rule);
    if (base === 'late') days.push({ date: d, status: 'late' });
  }
  return applyLatePenalty(days, rule);
}

export function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10);
}

/** Approved leave per date for one employee inside [start, end] (working days
 *  only: Sundays and company holidays are never marked absent). */
export function mapLeaveDates(empId: string, leaves: any[], start: string, end: string, holidays: Set<string>) {
  const map = new Map<string, any>();
  for (const leave of leaves) {
    if (String(leave.memberId) !== empId) continue;
    const from = String(leave.startDate) < start ? start : String(leave.startDate);
    const to = String(leave.endDate) > end ? end : String(leave.endDate);
    for (let d = from; d <= to; d = nextDay(d)) {
      const [y, m, day] = d.split('-').map(Number);
      const weekday = new Date(Date.UTC(y, m - 1, day, 12)).getUTCDay();
      if (weekday === 0 || holidays.has(d)) continue;
      if (!map.has(d)) map.set(d, leave);
    }
  }
  return map;
}
