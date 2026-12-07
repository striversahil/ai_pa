"use client";

// FieldReportsCard — read-only confirmation history inside the Customer Master
// drawer. The source, day and the mapped facts stay visible so an editor can
// see exactly where an automatic change came from.
import { useEffect, useState } from "react";
import { ChevronDown, ClipboardList } from "lucide-react";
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
    <section className="mt-3 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-zinc-800 dark:bg-zinc-900/50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-zinc-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40 dark:hover:bg-zinc-800/40 sm:px-5"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <ClipboardList className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Field reports</span>
            <span className="mt-0.5 block text-[11px] text-zinc-500 dark:text-zinc-400">
              {loading ? "Checking confirmed updates…" : drafts.length ? `${drafts.length} confirmed update${drafts.length === 1 ? "" : "s"}` : "No confirmed updates yet"}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {open ? "Hide" : "Show"}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open ? (
        <div className="space-y-2 border-t border-zinc-100 px-4 py-3.5 dark:border-zinc-800/80 sm:px-5">
          {!loading && drafts.length === 0 ? (
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400">No confirmed field report has written to this customer yet.</p>
          ) : null}
          {drafts.map((draft) => (
            <div key={draft.id} className="rounded-xl border border-zinc-200/80 bg-zinc-50/40 p-3 dark:border-zinc-800 dark:bg-zinc-900/30">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-200">{draft.day || draft.submittedAt.slice(0, 10)}</span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{draft.sourceLabel}</span>
                {draft.staffName ? <span className="text-[11px] text-zinc-500 dark:text-zinc-400">· {draft.staffName}</span> : null}
                <span className="ml-auto rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">{draft.customerAction || "update"}</span>
              </div>
              <div className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {DRAFT_FIELDS.filter((field) => draft.mapped[field]).map((field) => (
                  <p key={field} className="truncate text-[11px] text-zinc-600 dark:text-zinc-300">
                    <span className="text-zinc-400 dark:text-zinc-500">{draftFieldLabel(field)}:</span> {draft.mapped[field]}
                  </p>
                ))}
                {draft.extra.filter((answer) => answer.value).map((answer) => (
                  <p key={answer.key} className="truncate text-[11px] text-zinc-600 dark:text-zinc-300">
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