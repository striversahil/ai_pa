"use client";

// CurrentEstimates — the client's OPEN Zoho estimates (sent + draft) with
// their line items and prices, directly above Business History, so an agent on
// a call can talk about the current order line by line. When an estimate
// converts or is declined it leaves this list and is appended to Business
// History by the 15-min sync (founder request 2026-12-08). Renders nothing
// when the client has no open estimate.
import { FileText } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchCustomerEstimates, inr, qtyLabel, type CustomerEstimate } from "@/customer-records/estimates";
import { fmtDayYear } from "@/lib/format";
import SectionCard from "./SectionCard";

function StatusChip({ status }: { status: string }) {
  const sent = status.toLowerCase() === "sent";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${sent
      ? "bg-sky-500/10 text-sky-700 dark:text-sky-300"
      : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400"}`}>
      {sent ? "Sent" : "Draft"}
    </span>
  );
}

function EstimateCard({ est }: { est: CustomerEstimate }) {
  return (
    <article className="rounded-xl border border-zinc-200/90 dark:border-zinc-800">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-bold text-zinc-900 dark:text-zinc-100">{est.estimateNumber}</span>
          <StatusChip status={est.status} />
          {est.date ? <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{fmtDayYear(est.date)}</span> : null}
        </div>
        <span className="text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{inr(est.total)}</span>
      </header>
      {est.items.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="text-[10px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-3 py-1.5 font-semibold">Item</th>
                <th className="px-2 py-1.5 text-right font-semibold">Qty</th>
                <th className="px-2 py-1.5 text-right font-semibold">Rate</th>
                <th className="px-3 py-1.5 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {est.items.map((it, i) => (
                <tr key={`${it.name}-${i}`} className="border-t border-zinc-100 align-top dark:border-zinc-800/70">
                  <td className="px-3 py-1.5 text-zinc-800 dark:text-zinc-200">
                    <span className="font-medium">{it.name || it.description}</span>
                    {it.name && it.description ? (
                      <span className="block whitespace-pre-line text-[11px] text-zinc-500 dark:text-zinc-400">{it.description}</span>
                    ) : null}
                    {it.discount && it.discount !== "0" && it.discount !== "0%" ? (
                      <span className="block text-[10px] text-emerald-600 dark:text-emerald-400">Discount {it.discount}</span>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-zinc-700 dark:text-zinc-300">{qtyLabel(it)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-zinc-700 dark:text-zinc-300">{inr(it.rate)}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums font-medium text-zinc-900 dark:text-zinc-100">{inr(it.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-3 py-2 text-[11px] text-zinc-500 dark:text-zinc-400">
          Items are still being fetched from Zoho — they appear within a few sync ticks.
        </p>
      )}
      <footer className="space-y-0.5 border-t border-zinc-100 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        <p>
          {[est.agent && `Agent ${est.agent}`, est.contactName && `Contact ${est.contactName}`, est.enquiryNumber && `Enquiry ${est.enquiryNumber}`, est.region]
            .filter(Boolean).join(" · ") || "—"}
        </p>
        {est.nextStep ? <p className="text-amber-700 dark:text-amber-300">Next step: {est.nextStep}{est.nextStepDate ? ` (${fmtDayYear(est.nextStepDate)})` : ""}</p> : null}
        {est.lastNote ? <p className="line-clamp-2">Last note{est.lastNoteAt ? ` (${est.lastNoteAt})` : ""}: {est.lastNote}</p> : null}
      </footer>
    </article>
  );
}

export default function CurrentEstimates({ customerId }: { customerId: string }) {
  const q = useLiveQuery(() => fetchCustomerEstimates(customerId), { events: ["estimates", "master-data"], deps: [customerId] });
  const rows = q.data ?? [];
  if (q.loading && rows.length === 0) {
    return <div className="h-20 animate-pulse rounded-2xl border border-zinc-200/70 bg-white dark:border-zinc-800 dark:bg-zinc-900/50" />;
  }
  if (rows.length === 0) return null;
  const open = rows.reduce((s, e) => s + (Number(e.total) || 0), 0);
  return (
    <SectionCard icon={FileText} tone="sky" title={`Current estimates (${rows.length})`}
      hint={`Open in Zoho · ${inr(open)} quoted — talk the client through each line`}>
      <div className="space-y-2">{rows.map((e) => <EstimateCard key={e.estimateId} est={e} />)}</div>
    </SectionCard>
  );
}
