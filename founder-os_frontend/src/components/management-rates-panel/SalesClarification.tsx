"use client";

// Sales' latest answer to a spec/size ask, pinned on the item card right above
// the vendor rates + markup inputs, so management prices the line with the
// clarification in view instead of digging through the loop history.
import type { EnquiryItem } from "@/types";
import { historyDateChip } from "@/types";
import { latestSalesClarification } from "@/enquiry/item-desk";

export default function SalesClarification({ item }: { item: EnquiryItem }) {
  const c = latestSalesClarification(item);
  if (!c) return null;
  return (
    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px] leading-relaxed">
      <p className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
        Sales clarification {historyDateChip(c.at) ? `· ${historyDateChip(c.at)}` : ""}
      </p>
      <p className="mt-0.5 whitespace-pre-wrap font-semibold text-[var(--text-primary)]">{c.text}</p>
      <p className="mt-1 whitespace-pre-wrap text-[var(--text-tertiary)]">Asked: {c.asked}</p>
    </div>
  );
}
