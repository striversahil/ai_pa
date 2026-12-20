"use client";

import React, { useMemo, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import {
  ATTENDANCE_STATUS_LABEL, LEAVE_DURATION_LABEL, LEAVE_TYPE_LABEL,
  type AttendanceStatus, type HrAttendanceDay, type HrAttendanceRow, type HrAttendanceSummaryRow,
} from "@/hr/types";
import { dateLabel, hoursLabel, initials, isSunday, shiftDate, todayIST } from "@/hr/format";
import { OfficeQr } from "@/components/attendance/OfficeQr";
import { Devices as AttendanceDevices } from "@/components/attendance/Devices";
import AttendanceAdjustModal from "./AttendanceAdjustModal";

function statusTone(status: AttendanceStatus | "" | null | undefined) {
  if (status === "present") return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  if (status === "late") return "bg-orange-500/10 text-orange-600 dark:text-orange-400";
  if (status === "short_leave") return "bg-sky-500/10 text-sky-600 dark:text-sky-400";
  if (status === "half_day") return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
  if (status === "absent") return "bg-rose-500/10 text-rose-500";
  return "bg-zinc-500/10 text-zinc-500";
}

/** 11 -> "11m", 75 -> "1h 15m" (late / early chips). */
function minutesLabel(minutes: number): string {
  const value = Math.round(minutes);
  if (value < 60) return `${value}m`;
  const h = Math.floor(value / 60);
  const m = value % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

const GRADE_LABEL: Record<string, string> = { present: "PRESENT", late: "LATE", half_day: "HALF DAY", short_leave: "SHORT LEAVE", absent: "ABSENT" };

export default function AttendanceTab() {
  const [tab, setTab] = useState<TabKey>("records");
  // Today's roster feeds the pairing picker; the records view loads its own date.
  const roster = useLiveDashboard<{ day: HrAttendanceDay }>(async () => {
    const res = await fetch(`/api/human-resources/attendance?date=${todayIST()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Attendance load failed (HTTP ${res.status})`);
    return { day: await res.json() };
  }, { events: ["human-resources"], pollMs: 60000 });
  const employees = useMemo(
    () => (roster.data?.day.rows ?? []).map((row) => ({
      id: row.member.id,
      name: row.member.displayName || row.member.name,
      employeeCode: row.member.employeeCode ?? null,
      designation: row.member.designation ?? null,
    })),
    [roster.data],
  );

  if (tab !== "records") {
    return (
      <div className="space-y-3">
        <AttendanceSubTabs tab={tab} onTab={setTab} />
        {tab === "qr" ? <OfficeQr /> : <AttendanceDevices employees={employees} />}
      </div>
    );
  }

  return <AttendanceRecords tab={tab} onTab={setTab} />;
}

type TabKey = "records" | "qr" | "devices";

function AttendanceSubTabs({ tab, onTab }: { tab: TabKey; onTab: (t: TabKey) => void }) {
  const items: Array<{ key: TabKey; label: string }> = [
    { key: "records", label: "Records" },
    { key: "qr", label: "Office QR" },
    { key: "devices", label: "Paired phones" },
  ];
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
      {items.map((item) => (
        <button
          key={item.key}
          onClick={() => onTab(item.key)}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-xs font-bold transition ${tab === item.key ? "border-indigo-500 text-indigo-600 dark:text-indigo-400" : "border-transparent text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function AttendanceRecords({ tab, onTab }: { tab: TabKey; onTab: (t: TabKey) => void }) {
  const [date, setDate] = useState(todayIST());
  const dash = useLiveDashboard<{ day: HrAttendanceDay; summary: HrAttendanceSummaryRow[] }>(async () => {
    const [dayRes, sumRes] = await Promise.all([
      fetch(`/api/human-resources/attendance?date=${encodeURIComponent(date)}`, { cache: "no-store" }),
      fetch(`/api/human-resources/attendance/summary?month=${encodeURIComponent(date.slice(0, 7))}`, { cache: "no-store" }),
    ]);
    if (!dayRes.ok) throw new Error(`Attendance load failed (HTTP ${dayRes.status})`);
    if (!sumRes.ok) throw new Error(`Summary load failed (HTTP ${sumRes.status})`);
    const day = await dayRes.json();
    const summaryBody = await sumRes.json();
    return { day, summary: summaryBody.rows ?? [] };
  }, { events: ["human-resources"], deps: [date], pollMs: 60000 });

  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [adjusting, setAdjusting] = useState<HrAttendanceRow | null>(null);

  const dayData = dash.data?.day;
  const rows = dayData?.rows ?? [];
  const holidayDay = !!dayData?.holiday;

  const changeDate = (next: string) => {
    setDate(next);
    setOk(null);
    setErr(null);
  };

  const summary = dash.data?.summary ?? [];
  const monthMarked = summary.reduce((s, r) => s + r.marked, 0);
  const monthHours = summary.reduce((s, r) => s + r.hours, 0);

  return (
    <div className="space-y-3">
      <AttendanceSubTabs tab={tab} onTab={onTab} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => changeDate(shiftDate(date, -1))} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">←</button>
          <input type="date" value={date} onChange={(e) => changeDate(e.target.value)} className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950" />
          <button onClick={() => changeDate(shiftDate(date, 1))} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">→</button>
          <button onClick={() => changeDate(todayIST())} className="rounded-lg bg-zinc-100 px-2.5 py-1.5 text-xs font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700">Today</button>
          <span className="ml-1 text-xs font-semibold text-zinc-500">{dateLabel(date)}{isSunday(date) ? " · Sunday off" : ""}</span>
        </div>
        <p className="text-[11px] text-zinc-500">In/out times come from phone punches (read-only). Status is auto-derived; adjust it only with a remark.</p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase text-zinc-500">Team</div><div className="text-lg font-extrabold">{dayData?.summary.total ?? 0}</div></div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase text-zinc-500">Marked</div><div className="text-lg font-extrabold text-indigo-500">{dayData?.summary.marked ?? 0}</div></div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase text-zinc-500">Present</div><div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">{dayData?.summary.present ?? 0}</div></div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase text-zinc-500">Late</div><div className="text-lg font-extrabold text-orange-600 dark:text-orange-400">{dayData?.summary.late ?? 0}</div></div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase text-zinc-500">Absent</div><div className="text-lg font-extrabold text-rose-500">{dayData?.summary.absent ?? 0}</div></div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase text-zinc-500">On leave</div><div className="text-lg font-extrabold text-amber-600 dark:text-amber-400">{dayData?.summary.leave ?? 0}</div></div>
      </div>

      {dayData?.holiday && <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 px-3 py-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">Company holiday · {dayData.holiday.name} · attendance is not marked on a holiday (paid automatically).</div>}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}
      {ok && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">{ok}</div>}

      {dash.loading && !dash.data && <div className="py-12 text-center text-sm text-zinc-500 animate-pulse">Loading attendance…</div>}
      {Boolean(dash.error) && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">Failed to load: {String(dash.error)}</div>}

      {!dash.loading && rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800">No active employees. Add employees to mark attendance.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[820px] border-collapse text-xs">
            <thead className="bg-zinc-50 text-left text-[10px] uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr><th className="px-3 py-2">Employee</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Expected</th><th className="px-3 py-2">In time</th><th className="px-3 py-2">Out time</th><th className="px-3 py-2">Remark / adjust</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const a = row.attendance;
                const eff = row.effectiveStatus ?? a?.effectiveStatus ?? null;
                const busy = holidayDay;
                return (
                  <tr key={row.member.id} className="border-t border-zinc-100 dark:border-zinc-800/80">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {row.member.photoUrl ? <img src={row.member.photoUrl} alt="" className="h-7 w-7 rounded-lg object-cover" loading="lazy" decoding="async" /> : <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/10 text-[10px] font-extrabold text-indigo-500">{initials(row.member.displayName || row.member.name)}</div>}
                        <div>
                          <div className="font-bold">{row.member.displayName || row.member.name}</div>
                          <div className="text-[10px] text-zinc-500">{row.member.designation || row.member.employeeCode || "—"}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {holidayDay ? (
                        <span className="rounded-full bg-indigo-500/10 px-2 py-1 text-[10px] font-bold text-indigo-500">Holiday</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusTone(eff)}`}>
                            {eff ? GRADE_LABEL[eff] ?? ATTENDANCE_STATUS_LABEL[eff] : "Not marked"}
                          </span>
                          {row.leave && (
                            <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                              Leave · {LEAVE_TYPE_LABEL[row.leave.leaveType]}{row.leave.paid ? "" : " (unpaid)"}{row.leave.durationType ? " · " + LEAVE_DURATION_LABEL[row.leave.durationType] : ""}
                            </span>
                          )}
                          {a?.overrideStatus && <span className="rounded-full bg-indigo-500/10 px-2 py-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">Adjusted</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {row.shift ? (
                        <div className="leading-tight">
                          <div className="font-semibold">{row.shift.startTime}–{row.shift.endTime}</div>
                          <div className="text-[10px] text-zinc-500">{row.shift.name}{row.shift.graceMinutes ? ` · ${row.shift.graceMinutes}m grace` : ""}</div>
                        </div>
                      ) : <span className="text-[10px] text-zinc-400">No shift set</span>}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">{a?.inTime || "—"}</span>
                      {!!row.attendance?.lateMinutes && (
                        <div className="mt-1 inline-flex rounded-full bg-orange-500/10 px-1.5 py-0.5 text-[10px] font-bold text-orange-600 dark:text-orange-400">Late by {minutesLabel(row.attendance.lateMinutes)}</div>
                      )}
                      {!!row.attendance?.earlyMinutes && (
                        <div className="mt-1 ml-1 inline-flex rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">Left {minutesLabel(row.attendance.earlyMinutes)} early</div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">{a?.outTime || "—"}</span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {a?.adjustRemark && (
                          <span className="max-w-[180px] truncate text-[10px] text-zinc-500" title={a.adjustRemark}>{a.adjustRemark}{a.adjustedBy ? " · " + a.adjustedBy : ""}</span>
                        )}
                        {!busy && !row.leave && (
                          <button
                            type="button"
                            onClick={() => { setErr(null); setOk(null); setAdjusting(row); }}
                            className="rounded-lg bg-zinc-100 px-2.5 py-1 text-[10px] font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                          >
                            {a?.overrideStatus ? "Edit adjust" : "Adjust"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800">
        <button onClick={() => setShowSummary((v) => !v)} className="flex w-full items-center justify-between px-3 py-2.5 text-left">
          <span className="text-xs font-bold">Monthly summary · {date.slice(0, 7)}</span>
          <span className="text-[11px] text-zinc-500">{monthMarked} marked · {hoursLabel(monthHours)} {showSummary ? "▲" : "▼"}</span>
        </button>
        {showSummary && (
          <div className="overflow-x-auto border-t border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead className="bg-zinc-50 text-left text-[10px] uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
                <tr><th className="px-3 py-2">Employee</th><th className="px-2 py-2">Present</th><th className="px-2 py-2">Late</th><th className="px-2 py-2">Short</th><th className="px-2 py-2">Half</th><th className="px-2 py-2">Absent</th><th className="px-2 py-2">Holiday</th><th className="px-2 py-2">Leave</th><th className="px-2 py-2">Hours</th></tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr key={r.member.id} className="border-t border-zinc-100 dark:border-zinc-800/80">
                    <td className="px-3 py-2 font-semibold">{r.member.displayName || r.member.name}</td>
                    <td className="px-2 py-2 font-bold text-emerald-600 dark:text-emerald-400">{r.present}</td>
                    <td className="px-2 py-2 text-orange-600 dark:text-orange-400">{r.late ?? 0}</td>
                    <td className="px-2 py-2 text-sky-600 dark:text-sky-400">{r.shortLeave ?? 0}</td>
                    <td className="px-2 py-2 text-amber-600 dark:text-amber-400">{r.halfDay}</td>
                    <td className="px-2 py-2 text-rose-500">{r.absent}</td>
                    <td className="px-2 py-2 text-indigo-500">{r.holiday}</td>
                    <td className="px-2 py-2 text-zinc-500">{r.leaveDays}</td>
                    <td className="px-2 py-2 text-zinc-500">{hoursLabel(r.hours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adjusting && (
        <AttendanceAdjustModal
          row={adjusting}
          date={date}
          onClose={() => setAdjusting(null)}
          onSaved={() => { setOk("Attendance adjustment saved."); dash.refresh(); }}
        />
      )}
    </div>
  );
}
