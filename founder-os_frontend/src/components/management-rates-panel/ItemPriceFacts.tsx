"use client";

// Purchase price vs quoted rate for ONE item, shown right above its open
// queries in the Management item card (founder ask 2026-12-17): management
// answers a query with the item's money in view, without scrolling the steps.
import type { EnquiryItem, EnquiryItemRate } from "@/types";
import { inr } from "@/lib/format";
import { marginFromFinal, round2 } from "@/enquiry/pricing";

/** The decided quote, else the cheapest one procurement logged. */
export function purchaseQuote(it: EnquiryItem): { q: EnquiryItemRate; decided: boolean } | null {
  const all = it.rates ?? [];
  const rates = all.filter((r) => Number(r.rate) > 0);
  if (rates.length === 0) return null;
  const idx = it.selectedRateIdx;
  const byIdx = idx != null && Number(all[idx]?.rate) > 0 ? all[idx] : undefined;
  const chosen = byIdx ?? (it.selectedVendor ? rates.find((r) => r.vendor === it.selectedVendor) : undefined);
  if (chosen) return { q: chosen, decided: true };
  return { q: rates.reduce((a, b) => (b.rate < a.rate ? b : a)), decided: false };
}

function Fact({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-[var(--bg-card)] px-2.5 py-2">
      <p className="text-[9px] font-extrabold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</p>
      <p className={`text-sm font-extrabold ${strong ? "text-indigo-600 dark:text-indigo-400" : "text-[var(--text-primary)]"}`}>{value}</p>
      {sub && <p className="text-[10px] text-[var(--text-secondary)]">{sub}</p>}
    </div>
  );
}

export default function ItemPriceFacts({ it }: { it: EnquiryItem }) {
  const pq = purchaseQuote(it);
  const quoted = Number(it.finalRate) > 0 ? Number(it.finalRate) : null;
  const unit = it.rateUnit || pq?.q.size || "";
  // `it.markup` is stored as a rupee AMOUNT (final − vendor rate), never a
  // percentage — derive the true % with the shared pricing helper. Customer
  // discount is disclosure-only and never changes the purchase base.
  const markupPct = pq && quoted ? marginFromFinal(Number(pq.q.rate), it.finalDiscountPercent, quoted) : null;
  return (
    <div className="grid gap-2 rounded-xl border border-violet-500/30 bg-violet-500/5 p-2 sm:grid-cols-3">
      <Fact label={pq?.decided ? "Purchase price (chosen)" : "Purchase price (lowest quote)"}
        value={pq ? inr(pq.q.rate) : "No vendor quote yet"}
        sub={pq ? [pq.q.vendor, pq.q.size, pq.q.discountPercent ? `${pq.q.discountPercent}% vendor discount` : ""].filter(Boolean).join(" · ") : undefined} />
      <Fact label="Quoted to sales" value={quoted ? inr(quoted) : "Not decided yet"} strong
        sub={quoted ? [unit && `per ${unit}`, it.finalDiscountPercent ? `${it.finalDiscountPercent}% customer off` : ""].filter(Boolean).join(" · ") || undefined : undefined} />
      <Fact label="Markup" value={markupPct != null ? `${round2(markupPct)}%` : "—"}
        sub={pq && quoted ? `${inr(quoted - pq.q.rate)} over purchase` : undefined} />
    </div>
  );
}
