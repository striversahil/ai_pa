import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { isValidDate, text } from './parse';
import { monthRange } from './calendar';
import { invalidateHumanResourcesCache } from './cache';
import { employeeDisplayName } from '../../shared/employee-name';
import { earlyMinutes, lateMinutes } from './shifts-parse';
import { effectiveShift, shiftJson } from './shifts';
import { holidayRuleFor, holidaySet } from './holidays';
import { punchesForDate } from './attendance-punch-service';
import { getPolicy } from './policy';
import { periodRange, policyApplies, type HrPolicy, type PolicyLateRule } from './policy-parse';
import {
  applyLatePenalty, autoStatusFromPunch, isAttendanceStatus, resolveDayStatus,
  type AutoDay,
} from './attendance-auto';
import { logHr } from './audit';
import type { AttendanceStatus } from './types';

function memberLite(row: any) {
  return {
    id: String(row.id), name: row.name, displayName: employeeDisplayName(row),
    employeeCode: row.employeeCode ?? null,
    designation: row.designation ?? null, department: row.department ?? null,
    photoUrl: row.photoUrl ?? null, active: row.active !== false,
  };
}

function attendanceJson(row: any) {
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
  };
}

export function hoursBetween(inTime: string | null, outTime: string | null): number {
  if (!inTime || !outTime) return 0;
  const [ih, im] = inTime.split(':').map(Number);
  const [oh, om] = outTime.split(':').map(Number);
  const mins = (oh * 60 + om) - (ih * 60 + im);
  return mins > 0 ? Math.round((mins / 60) * 100) / 100 : 0;
}

const PRESENT_STATUSES = ['present', 'late', 'short_leave'];

function lateRuleFor(policy: HrPolicy, employmentType: string | null): PolicyLateRule | null {
  return policyApplies(policy.lateRule, employmentType) ? policy.lateRule : null;
}

/** Approved leave covering a date (first match wins). */
function leaveOn(leaves: any[], memberId: string, date: string): any | null {
  for (const leave of leaves) {
    if (String(leave.memberId) !== memberId) continue;
    if (String(leave.startDate) <= date && String(leave.endDate) >= date) return leave;
  }
  return null;
}

/** Late-penalty map for one employee over the policy window. Only auto `late`
 *  days count (manual overrides and leave-covered dates never convert). */
function penaltyFor(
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

export async function listAttendance(date: string) {
  const [employees, records, leaves, holiday, shifts, policy] = await Promise.all([
    prisma.humanResourcesMember.findMany({
      where: { deleted: false, active: true }, orderBy: { order: 'asc' },
    }) as Promise<any[]>,
    prisma.humanResourcesAttendance.findMany({ where: { date, deleted: false } }) as Promise<any[]>,
    // Only APPROVED leave auto-populates attendance — a pending application
    // must never look like leave (migration 0153).
    prisma.humanResourcesLeave.findMany({ where: { deleted: false, status: 'approved' } }) as Promise<any[]>,
    holidayRuleFor(date),
    prisma.humanResourcesShift.findMany({ orderBy: { order: 'asc' } }) as Promise<any[]>,
    getPolicy(),
  ]);
  const win = periodRange(policy.lateRule.period, date);
  const [windowRecords, windowLeaves] = await Promise.all([
    prisma.humanResourcesAttendance.findMany({
      where: { date: { gte: win.start, lte: win.end }, deleted: false },
    }) as Promise<any[]>,
    prisma.humanResourcesLeave.findMany({
      where: { deleted: false, status: 'approved', startDate: { lte: win.end }, endDate: { gte: win.start } },
    }) as Promise<any[]>,
  ]);
  // Device evidence for the day: punches sit beside the frozen times.
  const evidence = await punchesForDate(date);
  const recordBy = new Map(records.map((r) => [String(r.memberId), r]));

  const rows = employees.map((emp) => {
    const id = String(emp.id);
    const record = recordBy.get(id);
    const leave = leaveOn(leaves, id, date);
    const shift = effectiveShift(emp, shifts);
    const rule = lateRuleFor(policy, emp.employmentType ?? null);
    const late = record ? lateMinutes(record.inTime, shift) : null;
    const early = record ? earlyMinutes(record.outTime, shift) : null;
    const autoStatus = record ? autoStatusFromPunch(record.inTime, shift, rule) : null;
    const penalty = penaltyFor(emp, policy, windowRecords, windowLeaves, shifts);
    const effectiveStatus = resolveDayStatus({
      date,
      inTime: record?.inTime ?? null,
      storedStatus: record?.status ?? null,
      overrideStatus: record?.overrideStatus ?? null,
      leave,
      shift,
      lateRule: rule,
      penalty,
    });
    return {
      member: memberLite(emp),
      // The window the employee is expected in (their own shift, else the
      // employment-type default, else the company default).
      shift: shift ? shiftJson(shift) : null,
      effectiveStatus,
      attendance: record ? {
        ...attendanceJson(record),
        lateMinutes: late,
        earlyMinutes: early,
        autoStatus,
        // Status after shift + policy + leave (or the HR override when set).
        effectiveStatus,
      } : null,
      // Empty when nobody punched from a phone.
      punches: evidence.get(id) ?? null,
      leave: leave ? {
        id: String(leave.id), leaveType: leave.leaveType, paid: leave.paid !== false,
        startDate: leave.startDate, endDate: leave.endDate, reason: leave.reason ?? null,
        durationType: leave.durationType ?? 'full_day',
        fromTime: leave.fromTime ?? null, toTime: leave.toTime ?? null,
      } : null,
      holiday: holiday ? { id: String(holiday.id), name: holiday.name } : null,
    };
  });
  const statusOf = (row: any) => String(row.effectiveStatus ?? row.attendance?.effectiveStatus ?? '');
  return {
    date,
    holiday: holiday ? { id: String(holiday.id), name: holiday.name } : null,
    rows,
    summary: {
      total: rows.length,
      marked: rows.filter((r) => !!r.attendance).length,
      present: rows.filter((r) => PRESENT_STATUSES.includes(statusOf(r))).length,
      late: rows.filter((r) => statusOf(r) === 'late').length,
      halfDay: rows.filter((r) => statusOf(r) === 'half_day').length,
      shortLeave: rows.filter((r) => statusOf(r) === 'short_leave').length,
      absent: rows.filter((r) => statusOf(r) === 'absent').length,
      leave: rows.filter((r) => !!r.leave).length,
      holiday: holiday ? 1 : 0,
    },
  };
}

/**
 * HR attendance adjustment. Check-in / check-out times are device-punch only
 * and are never written here (any inTime/outTime sent by an old screen is
 * ignored). A status override REQUIRES a remark; sending status=null clears
 * the override so the day falls back to the auto-derived status.
 */
export async function saveAttendance(input: unknown, actor: string | null) {
  const warnings: string[] = [];
  const rawList = (Array.isArray(input) ? input : []).filter((row) => {
    const status = String((row as any)?.status ?? '');
    if (status !== 'holiday') return true;
    warnings.push('Holiday is decided in the holiday calendar — the holiday attendance row was skipped');
    return false;
  });
  if (rawList.length > 500) throw new HrError('too many attendance rows');
  const rows = rawList.map((raw: any) => {
    const memberId = text(raw?.memberId, 100);
    if (!memberId) throw new HrError('memberId is required');
    const date = String(raw?.date ?? '').slice(0, 10);
    if (!isValidDate(date)) throw new HrError('date must be YYYY-MM-DD');
    const rawStatus = raw?.status === undefined || raw?.status === null || String(raw.status).trim() === ''
      ? null : String(raw.status).trim();
    if (rawStatus !== null && !isAttendanceStatus(rawStatus)) {
      throw new HrError('status must be present|late|half_day|short_leave|absent');
    }
    const remark = text(raw?.remark ?? raw?.notes ?? raw?.adjustRemark, 1000);
    if (rawStatus !== null && !remark) {
      throw new HrError('A remark is required to adjust attendance status');
    }
    return { memberId, date, overrideStatus: rawStatus as AttendanceStatus | null, remark };
  });
  if (!rows.length) return { saved: 0, warnings };

  const memberIds = [...new Set(rows.map((r) => r.memberId))];
  const [members, shifts, policy] = await Promise.all([
    prisma.humanResourcesMember.findMany({
      where: { id: { in: memberIds }, deleted: false },
    }) as Promise<any[]>,
    prisma.humanResourcesShift.findMany({ orderBy: { order: 'asc' } }) as Promise<any[]>,
    getPolicy(),
  ]);
  if (members.length !== memberIds.length) throw new HrError('one or more employees were not found');
  const memberBy = new Map(members.map((row) => [String(row.id), row]));

  let saved = 0;
  for (const row of rows) {
    const member = memberBy.get(String(row.memberId));
    const shift = effectiveShift(member, shifts);
    const rule = lateRuleFor(policy, member?.employmentType ?? null);
    const existing: any = await prisma.humanResourcesAttendance.findFirst({
      where: { memberId: row.memberId, date: row.date },
    });
    if (row.overrideStatus === null) {
      // Reset to auto — nothing to clear when the day has no row yet.
      if (!existing) continue;
      const autoStatus = autoStatusFromPunch(existing.inTime, shift, rule);
      await prisma.humanResourcesAttendance.update({
        where: { id: existing.id },
        data: {
          overrideStatus: null,
          adjustRemark: row.remark || null,
          adjustedBy: actor,
          // Good auto status wins; a legacy no-punch row keeps its stored status.
          status: autoStatus ?? existing.status ?? 'present',
          deleted: false,
          updatedBy: actor,
        },
      });
    } else if (existing) {
      await prisma.humanResourcesAttendance.update({
        where: { id: existing.id },
        data: {
          overrideStatus: row.overrideStatus,
          adjustRemark: row.remark,
          adjustedBy: actor,
          status: row.overrideStatus,
          deleted: false,
          updatedBy: actor,
        },
      });
    } else {
      await prisma.humanResourcesAttendance.create({
        data: {
          memberId: row.memberId,
          date: row.date,
          inTime: null,
          outTime: null,
          status: row.overrideStatus,
          overrideStatus: row.overrideStatus,
          adjustRemark: row.remark,
          adjustedBy: actor,
          notes: row.remark,
          createdBy: actor,
          updatedBy: actor,
        },
      });
    }
    saved += 1;
    await logHr({
      entityType: 'attendance', entityId: `${String(row.memberId)}|${String(row.date)}`,
      refId: String(row.memberId), refLabel: String(member?.name ?? `${String(row.date)}`),
      eventType: 'hr.attendance_adjusted', actorName: actor ?? undefined, source: 'UI',
      from: String(existing?.overrideStatus ?? existing?.status ?? 'auto'),
      to: row.overrideStatus ?? 'auto',
      note: row.remark || undefined,
    }).catch(() => {});
  }
  await invalidateHumanResourcesCache();
  return { saved, warnings };
}

/** Approved leave per date for one employee inside a month (working days only:
 *  Sundays and company holidays are never marked absent). */
function leaveDatesInMonth(empId: string, leaves: any[], start: string, end: string, holidays: Set<string>) {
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

function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10);
}

export async function attendanceSummary(month: string) {
  const { start, end } = monthRange(month);
  const [employees, records, leaves, holidays, shifts, policy] = await Promise.all([
    prisma.humanResourcesMember.findMany({
      where: { deleted: false, active: true }, orderBy: { order: 'asc' },
    }) as Promise<any[]>,
    prisma.humanResourcesAttendance.findMany({
      where: { date: { gte: start, lte: end }, deleted: false },
    }) as Promise<any[]>,
    prisma.humanResourcesLeave.findMany({ where: { deleted: false, status: 'approved' } }) as Promise<any[]>,
    holidaySet(start, end),
    prisma.humanResourcesShift.findMany({ orderBy: { order: 'asc' } }) as Promise<any[]>,
    getPolicy(),
  ]);
  const win = periodRange(policy.lateRule.period, start);
  const needWindow = win.start < start || win.end > end;
  const [windowRecords, windowLeaves] = needWindow
    ? await Promise.all([
      prisma.humanResourcesAttendance.findMany({
        where: { date: { gte: win.start, lte: win.end }, deleted: false },
      }) as Promise<any[]>,
      prisma.humanResourcesLeave.findMany({
        where: { deleted: false, status: 'approved', startDate: { lte: win.end }, endDate: { gte: win.start } },
      }) as Promise<any[]>,
    ])
    : [records, leaves];
  const holidayDates = holidays;
  return employees.map((emp) => {
    const id = String(emp.id);
    const mine = records.filter((r) => String(r.memberId) === id);
    const recordBy = new Map(mine.map((r) => [String(r.date), r]));
    const leaveBy = leaveDatesInMonth(id, leaves, start, end, holidayDates);
    const penalty = penaltyFor(emp, policy, windowRecords, windowLeaves, shifts);
    const shift = effectiveShift(emp, shifts);
    const rule = lateRuleFor(policy, emp.employmentType ?? null);
    const counts: Record<string, number> = {};
    // Every date in the month that carries a record or an approved leave.
    const dates = new Set<string>([...recordBy.keys(), ...leaveBy.keys()]);
    for (const date of dates) {
      const record = recordBy.get(date);
      const leave = leaveBy.get(date) ?? null;
      const effective = resolveDayStatus({
        date,
        inTime: record?.inTime ?? null,
        storedStatus: record?.status ?? null,
        overrideStatus: record?.overrideStatus ?? null,
        leave,
        shift,
        lateRule: rule,
        penalty,
      });
      if (effective) counts[effective] = (counts[effective] ?? 0) + 1;
    }
    const count = (statuses: string[]) => statuses.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
    const leaveDays = leaves.filter((l) => String(l.memberId) === id
      && String(l.endDate) >= start && String(l.startDate) <= end)
      .reduce((sum, l) => sum + Number(l.days || 0), 0);
    return {
      member: memberLite(emp),
      present: count(PRESENT_STATUSES),
      late: count(['late']),
      halfDay: count(['half_day']),
      shortLeave: count(['short_leave']),
      absent: count(['absent']),
      // Holiday days are calendar facts, never attendance rows.
      holiday: holidayDates.size,
      leaveDays,
      hours: Math.round(mine.reduce((sum, r) => sum + hoursBetween(r.inTime, r.outTime), 0) * 100) / 100,
      marked: mine.length,
    };
  });
}
