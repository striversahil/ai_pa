"use client";

// Controller → Leave allowance re-sync: policy saves change future approvals
// and the live Summary immediately; this option recalculates already-approved
// leave `paidDays` for a chosen month under the current policy (preview first).
import React, { useEffect, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import { applyPolicyResync, previewPolicyResync } from "@/hr/api";
import { currentMonthIST, monthLabel, shortDate } from "@/hr/format";
import type { HrPolicyResyncPreview } from "@/hr/types";

const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500";

function paidLabel(value: number | null): string {
  if (value === null || value === undefined) return "flag";
  return String(value);
}

export default function PolicySyncSection() {
  const [month, setMonth] = useState(currentMonthIST());
  const [preview, setPreview] = useState<HrPolicyResyncPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const load = async (target: string) => {
    setLoading(true); setErr(null);
    try {
      setPreview(await previewPolicyResync(target));
    } catch (e) { setErr(e instanceof Error ? e.message : "Preview failed"); setPreview(null); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(month); setNote(null); }, [month]);

  const apply = async () => {
    setBusy(true); setErr(null); setNote(null);
    try {
      const out = await applyPolicyResync(month);
      setPreview(out);
      setNote(`Re-synced ${out.applied ?? 0} approved leave row(s) for ${monthLabel(month)}.`);
      setConfirm(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Re-sync failed"); setConfirm(false); }
    finally { setBusy(false); }
  };

  const changed = preview?.summary.changed ?? 0;
  const rows = preview?.rows ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">Leave allowance re-sync</h4>
          <p className="mt-0.5 max-w-3xl text-[11px] text-zinc-500">
            Policy saves immediately change the Attendance Summary and all future approvals. Already-approved leaves keep the
            paid days stored at decision time — preview and re-sync a month here to recalculate them under the current policy.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className={field} aria-label="Re-sync month" />
          <button type="button" onClick={() => void load(month)} disabled={loading || busy} className="rounded-lg bg-zinc-100 px-2.5 py-1.5 text-[11px] font-bold text-zinc-600 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Preview</button>
          <button type="button" onClick={() => setConfirm(true)} disabled={loading || busy || changed === 0} className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-40">
            {busy ? "Working…" : "Apply re-sync"}
          </button>
        </div>
      </div>
      {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</div>}
      {note && <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{note}</div>}
      {loading && !preview && <p className="py-4 text-center text-xs text-zinc-500 animate-pulse">Checking approved leaves…</p>}
      {preview && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-zinc-500">
            {monthLabel(preview.month)} · {preview.summary.total} approved leave row(s) starting this month · <b className={changed > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}>{changed} would change</b>
          </p>
          {rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-300 px-3 py-4 text-center text-[11px] text-zinc-500 dark:border-zinc-700">No approved leaves start in {monthLabel(preview.month)}.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full min-w-[760px] border-collapse text-xs">
                <thead className="bg-zinc-50 text-left text-[10px] uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
                  <tr><th className="px-2 py-2">Employee</th><th className="px-2 py-2">Leave</th><th className="px-2 py-2">Dates</th><th className="px-2 py-2">Days</th><th className="px-2 py-2">Paid days now</th><th className="px-2 py-2">After re-sync</th><th className="px-2 py-2">Allowance</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-t border-zinc-100 dark:border-zinc-800/80">
                      <td className="px-2 py-1.5 font-semibold">{row.memberLegalName || row.memberName || "Employee"}</td>
                      <td className="px-2 py-1.5">{row.leaveTypeName}</td>
                      <td className="px-2 py-1.5 text-zinc-500">{row.startDate === row.endDate ? shortDate(row.startDate) : `${shortDate(row.startDate)} → ${shortDate(row.endDate)}`}</td>
                      <td className="px-2 py-1.5 tabular-nums">{row.days}</td>
                      <td className="px-2 py-1.5 tabular-nums text-zinc-500">{paidLabel(row.currentPaidDays)}</td>
                      <td className="px-2 py-1.5 tabular-nums font-bold">
                        {paidLabel(row.nextPaidDays)}
                        {row.changed && <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-600 dark:text-amber-400">changes</span>}
                      </td>
                      <td className="px-2 py-1.5 text-[10px] text-zinc-500">{row.allowanceLabel || row.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        title="Re-sync approved leave allowances?"
        message={<>Recalculate paid days for <b>{changed}</b> approved leave row(s) in <b>{monthLabel(month)}</b> under the current policy? Attendance Summary updates immediately and the action is logged.</>}
        confirmLabel="Apply re-sync"
        danger={false}
        busy={busy}
        onConfirm={() => void apply()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
