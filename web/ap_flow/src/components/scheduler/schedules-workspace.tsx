"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Edit3,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
} from "lucide-react";
import type { ScheduleRecord, ScheduleRunRecord } from "@/lib/scheduler/types";
import { scheduleKindInfo } from "@/lib/scheduler/kinds";
import { formatDate, relativeTime } from "@/lib/format";
import { cn, PageHeader } from "../ui";
import { ScheduleDialog, type EditingSchedule } from "./schedule-dialog";

const TABS = ["ALL", "UPCOMING", "PAUSED", "COMPLETED", "FAILED", "CANCELLED"];

function statusTone(status: string): string {
  if (status === "SCHEDULED") return "bg-sky-50 text-sky-700 ring-sky-200";
  if (status === "RUNNING") return "bg-amber-50 text-amber-700 ring-amber-200";
  if (status === "COMPLETED") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (status === "PAUSED") return "bg-violet-50 text-violet-700 ring-violet-200";
  if (status === "FAILED") return "bg-rose-50 text-rose-700 ring-rose-200";
  return "bg-slate-100 text-slate-500 ring-slate-200";
}

function recurrenceLabel(schedule: ScheduleRecord): string {
  if (schedule.schedule_type !== "recurring" || !schedule.recurrence) return "One-time";
  const rule = schedule.recurrence;
  if (rule.frequency === "weekly") {
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return "Weekly · " + (rule.weekdays || []).map((day) => names[day]).join(", ") + " · " + rule.time;
  }
  if (rule.frequency === "monthly") return "Monthly · day " + (rule.dayOfMonth || 1) + " · " + rule.time;
  return "Daily · " + rule.time;
}

export function SchedulesWorkspace() {
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EditingSchedule | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [runs, setRuns] = useState<Record<string, ScheduleRunRecord[]>>({});

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch("/api/schedules?limit=200", { cache: "no-store" });
      const data = (await response.json()) as { schedules?: ScheduleRecord[]; error?: string };
      if (!response.ok) setError(data.error || "Could not load schedules.");
      else if (data.schedules) setSchedules(data.schedules);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(true), 30000);
    return () => clearInterval(timer);
  }, [load]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: schedules.length };
    for (const item of schedules) map[item.status] = (map[item.status] || 0) + 1;
    map.UPCOMING = schedules.filter((item) => item.status === "SCHEDULED").length;
    return map;
  }, [schedules]);

  const filtered = useMemo(() => {
    if (tab === "ALL") return schedules;
    if (tab === "UPCOMING") return schedules.filter((item) => item.status === "SCHEDULED");
    return schedules.filter((item) => item.status === tab);
  }, [schedules, tab]);

  async function action(id: string, name: string) {
    if (name === "cancel" && !window.confirm("Cancel this schedule? Pending runs will not execute.")) return;
    setBusy(id + name);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/schedules/" + id + "/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: name }),
      });
      const data = (await response.json()) as { schedule?: ScheduleRecord; error?: string };
      if (!response.ok) setError(data.error || "Could not update the schedule.");
      else {
        setNotice(
          name === "run-now"
            ? "Run finished: " + (data.schedule?.status || "done")
            : "Schedule updated."
        );
        await load(true);
        if (name === "run-now") await loadRuns(id);
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function loadRuns(id: string) {
    try {
      const response = await fetch("/api/schedules/" + id, { cache: "no-store" });
      const data = (await response.json()) as { runs?: ScheduleRunRecord[] };
      if (response.ok && data.runs) setRuns((current) => ({ ...current, [id]: data.runs || [] }));
    } catch {
      // Keep existing run history.
    }
  }

  function openEdit(item: ScheduleRecord) {
    setEditing({
      id: item.id,
      name: item.name,
      kind: item.kind,
      target_id: item.target_id,
      payload: item.payload,
      schedule_type: item.schedule_type,
      next_run_at: item.next_run_at,
      timezone: item.timezone,
      recurrence: item.recurrence,
    });
    setDialogOpen(true);
  }

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Automation"
        title="Schedules"
        description="Schedule WhatsApp messages and campaigns, email campaigns and Meta Ads changes. One-time or recurring, executed by the every-minute cron in your timezone."
        actions={
          <>
            <button type="button" onClick={() => void load()} className="btn btn-ghost">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Plus size={15} /> New schedule
            </button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Upcoming", value: counts.UPCOMING || 0, icon: CalendarClock, tone: "bg-sky-50 text-sky-600" },
          { label: "Paused", value: counts.PAUSED || 0, icon: Pause, tone: "bg-violet-50 text-violet-600" },
          { label: "Completed", value: counts.COMPLETED || 0, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600" },
          { label: "Failed", value: counts.FAILED || 0, icon: AlertTriangle, tone: "bg-rose-50 text-rose-600" },
        ].map((card) => (
          <div key={card.label} className="app-card flex items-center gap-3 px-4 py-3.5">
            <span className={cn("grid h-9 w-9 place-items-center rounded-xl", card.tone)}>
              <card.icon size={16} />
            </span>
            <div>
              <p className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">{card.label}</p>
              <p className="text-[18px] font-semibold tabular-nums text-slate-900">{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button>
        </div>
      ) : null}
      {notice ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-medium transition",
              tab === item ? "bg-slate-900 text-white" : "bg-white text-slate-500 ring-1 ring-slate-200 hover:text-slate-800"
            )}
          >
            {item === "ALL" ? "All" : item.charAt(0) + item.slice(1).toLowerCase()}
            <span className={cn("rounded px-1 text-[9.5px] tabular-nums", tab === item ? "bg-white/15 text-white/80" : "bg-slate-100 text-slate-400")}>
              {counts[item] || 0}
            </span>
          </button>
        ))}
      </div>

      {loading && schedules.length === 0 ? (
        <div className="app-card flex items-center justify-center gap-2 px-5 py-16 text-[12px] text-slate-400">
          <Loader2 size={15} className="animate-spin" /> Loading schedules...
        </div>
      ) : filtered.length === 0 ? (
        <div className="app-card px-5 py-14 text-center">
          <CalendarClock size={26} className="mx-auto text-slate-300" />
          <p className="mt-3 text-[13px] font-semibold text-slate-700">No schedules here yet</p>
          <p className="mx-auto mt-1 max-w-md text-[11.5px] leading-relaxed text-slate-400">
            Schedule a WhatsApp message or campaign, an email campaign, or a Meta Ads activation. You can also use the Schedule buttons inside those workspaces.
          </p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => setDialogOpen(true)}>
            <Plus size={14} /> Create schedule
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const info = scheduleKindInfo(item.kind);
            const expanded = expandedId === item.id;
            const busyKey = busy.startsWith(item.id) ? busy : "";
            const canEdit = ["SCHEDULED", "PAUSED"].includes(item.status);
            const canCancel = !["COMPLETED", "CANCELLED", "RUNNING"].includes(item.status);
            const canRunNow = ["SCHEDULED", "FAILED"].includes(item.status);
            return (
              <section key={item.id} className="app-card overflow-hidden">
                <div className="flex flex-wrap items-start gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[12.5px] font-semibold text-slate-800">{item.name}</p>
                      <span className={cn("rounded-md px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ring-1", statusTone(item.status))}>
                        {item.status}
                      </span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-500">
                        {info?.label || item.kind}
                      </span>
                      {item.schedule_type === "recurring" ? (
                        <span className="rounded-md bg-[var(--brand-soft)] px-1.5 py-0.5 text-[9px] font-medium text-[#4b5d12]">
                          {recurrenceLabel(item)}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[10.5px] text-slate-500">
                      {item.next_run_at ? (
                        <>Next run {formatDate(item.next_run_at)} <span className="text-slate-400">({relativeTime(item.next_run_at)})</span></>
                      ) : item.completed_at ? (
                        <>Last finished {formatDate(item.completed_at)}</>
                      ) : (
                        <>No next run</>
                      )}
                      <span className="text-slate-300"> · </span>
                      {item.timezone}
                      {item.target_id ? <><span className="text-slate-300"> · </span>target {item.target_id.slice(0, 12)}</> : null}
                    </p>
                    {item.last_error ? (
                      <p className="mt-1 text-[10.5px] leading-relaxed text-rose-600">Error: {item.last_error}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {canEdit ? (
                      <button type="button" className="btn btn-ghost h-8 px-2 text-[10.5px]" onClick={() => openEdit(item)}>
                        <Edit3 size={11} /> Edit
                      </button>
                    ) : null}
                    {item.schedule_type === "recurring" && item.status === "SCHEDULED" ? (
                      <button type="button" className="btn btn-ghost h-8 px-2 text-[10.5px]" disabled={busyKey === item.id + "pause"} onClick={() => void action(item.id, "pause")}>
                        <Pause size={11} /> Pause
                      </button>
                    ) : null}
                    {item.status === "PAUSED" ? (
                      <button type="button" className="btn btn-ghost h-8 px-2 text-[10.5px]" disabled={busyKey === item.id + "resume"} onClick={() => void action(item.id, "resume")}>
                        <Play size={11} /> Resume
                      </button>
                    ) : null}
                    {canRunNow ? (
                      <button type="button" className="btn btn-ghost h-8 px-2 text-[10.5px]" disabled={busyKey === item.id + "run-now"} onClick={() => void action(item.id, "run-now")}>
                        {busyKey === item.id + "run-now" ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />} Run now
                      </button>
                    ) : null}
                    {canCancel ? (
                      <button type="button" className="btn btn-ghost h-8 px-2 text-[10.5px] text-rose-600" disabled={busyKey === item.id + "cancel"} onClick={() => void action(item.id, "cancel")}>
                        <Square size={11} /> Cancel
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost h-8 px-2 text-[10.5px]"
                      onClick={() => {
                        const next = expanded ? null : item.id;
                        setExpandedId(next);
                        if (next && !runs[item.id]) void loadRuns(item.id);
                      }}
                    >
                      <Clock3 size={11} /> Runs
                    </button>
                  </div>
                </div>
                {expanded ? (
                  <div className="border-t border-slate-100 bg-[#fbfbf7] px-4 py-3">
                    {runs[item.id]?.length ? (
                      <ul className="space-y-1.5">
                        {runs[item.id].map((run) => (
                          <li key={run.id} className="flex flex-wrap items-center gap-2 text-[10.5px]">
                            <span className={cn("rounded px-1.5 py-0.5 text-[9px] font-semibold", run.status === "SUCCESS" ? "bg-emerald-100 text-emerald-700" : run.status === "FAILED" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700")}>
                              {run.status}
                            </span>
                            <span className="text-slate-500">planned {formatDate(run.run_at)}</span>
                            {run.finished_at ? <span className="text-slate-400">finished {formatDate(run.finished_at)}</span> : null}
                            {run.error ? <span className="text-rose-600">{run.error}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[10.5px] text-slate-400">No runs recorded yet.</p>
                    )}
                    <pre className="mono mt-2 max-h-[140px] overflow-auto rounded-lg bg-white p-2 text-[9.5px] leading-relaxed text-slate-500 ring-1 ring-slate-200 scroll-thin">
{JSON.stringify(item.payload, null, 2)}
                    </pre>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      <ScheduleDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        editing={editing}
        allowKindChange={!editing}
        title={editing ? "Edit schedule" : "New schedule"}
        onCreated={(schedule) => {
          setNotice("Schedule saved: " + String(schedule.name || ""));
          void load(true);
        }}
      />
    </div>
  );
}
