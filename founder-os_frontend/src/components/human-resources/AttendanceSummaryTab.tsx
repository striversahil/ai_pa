"use client";

// Attendance → Summary: every employee's records for a Sales-style period
// (default This Month), with policy allowances, per-leave-type usage,
// "2 + 1" extra highlights, Not marked drill-down and reporting hours.
import React, { useMemo, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { fetchAttendanceSummaryRange } from "@/hr/api";
import { dateLabel, hoursLabel, shortDate, todayIST } from "@/hr/format";
import { employeeLegalName } from "@/hr/display";
import { leaveTypeName } from "@/hr/leave-types";
import { ATTENDANCE_PERIODS, attendancePresetRange, type AttendancePeriod } from "@/hr/attendance-range";
import type {
  HrAttendanceRow, HrAttendanceSummaryRangeRow, HrLeaveUsageRow, HrMetricSplit,
} from "@/hr/types";
import PeriodRangePicker from "@/components/ui/PeriodRangePicker";
import Modal from "../Modal";
import AttendanceAdjustModal from "./AttendanceAdjustModal";

function Metric({ metric, tone, title }: {
  metric: HrMetricSplit | HrLeaveUsageRow | undefined;
  tone?: string;
  title?: string;
}) {
  if (!metric || metric.taken <= 0) return <span className="text-zinc-400">0</span>;
  if (metric.extra > 0) {
    return (
      <span title={title} className={tone}>
        {metric.allowed} <span className="font-extrabold text-rose-500">+ {metric.extra}</span>
      </span>
    );
  }
  return <span title={title} className={tone}>{metric.taken}</span>;
}

function LeaveCell({ usage, name }: { usage: HrLeaveUsageRow | undefined; name: string }) {
  if (!usage) return <span className="text-zinc-400">0</span>;
  const allowance = usage.allowance;
  const title = allowance
    ? `${name}: ${usage.taken} taken (${usage.paidTaken} paid, ${usage.unpaidTaken} unpaid) · ${allowance.paid ? `${allowance.paidDays} paid day(s)` : "unpaid"}${allowance.maxDays > 0 ? `, cap ${allowance.maxDays}` : ""} per ${allowance.period}`
    : `${name}: ${usage.taken} taken (${usage.paidTaken} paid, ${usage.unpaidTaken} unpaid)`;
  return <Metric metric={usage} tone="text-zinc-700 dark:text-zinc-200" title={title} />;
}

function policyPeriodLabel(period: string): string {
  return period === "year" ? "year" : "month";
}

function NotMarkedDrawer({ row, onClose, onAdjust }: {
  row: HrAttendanceSummaryRangeRow;
  onClose: () => void;
  onAdjust: (date: string) => void;
}) {
  const name = employeeLegalName(row.member);
  return (
    <Modal title={`Not marked · ${name}`} subtitle={`${row.notMarkedDates.length} working day(s) without attendance or approved leave`} onClose={onClose}>
      <div className="space-y-2">
        <p className="text-[11px] text-zinc-500">
          These working days have no attendance row and no approved leave. Adjust a day manually (a remark is required) and it leaves this list.
        </p>
        <div className="space-y-1">
          {row.notMarkedDates.map((date) => (
            <div key={date} className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/20 bg-rose-500/5 px-3 py-2">
              <span className="text-xs font-bold">{dateLabel(date)} <span className="ml-1 font-mono text-[10px] font-normal text-zinc-500">{date}</span></span>
              <button type="button" onClick={() => onAdjust(date)} className="rounded-lg bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400">Adjust</button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export default function AttendanceSummaryTab() {
  const today = todayIST();
  const [period, setPeriod] = useState<AttendancePeriod>("month");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const range = useMemo(() => custom ?? attendancePresetRange(period, today), [custom, period, today]);
  const dash = useLiveDashboard(() => fetchAttendanceSummaryRange(range.from, range.to), {
    events: ["human-resources"], deps: [range.from, range.to], pollMs: 60000,
  });
  const data = dash.data;
  const rows = data?.rows ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<{ row: HrAttendanceRow; date: string } | null>(null);

  const openRow = rows.find((row) => row.member.id === openId) ?? null;
  const policy = data?.policy;
  const visibleTypes = useMemo(() => {
    const types = data?.leaveTypes ?? [];
    return types.filter((type) => type.active !== false
      || rows.some((row) => (row.leave.find((item) => item.leaveType === type.code)?.taken ?? 0) > 0));
  }, [data?.leaveTypes, rows]);

  const startAdjust = (row: HrAttendanceSummaryRangeRow, date: string) => {
    const member = { ...row.member, active: row.member.active !== false };
    setAdjusting({
      date,
      row: {
        member,
        shift: row.shift,
        attendance: null,
        effectiveStatus: null,
        leave: null,
        holiday: null,
        punches: null,
      },
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <PeriodRangePicker
            period={period}
            periods={ATTENDANCE_PERIODS}
            onPeriod={(key) => { setPeriod(key as AttendancePeriod); setCustom(null); }}
            today={today}
            custom={custom}
            seed={custom ?? range}
            onCustom={(from, to) => setCustom({ from, to })}
            onClearCustom={() => setCustom(null)}
          />
          <span className="text-[11px] font-bold text-zinc-500">{shortDate(range.from)} → {shortDate(range.to)}</span>
        </div>
        <button onClick={() => dash.refresh()} className="rounded-lg bg-zinc-100 px-2.5 py-1.5 text-[11px] font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700">Refresh</button>
      </div>

      {policy && (
        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-600 dark:text-zinc-300">
            <span className="font-extrabold uppercase tracking-wide text-indigo-500">Policy in use</span>
            <span>Late allowance: <b>{policy.lateRule.allowedLates}</b> per {policyPeriodLabel(policy.lateRule.period)}{policy.lateRule.maxLateMinutes > 0 ? ` · max ${policy.lateRule.maxLateMinutes}m` : ""}</span>
            <span>Short leaves: <b>{policy.shortLeave.maxPerPeriod}</b> per {policyPeriodLabel(policy.shortLeave.period)}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {policy.leaveAllowances.length === 0 ? (
              <span className="rounded-full border border-dashed border-zinc-300 px-2 py-0.5 text-[10px] text-zinc-500 dark:border-zinc-700">No leave allowances set — each leave&apos;s paid/unpaid flag decides.</span>
            ) : policy.leaveAllowances.map((row, index) => (
              <span key={index} className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                {leaveTypeName(row.leaveType, data?.leaveTypes)} · {row.paid ? `${row.paidDaysPerPeriod} paid` : "unpaid"}{row.maxDaysPerPeriod > 0 ? ` · cap ${row.maxDaysPerPeriod}` : ""} per {policyPeriodLabel(row.period)}
              </span>
            ))}
          </div>
          <p className="text-[10px] text-zinc-500">
            Attendance and approved leave use this policy immediately. Plain counts stay plain; beyond an allowance shows
            <span className="mx-1 font-extrabold text-zinc-700 dark:text-zinc-200">2 + <span className="text-rose-500">1</span></span>
            (extra in red). HR can re-sync already-approved leave paid days from Controller → Leave allowance re-sync.
          </p>
        </div>
      )}

      {dash.loading && !data && <div className="py-12 text-center text-sm text-zinc-500 animate-pulse">Loading summary…</div>}
      {Boolean(dash.error) && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">Failed to load: {String(dash.error)}</div>}

      {data && (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[1080px] border-collapse text-xs">
            <thead className="bg-zinc-50 text-left text-[10px] uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th rowSpan={2} className="px-3 py-2 align-bottom">Employee</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom" title="On-time present (late and short leave are counted in their own columns)">Present</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Late</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Short</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Half</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Absent</th>
                {visibleTypes.length > 0 && <th colSpan={visibleTypes.length} className="border-x border-zinc-200 px-2 py-2 text-center dark:border-zinc-800">Leave</th>}
                <th rowSpan={2} className="px-2 py-2 align-bottom">Not marked</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Holiday</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Hours</th>
                <th rowSpan={2} className="px-2 py-2 align-bottom">Avg reporting hrs</th>
              </tr>
              {visibleTypes.length > 0 && (
                <tr>
                  {visibleTypes.map((type) => (
                    <th key={type.code} className="border-zinc-200 px-2 py-1 text-center font-bold normal-case dark:border-zinc-800">{type.name}</th>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={10 + visibleTypes.length} className="px-3 py-10 text-center text-xs text-zinc-500">No active employees for this range.</td></tr>
              ) : rows.map((row) => (
                <tr key={row.member.id} className="border-t border-zinc-100 dark:border-zinc-800/80">
                  <td className="px-3 py-2">
                    <div className="font-bold">{employeeLegalName(row.member)}</div>
                    <div className="text-[10px] text-zinc-500">{row.member.designation || row.member.employeeCode || "—"}</div>
                  </td>
                  <td className="px-2 py-2 font-bold text-emerald-600 dark:text-emerald-400">{row.present}</td>
                  <td className="px-2 py-2 font-bold text-orange-600 dark:text-orange-400" title="Late days; beyond the allowance the extra turns red">
                    <Metric metric={row.late} />
                  </td>
                  <td className="px-2 py-2 font-bold text-sky-600 dark:text-sky-400" title="Short leaves; beyond the allowance the extra turns red">
                    <Metric metric={row.shortLeave} />
                  </td>
                  <td className="px-2 py-2 font-bold text-amber-600 dark:text-amber-400">{row.halfDay}</td>
                  <td className="px-2 py-2 font-bold text-rose-500">{row.absent}</td>
                  {visibleTypes.map((type) => (
                    <td key={type.code} className="border-x border-zinc-100 px-2 py-2 text-center font-bold dark:border-zinc-800/60">
                      <LeaveCell usage={row.leave.find((item) => item.leaveType === type.code)} name={type.name} />
                    </td>
                  ))}
                  <td className="px-2 py-2">
                    {row.notMarked > 0 ? (
                      <button type="button" onClick={() => setOpenId(row.member.id)}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-extrabold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400">
                        {row.notMarked} <span className="text-[9px] font-bold uppercase">not marked</span>
                      </button>
                    ) : <span className="text-zinc-400">0</span>}
                  </td>
                  <td className="px-2 py-2 font-bold text-indigo-500">{row.holiday}</td>
                  <td className="px-2 py-2 font-semibold tabular-nums text-zinc-600 dark:text-zinc-300" title={`${row.fullPunchedDays} day(s) with both in and out time`}>
                    {row.hours > 0 ? hoursLabel(row.hours) : "—"}
                  </td>
                  <td className="px-2 py-2 font-semibold tabular-nums text-zinc-600 dark:text-zinc-300" title={`${row.fullPunchedDays} fully punched day(s)`}>
                    {row.avgHours > 0 ? hoursLabel(row.avgHours) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {openRow && (
        <NotMarkedDrawer row={openRow} onClose={() => setOpenId(null)} onAdjust={(date) => startAdjust(openRow, date)} />
      )}
      {adjusting && (
        <AttendanceAdjustModal
          row={adjusting.row}
          date={adjusting.date}
          onClose={() => setAdjusting(null)}
          onSaved={() => { setAdjusting(null); dash.refresh(); }}
        />
      )}
    </div>
  );
}
