// Stock status chip shared by the inventory table (moved out of the retired
// category board — the tab strip owns the split now).
import React from "react";
import type { HrInventoryItem } from "@/hr/types";
import { stockTone } from "@/hr/inventory";

const TONE: Record<"out" | "low", string> = {
  out: "border-rose-500/30 bg-rose-500/10 text-rose-500",
  low: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
};

export default function StockBadge({ item }: { item: HrInventoryItem }) {
  const tone = stockTone(item);
  if (tone === "ok") return null;
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${TONE[tone]}`}>
      {tone === "out" ? "Out of stock" : "Low stock"}
    </span>
  );
}
