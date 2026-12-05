"use client";

// FieldReportsCard — read-only confirmation history inside the Customer Master
// drawer. The source, day and the mapped facts stay visible so an editor can
// see exactly where an automatic change came from.
import { useEffect, useState } from "react";
import { fetchCustomerReports } from "@/field-reporting/api";
import { DRAFT_FIELDS, draftFieldLabel, type FieldReportDraft } from "@/field-reporting/types";

export default function FieldReportsCard({ customerId }: { customerId: string }) {
  const [drafts, setDrafts] = useState<FieldReportDraft[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    setLoading(true);
    fetchCustomerReports(customerId)
      .then((body) => { if (alive) setDrafts(body.drafts ?? []); })
      .catch(() => { if (alive) setDrafts([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [customerId]);

  return (
    <section className="mt-4 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
        <h4 className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Field reports</h4>
        <span className="rounded-full bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-bold text-indigo-600 dark:text-indigo-400">{loading ? "…" : drafts.length}</span>
        <span className="flex-1" />
        <span className="text-[10px] text-zinc-400 dark:text-zinc-500">{open ? "Hide" : "Show"}</span>
      </button>
      {open && !loading && drafts.length === 0 ? (
        <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">No confirmed field report has written to this customer yet.</p>
      ) : null}
      {open ? (
        <div className="mt-2 space-y-2">
          {drafts.map((draft) => (
            <div key={draft.id} className="rounded-xl border border-zinc-200/80 p-2 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-zinc-700 dark:text-zinc-200">{draft.day || draft.submittedAt.slice(0, 10)}</span>
                <span className="text-[10px] text-zinc-500 dark:text-zinc-400">{draft.sourceLabel}</span>
                {draft.staffName ? <span className="text-[10px] text-zinc-500 dark:text-zinc-400">· {draft.staffName}</span> : null}
                <span className="ml-auto rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600 dark:text-emerald-400">{draft.customerAction || "update"}</span>
              </div>
              <div className="mt-1 grid gap-x-3 gap-y-0.5 sm:grid-cols-2">
                {DRAFT_FIELDS.filter((field) => draft.mapped[field]).map((field) => (
                  <p key={field} className="truncate text-[10px] text-zinc-600 dark:text-zinc-300">
                    <span className="text-zinc-400 dark:text-zinc-500">{draftFieldLabel(field)}:</span> {draft.mapped[field]}
                  </p>
                ))}
                {draft.extra.filter((answer) => answer.value).map((answer) => (
                  <p key={answer.key} className="truncate text-[10px] text-zinc-600 dark:text-zinc-300">
                    <span className="text-zinc-400 dark:text-zinc-500">{answer.label}:</span> {answer.value}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
