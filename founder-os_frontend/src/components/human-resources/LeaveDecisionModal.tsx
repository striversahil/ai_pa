"use client";

// HR decision on one employee leave application. Approving asks for an optional
// note; rejecting REQUIRES one — the employee reads it on their Leave page, so a
// rejection can never be silent (the backend enforces the same rule).
import React, { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { decideLeaveRequest, fetchLeaveAllowancePreview } from "@/hr/api";
import { dateLabel, shortDate, timeLabel } from "@/hr/format";
import { leaveTypeName } from "@/hr/leave-types";
import {
  LEAVE_DURATION_LABEL, type HrLeave, type HrLeaveAllowancePreview, type HrLeaveType,
} from "@/hr/types";

const field = "w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-indigo-500";

export default function LeaveDecisionModal({ leave, leaveTypes = [], mode, onClose, onSaved }: {
  leave: HrLeave;
  leaveTypes?: HrLeaveType[];
  mode: "approve" | "reject";
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<HrLeaveAllowancePreview | null>(null);
  const reject = mode === "reject";

  useEffect(() => {
    let alive = true;
    fetchLeaveAllowancePreview(leave.id)
      .then((body) => { if (alive) setPreview(body); })
      .catch(() => { /* preview is informative; approval still checks server-side */ });
    return () => { alive = false; };
  }, [leave.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reject && note.trim().length < 3) { setErr("A rejection note is required"); return; }
    setBusy(true); setErr(null);
    try {
      await decideLeaveRequest(leave.id, mode, note);
      onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not save the decision");
    } finally {
      setBusy(false);
    }
  };

  const duration = leave.durationType ?? "full_day";
  const window = leave.fromTime && leave.toTime ? ` · ${timeLabel(leave.fromTime)} – ${timeLabel(leave.toTime)}` : "";

  return (
    <Modal
      title={reject ? "Reject leave request" : "Approve leave request"}
      subtitle={leave.memberLegalName || leave.memberName || "Employee"}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-3 px-5 pb-5">
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300">
          <div className="flex flex-wrap items-center gap-1.5 font-bold">
            <span>{LEAVE_DURATION_LABEL[duration]}</span>
            <span className="text-zinc-400">·</span>
            <span>{leaveTypeName(leave.leaveType, leaveTypes)}{leave.paid ? "" : " · unpaid"}</span>
            <span className="text-zinc-400">·</span>
            <span>
              {leave.startDate === leave.endDate
                ? dateLabel(leave.startDate)
                : `${shortDate(leave.startDate)} → ${shortDate(leave.endDate)}`}
              {window}
            </span>
          </div>
          {leave.days > 0 && <div className="mt-0.5 text-[11px] text-zinc-500">{leave.days} day{leave.days === 1 ? "" : "s"} against attendance + payroll</div>}
          {leave.reason && <div className="mt-1 whitespace-pre-wrap text-[11px] text-zinc-600 dark:text-zinc-300">Purpose: {leave.reason}</div>}
          {(leave.requestedByLegalName || leave.requestedBy) && <div className="mt-0.5 text-[10px] text-zinc-400">Applied by {leave.requestedByLegalName || leave.requestedBy}</div>}
          {preview && (
            <div className="mt-2 rounded-lg border border-indigo-500/20 bg-indigo-500/5 px-2.5 py-2 text-[11px] text-zinc-600 dark:text-zinc-300">
              {preview.hasAllowance && preview.allowance ? (
                <>
                  <div>
                    Policy allowance: <b>{preview.allowance.paid ? `${preview.allowance.paidDaysPerPeriod} paid day(s)` : "unpaid"}</b>
                    {preview.allowance.maxDaysPerPeriod > 0 ? ` · cap ${preview.allowance.maxDaysPerPeriod}` : ""} per {preview.allowance.period}.
                    This request: <b>{preview.days} day(s)</b> → <b className="text-emerald-600 dark:text-emerald-400">{preview.paidDays} paid</b>
                    {preview.unpaidDays > 0 && <> + <b className="text-rose-500">{preview.unpaidDays} unpaid</b></>}.
                  </div>
                  {preview.blocked && <p className="mt-1 font-bold text-rose-500">{preview.message}</p>}
                </>
              ) : (
                <div>
                  No policy allowance for this leave type — the leave&apos;s own paid/unpaid flag applies: <b>{preview.paidDays} paid</b>
                  {preview.unpaidDays > 0 && <> + <b className="text-rose-500">{preview.unpaidDays} unpaid</b></>}.
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">
            {reject ? "Reason for rejection (required)" : "Note (optional)"}
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            autoFocus={reject}
            placeholder={reject
              ? "Tell the employee why this cannot be approved — they see this note."
              : "Anything the employee should know (optional)."}
            className={field}
          />
        </div>

        {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Cancel</button>
          <button
            type="submit"
            disabled={busy || (reject && note.trim().length < 3) || (!reject && !!preview?.blocked)}
            className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-40 ${reject ? "bg-rose-600 hover:bg-rose-500" : "bg-emerald-600 hover:bg-emerald-500"}`}
          >
            {busy ? "Saving…" : reject ? "Reject request" : "Approve leave"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
