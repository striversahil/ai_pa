"use client";

// QuotationCard — one app quotation in a Quotation region column (Zoho-sent
// estimates keep FollowUpCard beside it).
import React from "react";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { isStaleQuote, quoteStatusLabel } from "@/core-quote/queue";
import type { CoreQuote } from "@/core-quote/types";

const TONE: Record<string, "neutral" | "info" | "brand" | "success" | "danger"> = {
  draft: "neutral", issued: "info", sent: "brand", accepted: "success", declined: "danger",
};

export default function QuotationCard({ quote: q, onOpen }: { quote: CoreQuote; onOpen: () => void }) {
  const stale = isStaleQuote(q.lastNoteAt, q.createdAt);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full rounded-xl border border-[var(--border-card)] bg-[var(--bg-app)] p-3 text-left transition hover:border-brand-indigo/60 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-indigo/40"
    >
      <div className="flex items-start gap-2">
        <FileText size={14} className="mt-0.5 shrink-0 text-brand-indigo" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-[var(--text-primary)]" title={q.clientName}>{q.clientName || "Client"}</p>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            <span className="font-mono">{q.quoteNo}</span>
            {q.createdBy ? <> · {q.createdBy}</> : null}
          </p>
        </div>
        <span className="shrink-0 text-xs font-bold tabular-nums text-[var(--text-primary)]">{inrShort(Number(q.total) || 0)}</span>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <Badge tone={TONE[q.status] ?? "neutral"}>{quoteStatusLabel(q)}</Badge>
        <Badge tone={stale ? "warning" : "success"} dot>{q.lastNoteAt ? (stale ? "Follow-up due" : "Noted recently") : "No note yet"}</Badge>
      </div>
    </button>
  );
}
