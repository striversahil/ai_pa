// attendance-summary.ts — one Attendance Summary engine for the HR Summary tab
// (custom from→to range) and the employee performance card (one month).
//
// Every day resolves through the same pipeline as Records/attendance:
// approved leave > HR override > punch + shift + policy > legacy stored status.
// Allowance vs extra is computed per POLICY PERIOD (month/year) using the
// Controller leave types and the company policy.
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { isValidDate, istDateStr } from './parse';
import { eachDate, isWeeklyOff, monthRange } from './calendar';
import { holidaySet } from './holidays';
import { effectiveShift, shiftJson } from './shifts';
import { getPolicy } from './policy';
import { allowanceDayCap, periodRange, policyApplies, type PolicyPeriod } from './policy-parse';
import { allowanceFor, leaveDayPaid } from './policy-eval';
import { autoStatusFromPunch, isAttendanceStatus } from './attendance-auto';
import { hoursBetween, lateRuleFor, mapLeaveDates, memberLite } from './attendance-day';
import { averageHours, extraDateSet, leaveDurationWeight, periodWindows, rangeDayCount, round2, splitMetric } from './attendance-range';
import { listLeaveTypes } from './leave-types';

interface RangeInput { from?: string; to?: string; month?: string }

function resolveRange(input: RangeInput, today: string): { from: string; to: string } {
  let from = String(input.from ?? '').slice(0, 10);
  let to = String(input.to ?? '').slice(0, 10);
  if (!isValidDate(from) || !isValidDate(to)) {
    const month = String(input.month ?? '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) {
      const range = monthRange(month);
      from = range.start;
      to = range.end;
    } else {
      from = `${today.slice(0, 7)}-01`;
      to = today;
    }
  }
  if (from > to) [from, to] = [to, from];
  if (rangeDayCount(from, to) > 366) throw new HrError('Summary range cannot exceed 366 days');
  return { from, to };
}

function earliestWindowStart(periods: PolicyPeriod[], from: string): string {
  let min = from;
  for (const period of new Set(periods)) {
    const win = periodRange(period, from);
    if (win.start < min) min = win.start;
  }
  return min;
}

function withinEmployment(member: any, date: string): boolean {
  const join = member?.joiningDate ? String(member.joiningDate).slice(0, 10) : '';
  const exit = member?.exitDate ? String(member.exitDate).slice(0, 10) : '';
  if (isValidDate(join) && date < join) return false;
  if (isValidDate(exit) && date > exit) return false;
  return true;
}

function countInRange(set: Set<string>, expected: Set<string>): number {
  let count = 0;
  for (const date of set) if (expected.has(date)) count += 1;
  return count;
}

export async function attendanceRangeSummary(input: RangeInput = {}) {
  const today = istDateStr();
  const { from, to } = resolveRange(input ?? {}, today);
  const effectiveEnd = to < today ? to : today;
  const hasDays = from <= effectiveEnd;
  const policy = await getPolicy();
  const leaveTypes = await listLeaveTypes();
  const periods: PolicyPeriod[] = [
    policy.lateRule.period, policy.shortLeave.period,
    ...policy.leaveAllowances.map((row) => row.period),
  ];
  const fetchStart = hasDays ? earliestWindowStart(periods, from) : from;
  const fetchEnd = hasDays ? effectiveEnd : from;
  const holidayEnd = to > today ? to : today;
  const [employees, records, leaves, holidays, shifts] = await Promise.all([
    prisma.humanResourcesMember.findMany({
      where: { deleted: false, active: true }, orderBy: { order: 'asc' },
    }) as Promise<any[]>,
    prisma.humanResourcesAttendance.findMany({
      where: { date: { gte: fetchStart, lte: fetchEnd }, deleted: false },
    }) as Promise<any[]>,
    prisma.humanResourcesLeave.findMany({
      where: {
        deleted: false, status: 'approved',
        startDate: { lte: fetchEnd }, endDate: { gte: fetchStart },
      },
    }) as Promise<any[]>,
    holidaySet(fetchStart, holidayEnd > fetchStart ? holidayEnd : fetchStart),
    prisma.humanResourcesShift.findMany({ orderBy: { order: 'asc' } }) as Promise<any[]>,
  ]);
  const holidayDatesInRange = eachDate(from, to).filter((date) => holidays.has(date)).length;
  const typeCodes = leaveTypes.map((row) => row.code);

  const rows = employees.map((emp) => {
    const id = String(emp.id);
    const employmentType = emp.employmentType ?? null;
    const shift = effectiveShift(emp, shifts);
    const rule = lateRuleFor(policy, employmentType);
    const mineRecords = records.filter((row) => String(row.memberId) === id);
    const recordByDate = new Map<string, any>();
    for (const rec of mineRecords) recordByDate.set(String(rec.date), rec);
    const leaveByDate = mapLeaveDates(id, leaves, fetchStart, fetchEnd, holidays);
    const expectedDates = hasDays
      ? eachDate(from, effectiveEnd).filter((date) => !isWeeklyOff(date) && !holidays.has(date) && withinEmployment(emp, date))
      : [];
    const expectedSet = new Set(expectedDates);

    // ── Late allowance: per policy period, chronological extras ────────────
    const lateDays = new Set<string>();
    const lateExtra = new Set<string>();
    const lateWindows = hasDays ? periodWindows(policy.lateRule.period, from, effectiveEnd) : [];
    for (const window of lateWindows) {
      const end = window.end < effectiveEnd ? window.end : effectiveEnd;
      const displayLate: string[] = [];
      for (const rec of mineRecords) {
        const d = String(rec.date);
        if (d < window.start || d > end) continue;
        if (isWeeklyOff(d) || holidays.has(d) || !withinEmployment(emp, d)) continue;
        if (leaveByDate.has(d)) continue;
        if (isAttendanceStatus(rec.overrideStatus)) {
          if (rec.overrideStatus === 'late') { lateDays.add(d); displayLate.push(d); }
          continue;
        }
        const base = autoStatusFromPunch(rec.inTime, shift, rule);
        if (base === 'late') {
          lateDays.add(d);
          displayLate.push(d);
        } else if (!rec.inTime && rec.status === 'late') {
          lateDays.add(d);
          displayLate.push(d);
        }
      }
      const extras = extraDateSet([...new Set(displayLate)].sort(), rule ? rule.allowedLates : 0);
      for (const date of extras) lateExtra.add(date);
    }
    const lateTaken = countInRange(lateDays, expectedSet);
    const lateExtraCount = countInRange(lateExtra, expectedSet);

    // ── Short-leave allowance: per policy period ───────────────────────────
    const shortDays = new Set<string>();
    const shortExtra = new Set<string>();
    const shortRule = policyApplies(policy.shortLeave, employmentType) ? policy.shortLeave : null;
    const shortWindows = hasDays ? periodWindows(policy.shortLeave.period, from, effectiveEnd) : [];
    for (const window of shortWindows) {
      const end = window.end < effectiveEnd ? window.end : effectiveEnd;
      const candidates = new Set<string>();
      for (const rec of mineRecords) {
        const d = String(rec.date);
        if (d < window.start || d > end) continue;
        if (isWeeklyOff(d) || holidays.has(d) || !withinEmployment(emp, d)) continue;
        candidates.add(d);
      }
      for (const [date, leave] of leaveByDate) {
        if (date < window.start || date > end) continue;
        if (String(leave.durationType ?? 'full_day') === 'short') candidates.add(date);
      }
      const shortHere: string[] = [];
      for (const d of [...candidates].sort()) {
        const leave = leaveByDate.get(d);
        if (leave) {
          if (String(leave.durationType ?? 'full_day') === 'short') shortHere.push(d);
          continue;
        }
        const rec = recordByDate.get(d);
        if (!rec) continue;
        let status: string | null = null;
        if (isAttendanceStatus(rec.overrideStatus)) status = rec.overrideStatus;
        else {
          const auto = autoStatusFromPunch(rec.inTime, shift, rule);
          if (auto) status = auto;
          else status = isAttendanceStatus(rec.status) ? rec.status : null;
        }
        if (status === 'short_leave') shortHere.push(d);
      }
      for (const d of shortHere) shortDays.add(d);
      const extras = extraDateSet(shortHere, shortRule ? shortRule.maxPerPeriod : 0);
      for (const d of extras) shortExtra.add(d);
    }
    const shortTaken = countInRange(shortDays, expectedSet);
    const shortExtraCount = countInRange(shortExtra, expectedSet);

    // ── Leave by Controller type (approved leave, working dates) ───────────
    const codes = [...typeCodes];
    for (const leave of leaves) {
      if (String(leave.memberId) !== id) continue;
      const code = String(leave.leaveType ?? 'other');
      if (!codes.includes(code)) codes.push(code);
    }
    let leaveDays = 0;
    const leave = codes.map((code) => {
      const allowance = allowanceFor(policy, code, employmentType);
      const cap = allowanceDayCap(allowance);
      const windows = !hasDays ? [] : allowance && cap > 0
        ? periodWindows(allowance.period, from, effectiveEnd)
        : [{ start: from, end: effectiveEnd }];
      let taken = 0;
      let extra = 0;
      let paidTaken = 0;
      let unpaidTaken = 0;
      for (const window of windows) {
        const end = window.end < effectiveEnd ? window.end : effectiveEnd;
        const entries: Array<{ date: string; leave: any }> = [];
        for (const [date, row] of leaveByDate) {
          if (String(row.leaveType ?? 'other') !== code) continue;
          if (date < window.start || date > end) continue;
          if (!withinEmployment(emp, date)) continue;
          if (leaveDurationWeight(row.durationType) <= 0) continue;
          entries.push({ date, leave: row });
        }
        entries.sort((a, b) => a.date.localeCompare(b.date));
        let cum = 0;
        for (const item of entries) {
          const weight = leaveDurationWeight(item.leave.durationType);
          const allowedPart = cap > 0 ? Math.min(weight, Math.max(0, cap - cum)) : weight;
          const extraPart = weight - allowedPart;
          cum += weight;
          if (item.date < from || !expectedSet.has(item.date)) continue;
          taken += weight;
          extra += extraPart;
          const paid = leaveDayPaid(item.leave, item.date, holidays);
          if (paid) paidTaken += weight;
          else unpaidTaken += weight;
        }
      }
      leaveDays += taken;
      return {
        leaveType: code,
        taken: round2(taken),
        allowed: round2(taken - extra),
        extra: round2(extra),
        paidTaken: round2(paidTaken),
        unpaidTaken: round2(unpaidTaken),
        allowance: allowance ? {
          paid: allowance.paid,
          period: allowance.period,
          paidDays: allowance.paidDaysPerPeriod,
          maxDays: allowance.maxDaysPerPeriod,
          cap,
        } : null,
      };
    });

    // ── Day buckets (leave > override > auto > legacy) ────────────────────
    const notMarkedDates: string[] = [];
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    for (const date of expectedDates) {
      if (leaveByDate.has(date)) continue; // approved leave shown in Leave columns
      const rec = recordByDate.get(date);
      if (!rec) {
        if (date < today) notMarkedDates.push(date);
        continue;
      }
      let status: string | null = null;
      if (isAttendanceStatus(rec.overrideStatus)) status = rec.overrideStatus;
      else {
        const auto = autoStatusFromPunch(rec.inTime, shift, rule);
        if (auto) status = auto;
        else status = isAttendanceStatus(rec.status) ? rec.status : null;
      }
      if (status === 'present') present += 1;
      else if (status === 'half_day') halfDay += 1;
      else if (status === 'absent') absent += 1;
    }

    // ── Hours + marked days ────────────────────────────────────────────────
    let hours = 0;
    let fullPunchedDays = 0;
    const rangeRecords = mineRecords.filter((rec) => {
      const d = String(rec.date);
      return d >= from && d <= effectiveEnd;
    });
    for (const rec of rangeRecords) {
      if (!rec.inTime || !rec.outTime) continue;
      const h = hoursBetween(rec.inTime, rec.outTime);
      if (h > 0) { hours += h; fullPunchedDays += 1; }
    }
    hours = round2(hours);

    return {
      member: memberLite(emp),
      shift: shift ? shiftJson(shift) : null,
      present,
      late: splitMetric(lateTaken, lateExtraCount),
      shortLeave: splitMetric(shortTaken, shortExtraCount),
      halfDay,
      absent,
      holiday: holidayDatesInRange,
      notMarked: notMarkedDates.length,
      notMarkedDates,
      leave,
      leaveDays: round2(leaveDays),
      hours,
      fullPunchedDays,
      avgHours: averageHours(hours, fullPunchedDays),
      marked: rangeRecords.length,
    };
  });

  return { from, to, today, policy, leaveTypes, rows };
}

/** Legacy month summary shape used by the employee card (one month). */
export async function attendanceSummary(month: string) {
  const out = await attendanceRangeSummary({ month });
  return out.rows.map((row) => ({
    member: row.member,
    present: row.present + row.late.taken + row.shortLeave.taken,
    late: row.late.taken,
    halfDay: row.halfDay,
    shortLeave: row.shortLeave.taken,
    absent: row.absent,
    holiday: row.holiday,
    leaveDays: row.leaveDays,
    hours: row.hours,
    marked: row.marked,
  }));
}
