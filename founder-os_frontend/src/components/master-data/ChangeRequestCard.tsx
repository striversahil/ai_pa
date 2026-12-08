"use client";

// ChangeRequestCard — one telecaller edit waiting for approval: who asked,
// why, every field old → new, and (for a team lead of that region / the sales
// head) Approve or Reject-with-note. Shared by the Customer Master queue panel
// and the client's drawer, so both doors decide the same way.
import { useState } from "react";
import { approveCustomerChange, rejectCustomerChange, type ChangeRequest } from "@/customer-records/changes";
import { fieldLabel, showValue } from "@/customer-records/log";
import { fmtDayYear } from "@/lib/format";

const INPUT = "px-2.5 py-1.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs text-[var(--text-primary)] outline-none";

export default function ChangeRequestCard({ r, showClient = false, onOpen }: {
  r: ChangeRequest;
  showClient?: boolean;
  onOpen?: (customerId: string) => void;
}) {
  const [mode, setMode] = useState<"" | "reject">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e: any) { setErr(e?.message || "Failed"); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
          {showClient ? (
            onOpen ? <button type="button" onClick={() => onOpen(r.customerId)} className="hover:underline">{r.customerName || r.customerId}</button>
              : (r.customerName || r.customerId)
          ) : "Change awaiting approval"}
          <span className="ml-2 text-[11px] font-normal text-[var(--text-tertiary)]">{r.region || "no region"}</span>
        </p>
        <span className="text-[11px] text-[var(--text-tertiary)]">
          by {r.requestedByName || "—"}{r.createdAt ? ` · ${fmtDayYear(r.createdAt)}` : ""}
        </span>
      </div>
      <ul className="space-y-0.5">
        {r.changes.fields.map((k) => (
          <li key={k} className="text-[12px] leading-snug text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">{fieldLabel(k)}:</span>{" "}
            <span className="line-through opacity-60">{showValue(r.changes.before[k])}</span> → <span>{showValue(r.changes.after[k])}</span>
          </li>
        ))}
      </ul>
      {r.note ? <p className="text-[11px] italic text-[var(--text-tertiary)]">Reason: {r.note}</p> : null}
      {r.needsSalesHead ? <p className="text-[11px] text-amber-600 dark:text-amber-400">Touches region / state / country — sales head approves.</p> : null}
      {r.canDecide && mode === "" && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => run(() => approveCustomerChange(r.id))}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Approve &amp; apply</button>
          <button type="button" onClick={() => setMode("reject")} className="text-xs font-bold text-rose-500">Reject</button>
        </div>
      )}
      {r.canDecide && mode === "reject" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${INPUT} min-w-[200px] flex-1`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (the agent sees this)" />
          <button type="button" disabled={busy || !note.trim()} onClick={() => run(() => rejectCustomerChange(r.id, note))}
            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Reject</button>
          <button type="button" onClick={() => setMode("")} className="text-xs font-bold text-[var(--text-secondary)]">Back</button>
        </div>
      )}
      {!r.canDecide ? <p className="text-[11px] text-[var(--text-tertiary)]">Waiting for a team lead of {r.region || "this region"} or the sales head.</p> : null}
      {err && <p className="text-[11px] font-semibold text-rose-500">{err}</p>}
    </div>
  );
}
