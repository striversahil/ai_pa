"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Loader2, X } from "lucide-react";
import { SCHEDULE_KINDS, scheduleKindInfo } from "@/lib/scheduler/kinds";
import {
  getZonedParts,
  normalizeRecurrence,
  previewNextRuns,
  zonedTimeToUtc,
} from "@/lib/scheduler/time";
import type { RecurrenceRule } from "@/lib/scheduler/types";
import { formatDate } from "@/lib/format";
import { cn } from "../ui";

const TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function localInputFromDate(date: Date, timezone: string): string {
  const parts = getZonedParts(date, timezone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    parts.year +
    "-" +
    pad(parts.month) +
    "-" +
    pad(parts.day) +
    "T" +
    pad(parts.hour) +
    ":" +
    pad(parts.minute)
  );
}

export interface EditingSchedule {
  id: string;
  name: string;
  kind: string;
  target_id: string | null;
  payload: Record<string, unknown>;
  schedule_type: "once" | "recurring";
  next_run_at: string | null;
  timezone: string;
  recurrence: RecurrenceRule | null;
}

export interface ScheduleDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (schedule: Record<string, unknown>) => void;
  title?: string;
  kind?: string;
  targetId?: string | null;
  payload?: Record<string, unknown>;
  defaultName?: string;
  allowKindChange?: boolean;
  allowRecurrence?: boolean;
  editing?: EditingSchedule | null;
}

export function ScheduleDialog({
  open,
  onClose,
  onCreated,
  title,
  kind: fixedKind,
  targetId: fixedTargetId,
  payload: fixedPayload,
  defaultName,
  allowKindChange = false,
  allowRecurrence,
  editing = null,
}: ScheduleDialogProps) {
  const [kind, setKind] = useState(fixedKind || SCHEDULE_KINDS[0].kind);
  const [name, setName] = useState("");
  const [targetId, setTargetId] = useState("");
  const [payloadText, setPayloadText] = useState("{}");
  const [scheduleType, setScheduleType] = useState<"once" | "recurring">("once");
  const [runAtLocal, setRunAtLocal] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [frequency, setFrequency] = useState<"daily" | "weekly" | "monthly">("daily");
  const [time, setTime] = useState("09:00");
  const [weekdays, setWeekdays] = useState<number[]>([1]);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const info = scheduleKindInfo(kind);
  const recurrenceAllowed = allowRecurrence ?? info?.supportsRecurrence ?? false;
  const payloadEditable = allowKindChange || !fixedKind || Boolean(editing);

  useEffect(() => {
    if (!open) return;
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const initialKind = editing?.kind || fixedKind || SCHEDULE_KINDS[0].kind;
    const initialInfo = scheduleKindInfo(initialKind);
    const tz = editing?.timezone || browserTz;
    setKind(initialKind);
    setName(editing?.name || defaultName || "");
    setTargetId(editing?.target_id || fixedTargetId || "");
    setPayloadText(
      JSON.stringify(editing?.payload || fixedPayload || initialInfo?.payloadExample || {}, null, 2)
    );
    setScheduleType(editing?.schedule_type || "once");
    setTimezone(tz);
    setRunAtLocal(
      editing?.next_run_at
        ? localInputFromDate(new Date(editing.next_run_at), tz)
        : localInputFromDate(new Date(Date.now() + 60 * 60 * 1000), tz)
    );
    const rule = editing?.recurrence;
    setFrequency(rule?.frequency || "daily");
    setTime(rule?.time || "09:00");
    setWeekdays(rule?.weekdays && rule.weekdays.length ? rule.weekdays : [1]);
    setDayOfMonth(rule?.dayOfMonth || 1);
    setError("");
    setBusy(false);
  }, [open, editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoneList = useMemo(
    () => (TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES]),
    [timezone]
  );

  const preview = useMemo(() => {
    if (!runAtLocal || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(runAtLocal)) return [];
    const [datePart, timePart] = runAtLocal.split("T");
    const [year, month, day] = datePart.split("-").map(Number);
    const [hour, minute] = timePart.split(":").map(Number);
    try {
      const start = zonedTimeToUtc(year, month, day, hour, minute, timezone);
      if (scheduleType === "once") return [start.toISOString()];
      const rule = normalizeRecurrence({
        frequency,
        interval: 1,
        time,
        weekdays: frequency === "weekly" ? weekdays : undefined,
        dayOfMonth: frequency === "monthly" ? dayOfMonth : undefined,
      });
      return previewNextRuns(rule, timezone, start, 4);
    } catch {
      return [];
    }
  }, [runAtLocal, timezone, scheduleType, frequency, time, weekdays, dayOfMonth]);

  if (!open) return null;

  async function submit() {
    setError("");
    let payload: Record<string, unknown> = {};
    if (payloadEditable) {
      try {
        const parsed = JSON.parse(payloadText || "{}");
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setError("Payload must be a JSON object.");
          return;
        }
        payload = parsed as Record<string, unknown>;
      } catch {
        setError("Payload is not valid JSON.");
        return;
      }
    } else {
      payload = fixedPayload || {};
    }
    if (scheduleType === "recurring" && !recurrenceAllowed) {
      setError("Recurring schedules are not supported for this activity.");
      return;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(runAtLocal);
    if (!match) {
      setError("Choose a valid date and time.");
      return;
    }
    let runAt: string;
    try {
      runAt = zonedTimeToUtc(
        Number(match[1]),
        Number(match[2]),
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        timezone
      ).toISOString();
    } catch {
      setError("Choose a valid date and timezone.");
      return;
    }
    const body: Record<string, unknown> = {
      name: name.trim() || undefined,
      kind,
      targetId: targetId.trim() || undefined,
      payload,
      runAt,
      timezone,
      scheduleType,
    };
    if (scheduleType === "recurring") {
      body.recurrence = {
        frequency,
        interval: 1,
        time,
        weekdays: frequency === "weekly" ? weekdays : undefined,
        dayOfMonth: frequency === "monthly" ? dayOfMonth : undefined,
      };
    }
    setBusy(true);
    try {
      const response = await fetch(editing ? "/api/schedules/" + editing.id : "/api/schedules", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as {
        schedule?: Record<string, unknown>;
        error?: string;
        code?: string;
      };
      if (!response.ok || !data.schedule) {
        setError(data.error || "Could not save the schedule.");
        return;
      }
      onCreated?.(data.schedule);
      onClose();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">
              <CalendarClock size={12} /> Scheduler
            </p>
            <h2 className="mt-1 text-[18px] font-semibold tracking-[-0.035em] text-[var(--ink)]">
              {title || (editing ? "Edit schedule" : "Schedule activity")}
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">
              Runs through the every-minute cron in the chosen timezone.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close schedule dialog"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="inbox-scroll flex-1 space-y-4 overflow-y-auto p-5">
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Name</span>
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={defaultName || info?.label || "Schedule name"}
              />
            </label>
            <label className="block">
              <span className="label">Activity kind</span>
              <select
                className="select"
                value={kind}
                disabled={!allowKindChange || Boolean(editing)}
                onChange={(event) => {
                  const next = event.target.value;
                  setKind(next);
                  const nextInfo = scheduleKindInfo(next);
                  setPayloadText(JSON.stringify(nextInfo?.payloadExample || {}, null, 2));
                  if (!(allowRecurrence ?? nextInfo?.supportsRecurrence)) setScheduleType("once");
                }}
              >
                {SCHEDULE_KINDS.map((item) => (
                  <option key={item.kind} value={item.kind}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {info ? <p className="text-[10.5px] leading-relaxed text-slate-500">{info.description}</p> : null}

          {info?.target !== "none" || targetId ? (
            <label className="block">
              <span className="label">
                Target id {info?.target === "campaign" ? "(WhatsApp campaign)" : info?.target === "email_campaign" ? "(Email campaign)" : ""}
              </span>
              <input
                className="input mono text-[11px]"
                value={targetId}
                onChange={(event) => setTargetId(event.target.value)}
                placeholder={info?.target === "email_campaign" ? "Email campaign id" : "Campaign id"}
              />
            </label>
          ) : null}

          {payloadEditable ? (
            <label className="block">
              <span className="label">Payload (JSON)</span>
              <textarea
                className="input mono min-h-[130px] py-2 text-[10.5px] leading-relaxed"
                value={payloadText}
                onChange={(event) => setPayloadText(event.target.value)}
                spellCheck={false}
              />
              {info ? (
                <span className="mt-1 block text-[10px] leading-relaxed text-slate-400">
                  Fields: {info.payloadFields.join(" · ")}
                </span>
              ) : null}
            </label>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">{scheduleType === "recurring" ? "First run date" : "Run at"}</span>
              <input
                type="datetime-local"
                className="input"
                value={runAtLocal}
                onChange={(event) => setRunAtLocal(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="label">Timezone</span>
              <select className="select" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
                {zoneList.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScheduleType("once")}
              className={cn(
                "rounded-xl border px-3 py-2 text-[11px] font-medium",
                scheduleType === "once" ? "border-emerald-400 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-500"
              )}
            >
              One-time
            </button>
            <button
              type="button"
              onClick={() => recurrenceAllowed && setScheduleType("recurring")}
              disabled={!recurrenceAllowed}
              className={cn(
                "rounded-xl border px-3 py-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40",
                scheduleType === "recurring" ? "border-emerald-400 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-500"
              )}
            >
              Recurring
            </button>
            {!recurrenceAllowed ? (
              <span className="text-[10px] text-slate-400">Recurring is only available for WhatsApp direct messages and email campaign starts.</span>
            ) : null}
          </div>

          {scheduleType === "recurring" ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-[#fbfbf7] p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="label">Frequency</span>
                  <select
                    className="select"
                    value={frequency}
                    onChange={(event) => setFrequency(event.target.value as "daily" | "weekly" | "monthly")}
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </label>
                <label className="block">
                  <span className="label">Local time</span>
                  <input type="time" className="input" value={time} onChange={(event) => setTime(event.target.value)} />
                </label>
                {frequency === "monthly" ? (
                  <label className="block">
                    <span className="label">Day of month</span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      className="input"
                      value={dayOfMonth}
                      onChange={(event) => setDayOfMonth(Math.max(1, Math.min(31, Number(event.target.value) || 1)))}
                    />
                  </label>
                ) : null}
              </div>
              {frequency === "weekly" ? (
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((label, index) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() =>
                        setWeekdays((current) =>
                          current.includes(index)
                            ? current.filter((day) => day !== index)
                            : [...current, index].sort((a, b) => a - b)
                        )
                      }
                      className={cn(
                        "rounded-md px-2 py-1 text-[10px] font-semibold ring-1",
                        weekdays.includes(index) ? "bg-[#141412] text-white ring-[#141412]" : "bg-white text-slate-500 ring-slate-200"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {preview.length > 0 ? (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                {scheduleType === "recurring" ? "Next runs" : "Scheduled for"}
              </p>
              <ul className="mt-1 space-y-0.5 text-[10.5px] text-slate-600">
                {preview.map((iso) => (
                  <li key={iso}>{formatDate(iso)} <span className="text-slate-400">({timezone})</span></li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] px-5 py-3.5">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CalendarClock size={14} />}
            {editing ? "Save schedule" : "Schedule"}
          </button>
        </div>
      </div>
    </div>
  );
}
