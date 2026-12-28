import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { isValidDate, text } from './parse';
import { invalidateHumanResourcesCache } from './cache';
import { earlyMinutes, lateMinutes } from './shifts-parse';
import { effectiveShift, shiftJson } from './shifts';
import { holidayRuleFor } from './holidays';
import { punchesForDate } from './attendance-punch-service';
import { getPolicy } from './policy';
import { periodRange } from './policy-parse';
import {
  autoStatusFromPunch, isAttendanceStatus, resolveDayStatus,
} from './attendance-auto';
import {
  attendanceJson, hoursBetween, lateRuleFor, leaveOn, mapLeaveDates, memberLite, penaltyFor,
} from './attendance-day';
import { listLeaveTypes } from './leave-types';
import { logHr } from './audit';
import type { AttendanceStatus } from './types';

export { attendanceSummary } from './attendance-summary';
export { hoursBetween } from './attendance-day';

const PRESENT_STATUSES = ['present', 'late', 'short_leave'];

/** Approved leave map for one employee inside a window (kept here for the
 *  attendance record list; the Summary reads the same helper shape). */
export function leaveDatesInMonth(empId: string, leaves: any[], start: string, end: string, holidays: Set<string>) {
  return mapLeaveDates(empId, leaves, start, end, holidays);
}

export async function listAttendance(date: string) {
  const [employees, records, leaves, holiday, shifts, policy, leaveTypes] = await Promise.all([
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
    listLeaveTypes(),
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
    leaveTypes,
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
