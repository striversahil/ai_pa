"use client";

// Employee card view: performance for a month (attendance + leave + tasks) and
// the delegation trail — who delegated what to whom and where it stands now.
import React, { useState } from "react";
import Modal from "../Modal";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { TabBar } from "../ui/TabBar";
import TaskHistoryModal from "../delegation/TaskHistoryModal";
import { fetchEmployeePerformance } from "@/hr/api";
import { currentMonthIST, dateLabel, hoursLabel, initials, monthLabel, shiftMonth, shortDate, timeLabel, todayIST } from "@/hr/format";
import { leaveTypeName } from "@/hr/leave-types";
import {
  LEAVE_DURATION_LABEL, PRIORITY_LABEL, STATUS_LABEL,
  type HrEmployeePerformance,
} from "@/hr/types";

const STATUS_TONE: Record<string, string> = {
  pending: "bg-zinc-500/10 text-zinc-500",
  in_progress: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  done: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
};
const ORIGIN_LABEL: Record<string, string> = { hr: "HR delegated", self: "Own task", peer: "Delegated" };

function Stat({ label, value, tone = "" }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={"text-base font-extrabold " + tone}>{value}</div>
    </div>
  );
}

type Section = "performance" | "delegation";

export default function EmployeePerformanceModal({ employeeId, initialName, nameMode = "display", onClose }: {
  employeeId: string;
  initialName?: string;
  /** HR dashboard passes "legal"; every other surface keeps the chosen display name. */
  nameMode?: "legal" | "display";
  onClose: () => void;
}) {
  const [month, setMonth] = useState(currentMonthIST());
  const [section, setSection] = useState<Section>("performance");
  const [history, setHistory] = useState<{ id: string; title: string } | null>(null);
  const dash = useLiveDashboard<HrEmployeePerformance>(
    () => fetchEmployeePerformance(employeeId, month),
    { events: ["human-resources"], deps: [employeeId, month], pollMs: 60000 },
  );
  const data = dash.data;
  const today = todayIST();
  const member = data?.member;
  const memberName = nameMode === "legal"
    ? (member?.name || initialName || "Employee")
    : (member?.displayName || initialName || "Employee");

  return (
    <>
      <Modal
        title={`${memberName} · performance`}
        subtitle={[member?.designation, member?.department, member?.employeeCode].filter(Boolean).join(" · ") || "Employee card"}
        onClose={onClose}
        wide
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">←</button>
              <span className="min-w-28 text-center text-xs font-bold">{monthLabel(month)}</span>
              <button onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">→</button>
              {month !== currentMonthIST() && <button onClick={() => setMonth(currentMonthIST())} className="rounded-lg bg-zinc-100 px-2.5 py-1.5 text-xs font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300">This month</button>}
            </div>
            {member && (
              <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-indigo-500/10 text-[10px] font-extrabold text-indigo-500">{initials(memberName)}</span>
                <span>{member.active ? "Active" : "Inactive"}{member.joiningDate ? " · joined " + shortDate(member.joiningDate) : ""}</span>
              </div>
            )}
          </div>

          <TabBar
            items={[
              { key: "performance", label: "Performance" },
              { key: "delegation", label: "Delegation", count: data?.delegations.length ?? null },
            ]}
            active={section}
            onChange={setSection}
            variant="segmented"
            size="sm"
            ariaLabel="Employee view"
          />

          {dash.loading && !data && <div className="py-10 text-center text-sm text-zinc-500 animate-pulse">Loading performance…</div>}
          {Boolean(dash.error) && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">Failed to load: {String(dash.error)}</div>}

          {data && section === "performance" && (
            <div className="space-y-4">
              <section className="space-y-2">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">Attendance · {monthLabel(month)}</h4>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Present" value={data.attendance.present} tone="text-emerald-600 dark:text-emerald-400" />
                  <Stat label="Late" value={data.attendance.late} tone="text-orange-600 dark:text-orange-400" />
                  <Stat label="Half day" value={data.attendance.halfDay} tone="text-amber-600 dark:text-amber-400" />
                  <Stat label="Short leave" value={data.attendance.shortLeave} tone="text-sky-600 dark:text-sky-400" />
                  <Stat label="Absent" value={data.attendance.absent} tone="text-rose-500" />
                  <Stat label="Leave days" value={data.attendance.leaveDays} />
                  <Stat label="Hours" value={hoursLabel(data.attendance.hours)} />
                  <Stat label="Marked days" value={data.attendance.marked} />
                </div>
              </section>

              <section className="space-y-2">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">Tasks assigned · all time</h4>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Assigned" value={data.tasks.total} />
                  <Stat label="Open" value={data.tasks.open} tone="text-amber-600 dark:text-amber-400" />
                  <Stat label="Done" value={data.tasks.done} tone="text-emerald-600 dark:text-emerald-400" />
                  <Stat label="Overdue" value={data.tasks.overdue} tone="text-rose-500" />
                  <Stat label="Completed on time" value={data.tasks.doneOnTime} tone="text-emerald-600 dark:text-emerald-400" />
                  <Stat label="Completed late" value={data.tasks.doneLate} tone="text-amber-600 dark:text-amber-400" />
                  <Stat label="Completion" value={data.tasks.completionRate + "%"} />
                  <Stat label="Daily updates" value={data.tasks.updates} />
                </div>
              </section>

              <section className="space-y-2">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">Leaves in {monthLabel(month)}</h4>
                {data.leaves.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-300 px-3 py-4 text-center text-xs text-zinc-500 dark:border-zinc-800">No leave recorded this month.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {data.leaves.map((leave) => (
                      <li key={leave.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs dark:border-zinc-800">
                        <span className="font-bold">{leaveTypeName(leave.leaveType, data.leaveTypes)}{leave.paid ? "" : " (unpaid)"}</span>
                        <span className="text-zinc-500">{shortDate(leave.startDate)}{leave.endDate !== leave.startDate ? " → " + shortDate(leave.endDate) : ""} · {LEAVE_DURATION_LABEL[leave.durationType]}</span>
                        <span className="ml-auto rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold capitalize text-zinc-500">{leave.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {data && section === "delegation" && (
            <div className="space-y-2">
              <p className="text-[11px] text-zinc-500">Every task this person is part of — who delegated it to whom, due date, current status and the latest update. Click a task for its full history.</p>
              {data.delegations.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-300 px-3 py-8 text-center text-xs text-zinc-500 dark:border-zinc-800">No delegated tasks for this employee yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {data.delegations.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => setHistory({ id: task.id, title: task.title })}
                      className="block w-full rounded-xl border border-zinc-200 bg-white p-3 text-left transition hover:border-indigo-500/50 dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold">{task.title}</span>
                        <span className={"rounded-full px-2 py-0.5 text-[10px] font-bold " + (STATUS_TONE[task.status] ?? STATUS_TONE.pending)}>{STATUS_LABEL[task.status]}</span>
                        <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-500">{ORIGIN_LABEL[task.origin] ?? task.origin}</span>
                        {task.overdue && <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-500">Overdue</span>}
                        <span className="ml-auto text-[10px] font-bold uppercase tracking-wide text-zinc-400">{PRIORITY_LABEL[task.priority]}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                        <span className="font-semibold text-zinc-700 dark:text-zinc-200">{nameMode === "legal" ? (task.fromLegalName || task.fromName) : task.fromName}</span>
                        <span>→</span>
                        <span className="font-semibold text-zinc-700 dark:text-zinc-200">{nameMode === "legal" ? (task.toLegalName || task.toName) : task.toName}</span>
                        <span>·</span>
                        <span>Due {dateLabel(task.dueDate)}{task.dueTime ? " · " + timeLabel(task.dueTime) : ""}</span>
                      </div>
                      {(task.latestRemark || task.latestAt) && (
                        <div className="mt-1 truncate text-[11px] text-zinc-500">
                          {task.latestRemark ? "“" + task.latestRemark + "”" : "Status updated"}
                          {task.latestAuthor ? " — " + (nameMode === "legal" ? (task.latestAuthorLegal || task.latestAuthor) : task.latestAuthor) : ""}
                          {task.latestAt ? " · " + shortDate(task.latestAt.slice(0, 10)) : ""}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {history && (
        <TaskHistoryModal
          taskId={history.id}
          title={history.title}
          today={today}
          nameMode={nameMode}
          onClose={() => setHistory(null)}
        />
      )}
    </>
  );
}
