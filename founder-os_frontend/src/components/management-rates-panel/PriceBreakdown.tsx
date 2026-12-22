"use client";

// PriceBreakdown — readable vendor → customer price trail for a decided line.
// Used by the closed/decided list and the committed rate card so the vendor
// rate, vendor discount, customer discount, list, base and markup are never a
// single cramped run-on line.
import type { ReactNode } from "react";
import type { EnquiryItem } from "@/types";
import { listRateFromNet, round2, selectedQuoteRow, vendorDiscountOf } from "@/enquiry/pricing";

const money = (n: number | null | undefined): string => {
  const v = round2(Number(n) || 0);
  return `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
};

function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</span>
      <span className={`text-right text-xs ${strong ? "font-extrabold text-emerald-500 dark:text-emerald-400" : "font-semibold text-[var(--text-primary)]"}`}>
        {children}
      </span>
    </div>
  );
}

export default function PriceBreakdown({ item, className = "" }: { item: EnquiryItem; className?: string }) {
  const quote = selectedQuoteRow(item);
  const vendor = String(quote?.vendor ?? item.selectedVendor ?? "").trim();
  const vendorRate = quote?.rate !== undefined && quote?.rate !== null ? Number(quote.rate) : null;
  const vDisc = vendorDiscountOf(item);
  const cDisc = Number((item as any).finalDiscountPercent) || 0;
  const finalRate = Number(item.finalRate) || 0;
  const listRate = cDisc > 0 ? round2(listRateFromNet(finalRate, cDisc)) : finalRate;
  // Vendor base uses the vendor discount when present; if only a customer
  // discount was recorded (direct final / legacy) fall back to that.
  const effectiveDisc = vDisc > 0 ? vDisc : cDisc;
  const base = vendorRate !== null && vendorRate > 0 ? round2(vendorRate * (1 - effectiveDisc / 100)) : null;
  const markup = (item as any).markup !== undefined && (item as any).markup !== null
    ? Number((item as any).markup)
    : base !== null ? round2(finalRate - base) : null;

  return (
    <div className={`space-y-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)]/35 p-2.5 ${className}`}>
      <Row label="Vendor quote">
        {vendorRate !== null && vendorRate > 0 ? (
          <span>
            {vendor ? <span className="mr-1.5 text-[var(--text-secondary)]">{vendor}</span> : null}
            {money(vendorRate)}
          </span>
        ) : (
          <span className="text-[var(--text-secondary)]">Direct final — no vendor quote</span>
        )}
      </Row>
      {vDisc > 0 ? (
        <Row label="Vendor discount">
          <span className="text-emerald-600 dark:text-emerald-400">{vDisc}% off</span>
          {vendorRate !== null && vendorRate > 0 ? (
            <span className="ml-1.5 font-normal text-[var(--text-secondary)]">· base {money(round2(vendorRate * (1 - vDisc / 100)))}</span>
          ) : null}
        </Row>
      ) : null}
      <Row label="Customer discount">
        {cDisc > 0 ? (
          <span>
            {cDisc}% off
            <span className="ml-1.5 font-normal text-[var(--text-secondary)]">· list {money(listRate)}</span>
          </span>
        ) : vDisc > 0 ? (
          <span className="text-amber-600 dark:text-amber-400">Not recorded · list {money(finalRate)}</span>
        ) : (
          <span className="font-normal text-[var(--text-secondary)]">None · list {money(listRate)}</span>
        )}
      </Row>
      {base !== null && vDisc === 0 ? (
        <Row label="Base after discount">
          <span className="font-normal text-[var(--text-secondary)]">{money(base)}</span>
        </Row>
      ) : null}
      {markup !== null ? (
        <Row label="Markup">
          <span className={markup < 0 ? "text-amber-600 dark:text-amber-400" : ""}>{money(markup)}</span>
        </Row>
      ) : null}
      <Row label="Quoted to customer" strong>
        {money(finalRate)}
        {(item as any).rateUnit ? <span className="ml-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">/ {String((item as any).rateUnit)}</span> : null}
      </Row>
    </div>
  );
}
