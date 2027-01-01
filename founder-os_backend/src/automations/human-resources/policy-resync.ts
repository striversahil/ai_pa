// policy-resync.ts — Controller option: recalculate stored `paidDays` on
// already-approved leaves for one month under the CURRENT policy.
//
// Policy saves always change future approvals and the live Attendance Summary
// immediately; already-approved rows keep their decision-time snapshot until
// HR explicitly previews/applies this re-sync.
import { prisma } from '../../shared/prisma';
import { getD1Database } from '../../shared/prisma-d1';
import { employeeDisplayName, employeeLegalName } from '../../shared/employee-name';
import { HrError } from './errors';
import { normalizeMonth, istMonthStr } from './parse';
import { monthRange } from './calendar';
import {
  allocatePaidDaysValue, getPolicy,
} from './policy';
import { allowanceFor } from './policy-eval';
import { periodRange, type HrPolicy } from './policy-parse';
import { listLeaveTypes } from './leave-types';
import { invalidateHumanResourcesCache } from './cache';
import { logLeaveResync, logLeaveResyncBatch } from './audit';

function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function paidValue(row: any): number {
  if (row.paidDays === null || row.paidDays === undefined) return row.paid !== false ? Number(row.days) || 0 : 0;
  return Number(row.paidDays) || 0;
}

function samePaid(a: unknown, b: unknown): boolean {
  const an = a === null || a === undefined ? null : round2(Number(a));
  const bn = b === null || b === undefined ? null : round2(Number(b));
  return an === bn;
}

function resyncWindow(policy: HrPolicy, start: string, end: string): { start: string; end: string } {
  let min = start;
  let max = end;
  for (const row of policy.leaveAllowances) {
    const win = periodRange(row.period === 'year' ? 'year' : 'month', start);
    if (win.start < min) min = win.start;
    const winEnd = periodRange(row.period === 'year' ? 'year' : 'month', end).end;
    if (winEnd > max) max = winEnd;
  }
  return { start: min, end: max };
}

export async function previewAllowanceResync(monthInput?: unknown) {
  const month = normalizeMonth(monthInput, istMonthStr());
  const { start, end } = monthRange(month);
  const [policy, leaveTypes, allLeaves] = await Promise.all([
    getPolicy(),
    listLeaveTypes(),
    prisma.humanResourcesLeave.findMany({
      where: {
        deleted: false,
        status: 'approved',
        startDate: { gte: start, lte: end },
      },
      orderBy: [{ startDate: 'asc' }],
    }) as Promise<any[]>,
  ]);
  const targetIds = new Set(allLeaves.map((row) => String(row.id)));
  const memberIds = [...new Set(allLeaves.map((row) => String(row.memberId)))];
  const members = memberIds.length
    ? (await prisma.humanResourcesMember.findMany({ where: { id: { in: memberIds } } })) as any[]
    : [];
  const memberById = new Map(members.map((row) => [String(row.id), row]));
  const typeName = new Map(leaveTypes.map((row) => [row.code, row.name]));
  const window = resyncWindow(policy, start, end);
  // Usage groups need every approved leave whose startDate falls in the same
  // policy period, even if that leave is outside the selected month.
  const groupLeaves = targetIds.size
    ? ((await prisma.humanResourcesLeave.findMany({
      where: {
        deleted: false,
        status: 'approved',
        startDate: { gte: window.start, lte: window.end },
      },
      orderBy: [{ startDate: 'asc' }],
    })) as any[]).filter((row) => targetIds.has(String(row.id))
      || memberIds.includes(String(row.memberId)))
    : [];

  const groups = new Map<string, any[]>();

  const rows = allLeaves.map((leave) => {
    const member = memberById.get(String(leave.memberId));
    const employmentType = member?.employmentType ?? null;
    const allowance = allowanceFor(policy, String(leave.leaveType ?? 'other'), employmentType);
    const currentPaidDays = leave.paidDays === null || leave.paidDays === undefined ? null : round2(Number(leave.paidDays));
    let nextPaidDays: number | null = null;
    let note: string | null = null;
    let allowanceLabel: string | null = null;
    if (!allowance) {
      nextPaidDays = null;
      note = 'No allowance — leave\'s own paid/unpaid flag applies';
    } else {
      const win = periodRange(allowance.period === 'year' ? 'year' : 'month', String(leave.startDate));
      const sameGroup = groupLeaves
        .filter((row) => String(row.memberId) === String(leave.memberId)
          && String(row.leaveType ?? 'other') === String(leave.leaveType ?? 'other')
          && String(row.startDate) >= win.start && String(row.startDate) <= win.end)
        .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || String(a.id).localeCompare(String(b.id)));
      const gkey = `${String(leave.memberId)}|${String(leave.leaveType ?? 'other')}|${win.start}`;
      let cached = groups.get(gkey);
      if (!cached) {
        cached = [];
        let usedPaid = 0;
        for (const row of sameGroup) {
          const isTarget = targetIds.has(String(row.id));
          const value = isTarget ? (allocatePaidDaysValue(allowance, Number(row.days) || 0, usedPaid) ?? 0) : null;
          cached.push({ row, next: value });
          usedPaid += isTarget ? (value as number) : paidValue(row);
        }
        groups.set(gkey, cached);
      }
      const hit = (cached as any[]).find((item) => String(item.row.id) === String(leave.id));
      nextPaidDays = hit ? hit.next : (allocatePaidDaysValue(allowance, Number(leave.days) || 0, 0) ?? 0);
      allowanceLabel = allowance.paid
        ? `Paid · ${allowance.paidDaysPerPeriod} day(s) per ${allowance.period === 'year' ? 'year' : 'month'}`
        : `Unpaid · ${allowance.period === 'year' ? 'year' : 'month'}`
            + (allowance.maxDaysPerPeriod > 0 ? ` · cap ${allowance.maxDaysPerPeriod}` : '');
    }
    return {
      id: String(leave.id),
      memberId: String(leave.memberId),
      memberName: member ? employeeDisplayName(member) : '',
      // HR dashboard always shows the legal name; every other surface uses memberName.
      memberLegalName: member ? employeeLegalName(member) : '',
      leaveType: String(leave.leaveType ?? 'other'),
      leaveTypeName: typeName.get(String(leave.leaveType ?? 'other')) ?? String(leave.leaveType ?? 'other'),
      startDate: String(leave.startDate),
      endDate: String(leave.endDate),
      days: Number(leave.days) || 0,
      durationType: String(leave.durationType ?? 'full_day'),
      currentPaidDays,
      nextPaidDays,
      changed: !samePaid(currentPaidDays, nextPaidDays),
      note,
      allowanceLabel,
    };
  });

  rows.sort((a, b) => (a.memberLegalName || a.memberName).localeCompare(b.memberLegalName || b.memberName) || a.startDate.localeCompare(b.startDate));
  return {
    month,
    from: start,
    to: end,
    rows,
    summary: { total: rows.length, changed: rows.filter((row) => row.changed).length },
  };
}

export async function applyAllowanceResync(monthInput: unknown, actor: string | null) {
  const preview = await previewAllowanceResync(monthInput);
  const changed = preview.rows.filter((row) => row.changed);
  if (!changed.length) return { ...preview, applied: 0 };
  const updates = changed.map((row) => ({ id: row.id, paidDays: row.nextPaidDays }));
  const model: any = (prisma as any).humanResourcesLeave;
  const db = getD1Database();
  const audit = { month: preview.month, changed: changed.length, actor };
  if (db && typeof model.updateStatement === 'function') {
    const statements = updates.map((row) => {
      const stmt = model.updateStatement({
        where: { id: row.id },
        data: { paidDays: row.paidDays, updatedBy: actor },
      });
      return db.prepare(stmt.sql).bind(...stmt.params);
    });
    await logLeaveResyncBatch(db, statements, audit);
  } else {
    for (const row of updates) {
      await model.update({ where: { id: row.id }, data: { paidDays: row.paidDays, updatedBy: actor } });
    }
    await logLeaveResync(audit).catch(() => {});
  }
  await invalidateHumanResourcesCache();
  const fresh = await previewAllowanceResync(preview.month);
  return { ...fresh, applied: changed.length };
}
