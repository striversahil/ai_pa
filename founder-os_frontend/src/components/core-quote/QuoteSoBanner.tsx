"use client";

// QuoteSoBanner — the linked Sales Order summary inside the quote drawer.
import React from "react";
import { inr } from "@/lib/format";
import { LIFECYCLE_META } from "@/crm/types";
import type { CrmOrder } from "@/crm/types";
import { dispatchCategoryLabel, dispatchMethodLabel } from "@/core-quote/dispatch-config";
import type { CoreQuote } from "@/core-quote/types";

export default function QuoteSoBanner({ quote, order }: { quote: CoreQuote; order?: CrmOrder | null }) {
  if (!quote.soNumber) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-200">
      <span className="font-mono font-semibold">{quote.soNumber}</span>
      {order ? (
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${LIFECYCLE_META[order.lifecycle]?.chip ?? ""}`}>
          {LIFECYCLE_META[order.lifecycle]?.label ?? order.lifecycle}
        </span>
      ) : null}
      <span className="font-semibold">{inr(Number(order?.value ?? quote.soValue ?? 0) || 0)}</span>
      <span className="text-emerald-700/80 dark:text-emerald-300/80">
        {order
          ? order.lifecycle === "cancelled"
            ? "sales order cancelled at dispatch"
            : `${order.itemCount ?? order.items?.length ?? 0} line(s) on the dispatch floor`
          : "linked sales order on the dispatch floor"}
      </span>
      {order?.dispatchRefNo || order?.dispatchNote ? (
        <p className="w-full border-t border-emerald-500/20 pt-1.5 text-[11px] text-emerald-800/90 dark:text-emerald-200/90">
          {order.dispatchRefNo ? <span className="font-mono font-semibold">Ref {order.dispatchRefNo}</span> : null}
          {order.dispatchCategory || order.dispatchMethod ? (
            <span className="ml-2 font-semibold">
              Transport &amp; Delivery: {dispatchCategoryLabel(order.dispatchCategory)}
              {order.dispatchMethod ? ` → ${dispatchMethodLabel(order.dispatchCategory, order.dispatchMethod)}` : ""}
            </span>
          ) : null}
          {order.dispatchRemarks ? <span className="block whitespace-pre-wrap">{order.dispatchRemarks}</span> : null}
          {order.dispatchNote ? <span className="whitespace-pre-wrap">{order.dispatchRefNo || order.dispatchCategory ? " — " : ""}{order.dispatchNote}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
