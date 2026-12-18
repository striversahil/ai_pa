"use client";

// QuoteAuditTrail — the quotation's own audit history (core_log, domain
// 'quote'), rendered beside the follow-up notes. Every edit, status move,
// acceptance and note shows who / when / what changed.
import React from "react";
import type { QuoteAuditRow } from "@/core-quote/api";
import { istDate } from "@/core-quote/document";

const LABEL: Record<string, string> = {
  "quote.created": "Quote created",
  "quote.updated": "Quote updated",
  "quote.issued": "Issued",
  "quote.sent": "Sent to client",
  "quote.accepted": "Accepted → Sales Order",
  "quote.declined": "Declined",
  "quote.comment_added": "Follow-up note added",
};

function when(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const time = new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return `${istDate(iso)} ${time}`;
}

export default function QuoteAuditTrail({ rows }: { rows: QuoteAuditRow[] }) {
  return (
    <section>
      <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Audit trail</h4>
      <ol className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.id} className="rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-bold text-[var(--text-primary)]">{LABEL[r.eventType] || r.action || r.eventType}</span>
              {r.actorName ? <span>· {r.actorName}</span> : null}
              <span className="ml-auto font-mono text-[10px] text-[var(--text-tertiary)]">{when(r.createdAt)}</span>
            </div>
            {r.fromValue || r.toValue ? (
              <p className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
                {r.fromValue || "—"} → {r.toValue || "—"}
              </p>
            ) : null}
            {r.note ? <p className="mt-0.5 whitespace-pre-wrap text-[10px] text-[var(--text-tertiary)]">{r.note}</p> : null}
          </li>
        ))}
        {rows.length === 0 ? (
          <li className="rounded-lg border border-dashed border-[var(--border-card)] p-3 text-center text-[11px] text-[var(--text-tertiary)]">
            No audit entries yet.
          </li>
        ) : null}
      </ol>
    </section>
  );
}
