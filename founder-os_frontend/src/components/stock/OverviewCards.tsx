"use client";

// OverviewCards.tsx — the inventory health strip (server aggregate, 60 s cache).
import React from "react";
import { Boxes, ClipboardList, Clock, IndianRupee, PackageX, Warehouse } from "lucide-react";
import { KpiCard } from "@/components/ui/KpiCard";
import { money, fmtQty } from "@/stock/format";
import type { StockOverview } from "@/stock/types";

export function OverviewCards({ data }: { data: StockOverview | null }) {
  const o = data;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <KpiCard title="Variants" value={fmtQty(o?.items ?? 0)} icon={<Boxes size={18} />} hint={`${fmtQty(o?.locations ?? 0)} locations · ${fmtQty(o?.incomplete ?? 0)} need specs`} />
      <KpiCard title="On hand" value={fmtQty(o?.units ?? 0)} icon={<Warehouse size={18} />} accent="info" hint="Sum of approved movements" />
      <KpiCard title="Stock value" value={money(o?.value ?? 0)} icon={<IndianRupee size={18} />} accent="violet" hint="At weighted average cost" />
      <KpiCard title="Out of stock" value={fmtQty(o?.out ?? 0)} icon={<PackageX size={18} />} accent="danger" hint={`${fmtQty(o?.low ?? 0)} low`} />
      <KpiCard title="To order" value={fmtQty(o?.pendingToOrder ?? 0)} icon={<ClipboardList size={18} />} accent="warning" hint="Fill to max, MOQ rounded" />
      <KpiCard title="Dead / pending" value={fmtQty(o?.dead ?? 0)} icon={<Clock size={18} />} accent="warning" hint={`${fmtQty(o?.pendingAdjust ?? 0)} adjustments awaiting approval`} />
    </div>
  );
}

export function StaleNote({ day, generatedAt }: { day?: string; generatedAt?: string }) {
  if (!generatedAt) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-tertiary)]">
      <Clock size={10} /> as of {day || generatedAt.slice(0, 10)}
    </span>
  );
}
