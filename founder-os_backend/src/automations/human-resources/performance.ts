// performance.ts — per-employee performance + delegation view for the
// employee card. Read-only: attendance/leave summary for a month, task stats,
// and every task the employee is part of (who delegated what to whom and what
// the status is now).
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { istDateStr, istMonthStr, istTimeStr, isValidDate, isTaskOverdue as isOverdueTask, normalizeMonth, taskSort } from './parse';
import { monthRange } from './calendar';
import { attendanceSummary } from './attendance';
import { listLeaveTypes } from './leave-types';
import { displayNameForLabel, employeeDisplayName, employeeLegalName, legalNameForLabel } from '../../shared/employee-name';
import { loadDisplayNameIndex } from '../../shared/employee-name-store';
import { listLogsForTasks, latestDoneDates } from './task-logs';

function emptyAttendance() {
  return { present: 0, late: 0, halfDay: 0, shortLeave: 0, absent: 0, leaveDays: 0, holiday: 0, hours: 0, marked: 0 };
}

export async function memberPerformance(memberId: string, monthInput?: unknown) {
  const month = normalizeMonth(monthInput, istMonthStr());
  const id = String(memberId);
  const member: any = await prisma.humanResourcesMember.findUnique({ where: { id } });
  if (!member || member.deleted) throw new HrError('employee not found', 404);
  const { start, end } = monthRange(month);
  const today = istDateStr();
  const nowTime = istTimeStr();
  const [summaryRows, leaveRows, taskRows, names, leaveTypes] = await Promise.all([
    attendanceSummary(month).catch(() => [] as any[]),
    prisma.humanResourcesLeave.findMany({
      where: { memberId: id, deleted: false, startDate: { lte: end }, endDate: { gte: start } },
      orderBy: [{ startDate: 'desc' }],
    }) as Promise<any[]>,
    prisma.humanResourcesTask.findMany({
      where: {
        deleted: false,
        OR: [
          { assignedToId: id },
          { createdByMemberId: id },
          // Legacy self tasks predate createdByMemberId: origin self + assignee.
          { AND: [{ origin: 'self' }, { assignedToId: id }] },
        ],
      },
      include: { assignedTo: true },
      orderBy: [{ updatedAt: 'desc' }],
      take: 300,
    }) as Promise<any[]>,
    loadDisplayNameIndex(),
    listLeaveTypes(),
  ]);

  const summary = (summaryRows as any[]).find((r) => String(r?.member?.id) === id);
  const attendance = summary ? {
    present: Number(summary.present) || 0,
    late: Number(summary.late) || 0,
    halfDay: Number(summary.halfDay) || 0,
    shortLeave: Number(summary.shortLeave) || 0,
    absent: Number(summary.absent) || 0,
    leaveDays: Number(summary.leaveDays) || 0,
    holiday: Number(summary.holiday) || 0,
    hours: Number(summary.hours) || 0,
    marked: Number(summary.marked) || 0,
  } : emptyAttendance();

  const assigned = taskRows.filter((t) => String(t.assignedToId ?? '') === id);
  const doneIds = assigned.filter((t) => String(t.status) === 'done').map((t) => String(t.id));
  const doneDates = await latestDoneDates(doneIds).catch(() => new Map<string, string>());
  let doneOnTime = 0;
  let doneLate = 0;
  for (const task of assigned) {
    if (String(task.status) !== 'done') continue;
    const at = doneDates.get(String(task.id)) ?? (task.updatedAt ? String(task.updatedAt) : '');
    const day = at && isValidDate(String(at).slice(0, 10)) ? String(at).slice(0, 10) : istDateStr(new Date(at || Date.now()));
    const due = String(task.dueDate ?? '');
    if (!due) continue;
    if (day <= due) doneOnTime += 1;
    else doneLate += 1;
  }
  const taskLogs = await listLogsForTasks(taskRows.map((t) => String(t.id)), 2000);
  const latestByTask = new Map<string, any>();
  for (const log of taskLogs as any[]) {
    const key = String(log.taskId);
    if (!latestByTask.has(key)) latestByTask.set(key, log);
  }
  const assignedIds = new Set(assigned.map((t) => String(t.id)));
  const updates = (taskLogs as any[]).filter((l) => assignedIds.has(String(l.taskId))).length;
  const open = assigned.filter((t) => String(t.status) !== 'done').length;
  const done = doneIds.length;
  const overdue = assigned.filter((t) => isOverdueTask(t as any, today, nowTime)).length;

  // Display names for every member referenced by the delegation rows.
  const refIds = new Set<string>();
  for (const t of taskRows) {
    if (t.createdByMemberId) refIds.add(String(t.createdByMemberId));
    if (t.assignedToId) refIds.add(String(t.assignedToId));
  }
  const refMembers = refIds.size
    ? (await prisma.humanResourcesMember.findMany({ where: { id: { in: [...refIds] } } })) as any[]
    : [];
  const memberById = new Map(refMembers.map((row) => [String(row.id), row]));
  const nameOfMember = (mid: unknown) => {
    const row = memberById.get(String(mid ?? ''));
    return row ? employeeDisplayName(row) : '';
  };
  const legalNameOfMember = (mid: unknown) => {
    const row = memberById.get(String(mid ?? ''));
    return row ? employeeLegalName(row) : '';
  };
  const nameFor = (value: any) => displayNameForLabel(names, value);
  const legalFor = (value: any) => legalNameForLabel(names, value);

  const selfName = employeeDisplayName(member);
  const selfLegalName = employeeLegalName(member);
  const delegations = [...taskRows]
    .sort((a, b) => {
      const ua = String(a.updatedAt ?? '');
      const ub = String(b.updatedAt ?? '');
      if (ua !== ub) return ub.localeCompare(ua);
      return taskSort(a, b);
    })
    .map((t) => {
      const origin = t.origin === 'self' ? 'self' : t.origin === 'peer' ? 'peer' : 'hr';
      const creatorMemberId = t.createdByMemberId ? String(t.createdByMemberId) : null;
      let fromName = '';
      let fromLegalName = '';
      if (creatorMemberId) {
        fromName = nameOfMember(creatorMemberId);
        fromLegalName = legalNameOfMember(creatorMemberId);
      } else if (origin === 'self' && String(t.assignedToId ?? '') === id) {
        fromName = selfName;
        fromLegalName = selfLegalName;
      } else {
        const fallback = origin === 'hr' ? 'HR' : selfName;
        const legalFallback = origin === 'hr' ? 'HR' : selfLegalName;
        fromName = nameFor(t.createdBy) || fallback;
        fromLegalName = legalFor(t.createdBy) || legalFallback;
      }
      const toMember = t.assignedTo ?? memberById.get(String(t.assignedToId ?? ''));
      const toName = toMember ? employeeDisplayName(toMember) : (String(t.assignedToId ?? '') === id ? selfName : 'Unassigned');
      const toLegalName = toMember ? employeeLegalName(toMember) : (String(t.assignedToId ?? '') === id ? selfLegalName : 'Unassigned');
      const latest = latestByTask.get(String(t.id));
      return {
        id: String(t.id),
        title: String(t.title ?? ''),
        description: t.description ?? null,
        origin,
        fromMemberId: creatorMemberId,
        fromName,
        fromLegalName,
        toMemberId: t.assignedToId ? String(t.assignedToId) : null,
        toName,
        toLegalName,
        dueDate: t.dueDate ?? null,
        dueTime: t.dueTime ?? null,
        priority: t.priority ?? 'normal',
        status: t.status ?? 'pending',
        overdue: isOverdueTask(t as any, today, nowTime),
        latestRemark: latest?.remark ?? t.remark ?? null,
        latestAt: latest?.createdAt ?? t.updatedAt ?? null,
        latestAuthor: latest?.authorName ? nameFor(latest.authorName) : null,
        latestAuthorLegal: latest?.authorName ? legalFor(latest.authorName) : null,
        createdAt: t.createdAt ?? null,
        updatedAt: t.updatedAt ?? null,
      };
    });

  return {
    month,
    member: {
      id,
      name: String(member.name ?? ''),
      displayName: selfName,
      designation: member.designation ?? null,
      department: member.department ?? null,
      employeeCode: member.employeeCode ?? null,
      photoUrl: member.photoUrl ?? null,
      joiningDate: member.joiningDate ?? null,
      exitDate: member.exitDate ?? null,
      employmentType: member.employmentType ?? null,
      shiftId: member.shiftId ?? null,
      active: member.active !== false,
    },
    attendance,
    leaveTypes,
    leaves: (leaveRows as any[]).map((row) => ({
      id: String(row.id),
      leaveType: row.leaveType ?? 'other',
      paid: row.paid !== false,
      paidDays: row.paidDays === null || row.paidDays === undefined ? null : Number(row.paidDays),
      startDate: row.startDate,
      endDate: row.endDate,
      days: Number(row.days) || 0,
      durationType: row.durationType ?? 'full_day',
      status: row.status ?? 'approved',
      reason: row.reason ?? null,
    })),
    tasks: {
      total: assigned.length,
      open,
      done,
      overdue,
      doneOnTime,
      doneLate,
      completionRate: assigned.length ? Math.round((done / assigned.length) * 100) : 0,
      updates,
    },
    delegations,
  };
}
