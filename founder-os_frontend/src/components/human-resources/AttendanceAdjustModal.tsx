"use client";

// Manual attendance adjustment: HR may override the auto-derived status only
// with a mandatory remark. Check-in / check-out times come from the phone
// punch and cannot be edited here.
import React, { useState } from "react";
import Modal from "../Modal";
import { adjustAttendance } from "@/hr/api";
import { employeeLegalName } from "@/hr/display";
import {
  ATTENDANCE_STATUSES, ATTENDANCE_STATUS_LABEL,
  type AttendanceStatus, type HrAttendanceRow,
} from "@/hr/types";

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950";
const label = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500";

export default function AttendanceAdjustModal({ row, date, onClose, onSaved }: {
  row: HrAttendanceRow;
  date: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const effective = row.effectiveStatus ?? row.attendance?.effectiveStatus ?? null;
  const hasOverride = !!row.attendance?.overrideStatus;
  const [status, setStatus] = useState<AttendanceStatus>(row.attendance?.overrideStatus ?? effective ?? "present");
  const [remark, setRemark] = useState(row.attendance?.adjustRemark ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const name = employeeLegalName(row.member);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remark.trim()) { setErr("A remark is required to adjust the attendance status."); return; }
    setBusy(true); setErr(null);
    try {
      await adjustAttendance([{ memberId: row.member.id, date, status, remark: remark.trim() }]);
      onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Adjustment failed");
    } finally { setBusy(false); }
  };

  const reset = async () => {
    setBusy(true); setErr(null);
    try {
      await adjustAttendance([{ memberId: row.member.id, date, status: null, remark: "" }]);
      onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Reset failed");
    } finally { setBusy(false); }
  };

  return (
    <Modal
      title={"Adjust attendance · " + name}
      subtitle={`${date}${effective ? " · auto: " + ATTENDANCE_STATUS_LABEL[effective] : ""}`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-3">
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300">
          <div className="flex flex-wrap gap-3">
            <span>In: <b>{row.attendance?.inTime || "—"}</b></span>
            <span>Out: <b>{row.attendance?.outTime || "—"}</b></span>
            <span>Shift: <b>{row.shift ? `${row.shift.startTime}–${row.shift.endTime}` : "—"}</b></span>
          </div>
          <p className="mt-1 text-[10px] text-zinc-500">Check-in / check-out times come from the employee&apos;s phone punch and are read-only.</p>
        </div>

        <div>
          <label className={label}>Status</label>
          <select value={status} onChange={(e) => setStatus(e.target.value as AttendanceStatus)} className={field}>
            {ATTENDANCE_STATUSES.map((s) => <option key={s} value={s}>{ATTENDANCE_STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        <div>
          <label className={label}>Remark (required)</label>
          <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={1000} placeholder="Why is the system status being changed?" className={field} />
        </div>
        {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</div>}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {hasOverride && (
            <button type="button" onClick={() => void reset()} disabled={busy} className="mr-auto rounded-lg bg-zinc-100 px-3 py-2 text-xs font-bold text-zinc-600 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Reset to auto</button>
          )}
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Saving…" : "Save adjustment"}</button>
        </div>
      </form>
    </Modal>
  );
}
