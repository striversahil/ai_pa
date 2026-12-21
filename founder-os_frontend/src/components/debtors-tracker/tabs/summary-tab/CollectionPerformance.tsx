"use client";

// CollectionPerformance — region-wise opening → invoiced → collections →
// closing roll-forward for an inclusive day period. All money comes from the
// backend `performance` block (same as-of maths as the ledger); this file only
// lays it out and edits the period selector.

import type { DebtorsPerformance, PerformanceRegionRow } from "@/debtors-tracker/types";
import { formatINR, shortDate } from "@/debtors-tracker/types";
import {
  salesRegionName, type DebtorRegionFilter, type DebtorRegionOption,
} from "@/debtors-tracker/regions";
import {
  activePerformancePreset, normalizePerformancePeriod, PERFORMANCE_PRESETS,
  periodForPreset, type FixedPerformancePreset, type PerformancePeriod,
} from "@/debtors-tracker/performance-period";
import { todayIST } from "@/debtors-tracker/promise";
import { Card } from "../../ui";
import { MetricCard } from "./MetricCard";

const TH = "px-3 py-2 text-right text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500";
const TD = "px-3 py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-300";

function regionFilterOf(region: string): DebtorRegionFilter {
  return region === "" ? "UNMAPPED" : (region as DebtorRegionFilter);
}

function RegionLabel({ row, regions }: { row: PerformanceRegionRow; regions?: readonly DebtorRegionOption[] }) {
  if (!row.region) return <span className="font-medium text-zinc-700 dark:text-zinc-300">Unmapped</span>;
  return (
    <span className="font-medium text-zinc-800 dark:text-zinc-200">
      {row.region} <span className="font-normal text-zinc-500 dark:text-zinc-400">· {salesRegionName(row.region, regions)}</span>
    </span>
  );
}

function PerformanceRow({
  row, regions, active, onPick,
}: {
  row: PerformanceRegionRow;
  regions?: readonly DebtorRegionOption[];
  active?: boolean;
  onPick?: () => void;
}) {
  const rateWidth = Math.max(0, Math.min(100, row.collectionRate));
  const change = row.receivableChange;
  return (
    <tr className={`border-t border-zinc-100 dark:border-zinc-800/60 ${active ? "bg-indigo-50/50 dark:bg-indigo-500/10" : ""}`}>
      <td className="px-3 py-2 text-left">
        {onPick ? (
          <button type="button" onClick={onPick} className="text-left hover:underline" title="Click to scope receivables below">
            <RegionLabel row={row} regions={regions} />
          </button>
        ) : <RegionLabel row={row} regions={regions} />}
      </td>
      <td className={TD}>{formatINR(row.opening, false)}</td>
      <td className={TD}>
        {formatINR(row.invoiced, false)}
        <div className="text-[10px] text-zinc-400 dark:text-zinc-500">{row.invoiceCount} bill{row.invoiceCount === 1 ? "" : "s"}</div>
      </td>
      <td className={TD}>{formatINR(row.netAddition, false)}</td>
      <td className={TD}>
        {formatINR(row.collections, false)}
        <div className="text-[10px] text-zinc-400 dark:text-zinc-500">
          {formatINR(row.invoiceCollections, false)} bills
          {row.advanceCollections > 0 ? ` · ${formatINR(row.advanceCollections, false)} adv` : ""}
          {row.unmatchedCollections > 0 ? ` · ${formatINR(row.unmatchedCollections, false)} unmatched` : ""}
        </div>
      </td>
      <td className={TD}>
        <div className="font-medium text-zinc-800 dark:text-zinc-200">{row.collectionRate.toFixed(1)}%</div>
        <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${rateWidth}%` }} />
        </div>
      </td>
      <td className={TD}>
        <div className="font-medium text-zinc-900 dark:text-zinc-100">{formatINR(row.closing, false)}</div>
        {Math.abs(change) > 0.005 && (
          <div className={`text-[10px] ${change > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
            {change > 0 ? "▲" : "▼"} {formatINR(Math.abs(change), false)} vs opening
          </div>
        )}
      </td>
    </tr>
  );
}

export default function CollectionPerformance({
  performance, lockedToRange, onPeriodChange, regions, activeRegion, onPickRegion, lastActivityDate,
}: {
  performance?: DebtorsPerformance | null;
  lockedToRange: boolean;
  onPeriodChange: (next: PerformancePeriod) => void;
  regions?: readonly DebtorRegionOption[];
  activeRegion?: DebtorRegionFilter;
  onPickRegion?: (filter: DebtorRegionFilter) => void;
  lastActivityDate?: string | null;
}) {
  if (!performance) return null;
  const today = todayIST();
  const activePreset = activePerformancePreset(performance, today);
  const totals = performance.totals;
  const pickPreset = (key: FixedPerformancePreset | "custom") => {
    if (key === "custom") {
      onPeriodChange({ preset: "custom", from: performance.from, to: performance.to });
      return;
    }
    onPeriodChange(periodForPreset(key, today));
  };
  const changeFrom = (from: string) => onPeriodChange(normalizePerformancePeriod({ preset: "custom", from, to: performance.to }, today));
  const changeTo = (to: string) => onPeriodChange(normalizePerformancePeriod({ preset: "custom", from: performance.from, to }, today));

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-100 px-5 py-4 dark:border-zinc-800/70">
        <div>
          <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Collection performance by region</h3>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            {shortDate(performance.from)} → {shortDate(performance.to)} · opening as of {shortDate(performance.openingDate)}
            {lastActivityDate && lastActivityDate < performance.to ? ` · activity through ${shortDate(lastActivityDate)}` : ""}
          </p>
        </div>
        {lockedToRange ? (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            Follows the selected As-of range
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
              Period
              <select
                value={activePreset}
                onChange={(e) => pickPreset(e.target.value as FixedPerformancePreset | "custom")}
                className="bg-transparent font-medium text-zinc-800 outline-none dark:text-zinc-200"
              >
                {PERFORMANCE_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                <option value="custom">Custom</option>
              </select>
            </label>
            {activePreset === "custom" && (
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <input
                  type="date"
                  value={performance.from}
                  max={today}
                  onChange={(e) => changeFrom(e.target.value)}
                  aria-label="Performance period start"
                  className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-zinc-800 outline-none dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-200"
                />
                <span>→</span>
                <input
                  type="date"
                  value={performance.to}
                  min={performance.from}
                  max={today}
                  onChange={(e) => changeTo(e.target.value)}
                  aria-label="Performance period end"
                  className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-zinc-800 outline-none dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-200"
                />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="space-y-4 p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard
            label="Total collected"
            value={formatINR(totals.collections, false)}
            hint={`${totals.receiptCount} receipts · ${formatINR(totals.invoiceCollections, false)} against bills · ${formatINR(totals.advanceCollections, false)} advances`}
            accent="emerald"
            emphasis
          />
          <MetricCard
            label="Invoiced in period"
            value={formatINR(totals.invoiced, false)}
            hint={`${totals.invoiceCount} bills booked · net addition ${formatINR(totals.netAddition, false)}`}
          />
          <MetricCard
            label="Net addition from invoicing"
            value={formatINR(totals.netAddition, false)}
            hint="Invoiced less receipts dated before the period on new bills"
            accent="sky"
          />
          <MetricCard
            label="Collection rate"
            value={`${totals.collectionRate.toFixed(1)}%`}
            hint="Invoice collections ÷ (opening receivable + net addition)"
            accent="emerald"
          />
          <MetricCard
            label="Receivable change"
            value={formatINR(totals.receivableChange, false)}
            hint={`${formatINR(totals.opening, false)} → ${formatINR(totals.closing, false)}`}
            accent={totals.receivableChange > 0 ? "rose" : "emerald"}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-xs">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">Region</th>
                <th className={TH}>Opening</th>
                <th className={TH}>Invoiced</th>
                <th className={TH}>Net addition</th>
                <th className={TH}>Collections</th>
                <th className={TH}>Collection rate</th>
                <th className={TH}>Closing</th>
              </tr>
            </thead>
            <tbody>
              {performance.rows.map((row) => {
                const filter = regionFilterOf(row.region);
                return (
                  <PerformanceRow
                    key={row.region || "unmapped"}
                    row={row}
                    regions={regions}
                    active={activeRegion === filter}
                    onPick={onPickRegion ? () => onPickRegion(filter) : undefined}
                  />
                );
              })}
              <tr className="border-t-2 border-zinc-200 bg-zinc-50/70 font-semibold dark:border-zinc-700 dark:bg-zinc-900/50">
                <td className="px-3 py-2 text-left text-zinc-900 dark:text-zinc-100">All regions</td>
                <td className={`${TD} font-semibold text-zinc-900 dark:text-zinc-100`}>{formatINR(totals.opening, false)}</td>
                <td className={`${TD} font-semibold text-zinc-900 dark:text-zinc-100`}>{formatINR(totals.invoiced, false)}</td>
                <td className={`${TD} font-semibold text-zinc-900 dark:text-zinc-100`}>{formatINR(totals.netAddition, false)}</td>
                <td className={`${TD} font-semibold text-zinc-900 dark:text-zinc-100`}>
                  {formatINR(totals.collections, false)}
                  <div className="text-[10px] font-normal text-zinc-400 dark:text-zinc-500">
                    {formatINR(totals.invoiceCollections, false)} bills · {formatINR(totals.advanceCollections, false)} adv
                  </div>
                </td>
                <td className={`${TD} font-semibold text-zinc-900 dark:text-zinc-100`}>{totals.collectionRate.toFixed(1)}%</td>
                <td className={`${TD} font-semibold text-zinc-900 dark:text-zinc-100`}>{formatINR(totals.closing, false)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-[11px] leading-relaxed text-zinc-400 dark:text-zinc-500">
          Closing = Opening + Invoiced − receipts dated before the period on new bills
          ({formatINR(totals.preReceiptsOnNew, false)})
          {Math.abs(totals.otherAdjustments) > 0.005 ? ` − other adjustments (${formatINR(totals.otherAdjustments, false)})` : ""}
          {" "}− invoice collections ({formatINR(totals.invoiceCollections, false)}). Advances
          ({formatINR(totals.advanceCollections, false)}) reduce Net due, not Total debtors receivable.
        </p>
      </div>
    </Card>
  );
}
