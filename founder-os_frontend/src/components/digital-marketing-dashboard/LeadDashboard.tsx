"use client";

// LeadDashboard — live digital lead pipeline from Sales Quick Capture.
// Counts + per-lead rows: qualified shows the Enquiry number, unqualified
// shows the sales agent's mandatory reason.
import { useState } from "react";
import { deleteDigitalLead } from "@/digital-marketing/api";
import { fetchDmLeadAttribution, refreshDmLeadAttribution } from "@/lead-attribution/api";
import AttributionChip from "@/components/lead-attribution/AttributionChip";
import type { DmLeadDashboard, DmLeadRow } from "@/digital-marketing/types";

const STAGE_META: Record<string, { label: string; cls: string }> = {
  new: { label: "Unattended", cls: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30" },
  qualified: { label: "Qualified", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
  unqualified: { label: "Unqualified", cls: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30" },
};

function Tile({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3">
      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">{label}</div>
      <div className={`mt-0.5 text-2xl font-extrabold font-mono ${cls}`}>{value}</div>
    </div>
  );
}

function LeadCard({ lead, onDeleted }: { lead: DmLeadRow; onDeleted: () => void }) {
  const meta = STAGE_META[lead.stage] ?? STAGE_META.new;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState("");

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    setErr("");
    try {
      await deleteDigitalLead(lead.id);
      setConfirmDelete(false);
      onDeleted();
    } catch (e: any) {
      setErr(e?.message || "Could not delete lead");
      setDeleting(false);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold text-[var(--color-brand-indigo)]">{lead.leadNo || "Lead"}</span>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}>{meta.label}</span>
        {lead.sourceName ? (
          <span className="rounded-full border border-[var(--border-card)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">{lead.sourceName}</span>
        ) : null}
        <AttributionChip
          attribution={lead.attribution}
          leadId={lead.id}
          leadLabel={lead.leadNo}
          onLoad={() => fetchDmLeadAttribution(lead.id)}
          onRefresh={() => refreshDmLeadAttribution(lead.id)}
        />
        <span className="ml-auto font-mono text-[10px] text-[var(--text-tertiary)]">{lead.occurredAt}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
        {lead.contactName || lead.clientCompany ? <span>{[lead.contactName, lead.clientCompany].filter(Boolean).join(" · ")}</span> : null}
        {lead.contactPhone ? <span className="font-mono">{lead.contactPhone}</span> : null}
      </div>
      {lead.rawText ? (
        <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-[var(--text-primary)]">{lead.rawText}</p>
      ) : null}
      {lead.stage === "qualified" ? (
        <div className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          Enquiry: <span className="font-mono">{lead.enquiryNumber || lead.estNumber || "—"}</span>
          {lead.qualifiedAt ? <span className="ml-2 font-normal text-[var(--text-tertiary)]">qualified {lead.qualifiedAt}</span> : null}
        </div>
      ) : null}
      {lead.stage === "unqualified" ? (
        <div className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
          Reason: <span className="font-normal text-[var(--text-secondary)]">{lead.reason || "—"}</span>
          {lead.unqualifiedBy ? <span className="ml-2 font-normal text-[var(--text-tertiary)]">by {lead.unqualifiedBy}</span> : null}
        </div>
      ) : null}
      {lead.stage === "new" ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-amber-700 dark:text-amber-300">
            Not attended yet — waiting in Sales Quick Capture.
          </div>
          {confirmDelete ? (
            <span className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void remove()}
                className="rounded-lg border-0 bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? "Deleting…" : "Confirm delete"}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-[var(--border-card)] px-2.5 py-1 text-[10px] font-bold text-[var(--text-secondary)] cursor-pointer"
              >
                Keep
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => { setErr(""); setConfirmDelete(true); }}
              title="Delete this unattended lead from the dashboard (marked unqualified in Quick Capture)"
              className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[10px] font-bold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              Delete
            </button>
          )}
        </div>
      ) : null}
      {err ? <p className="mt-1 text-[11px] font-semibold text-[var(--color-danger)]">{err}</p> : null}
    </div>
  );
}

export default function LeadDashboard({ data, onChanged }: { data: DmLeadDashboard; onChanged?: () => void }) {
  const counts = data.counts;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Digital leads" value={counts.total} cls="text-[var(--text-primary)]" />
        <Tile label="Unattended" value={counts.new} cls="text-amber-600 dark:text-amber-400" />
        <Tile label="Qualified" value={counts.qualified} cls="text-emerald-600 dark:text-emerald-400" />
        <Tile label="Unqualified" value={counts.unqualified} cls="text-rose-600 dark:text-rose-400" />
      </div>
      {data.rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-card)] p-8 text-center text-sm text-[var(--text-tertiary)]">
          No digital leads in this window yet.
        </div>
      ) : (
        <div className="space-y-2">
          {data.rows.map((lead) => <LeadCard key={lead.id} lead={lead} onDeleted={() => onChanged?.()} />)}
        </div>
      )}
    </div>
  );
}
