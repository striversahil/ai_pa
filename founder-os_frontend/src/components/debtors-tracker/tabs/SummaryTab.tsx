"use client";

import { useMemo, useState } from "react";
import type { CustomerAgeingRow, DebtorsAsOfCompare, DebtorsPerformance, LiveCollection, ReceiptAgeingSplit, SummaryRow } from "@/debtors-tracker/types";
import { formatCompactINR, formatINR, isAdvanceReceipt, shortDate } from "@/debtors-tracker/types";
import type { PerformancePeriod } from "@/debtors-tracker/performance-period";
import { AGEING_BUCKETS as BUCKETS } from "@/debtors-tracker/buckets";
import { debtorRegionLabel, matchesDebtorRegion, summarizeDebtorRegions, type DebtorRegionFilter, type DebtorRegionOption } from "@/debtors-tracker/regions";
import ReceiptAgeingMini from "../ReceiptAgeingMini";
import PromiseOverview from "../PromiseOverview";
import { Card, EmptyState, MiniStat } from "../ui";
import { dayOffset, mondayOf, sumAmounts, dayLabel } from "./summary-tab/helpers";
import { SectionHeading } from "./summary-tab/SectionHeading";
import { RegionStrip } from "./summary-tab/RegionStrip";
import { MetricCard } from "./summary-tab/MetricCard";
import { AdvanceQuadrant } from "./summary-tab/AdvanceQuadrant";
import ComparisonSection from "./summary-tab/ComparisonSection";
import CollectionPerformance from "./summary-tab/CollectionPerformance";

export default function SummaryTab({
  summary, collections, customers, asOfIST, receiptAgeing, compare, regions,
  performance, performanceLockedToRange, onPerformancePeriodChange,
}: {
  summary: SummaryRow;
  collections: LiveCollection[];
  customers: CustomerAgeingRow[];
  asOfIST: string;
  receiptAgeing?: ReceiptAgeingSplit | null;
  /** Present only when the range picker has a comparison date. */
  compare?: DebtorsAsOfCompare | null;
  /** Live Sales region catalog names for labels. */
  regions?: DebtorRegionOption[];
  /** Region-wise collection performance for the selected period. */
  performance?: DebtorsPerformance | null;
  /** Historical as-of range drives the performance period (selector locked). */
  performanceLockedToRange?: boolean;
  onPerformancePeriodChange: (next: PerformancePeriod) => void;
}) {
  // Region scoping is client-side over the customer rows (they carry region);
  // receipts carry no region, so the Collections section below stays global.
  const [regionFilter, setRegionFilter] = useState<DebtorRegionFilter>("ALL");
  const regionRows = useMemo(() => summarizeDebtorRegions(customers, regions), [customers, regions]);
  const regionCustomers = useMemo(
    () => customers.filter((r) => matchesDebtorRegion(r, regionFilter)),
    [customers, regionFilter],
  );
  const rs = useMemo(() => {
    const acc = {
      totalReceivable: 0,
      bucket0to30: 0, bucket31to60: 0, bucket61to90: 0, bucket91to180: 0, bucketAbove180: 0,
      invoiceCount: 0, customerCount: regionCustomers.length,
    };
    for (const r of regionCustomers) {
      acc.totalReceivable += r.totalReceivable || 0;
      acc.bucket0to30 += r.bucket0to30 || 0;
      acc.bucket31to60 += r.bucket31to60 || 0;
      acc.bucket61to90 += r.bucket61to90 || 0;
      acc.bucket91to180 += r.bucket91to180 || 0;
      acc.bucketAbove180 += r.bucketAbove180 || 0;
      acc.invoiceCount += r.invoiceCount || 0;
    }
    return { ...acc, above90Total: acc.bucket91to180 + acc.bucketAbove180 };
  }, [regionCustomers]);
  // Distribution percentages/donut use total debtors receivable as the whole.
  const bucketTotal = Math.max(0, rs.totalReceivable);
  const avgReceivable = rs.customerCount > 0 ? rs.totalReceivable / rs.customerCount : 0;

  const monthPrefix = asOfIST.slice(0, 7);
  const sevenDayStart = dayOffset(asOfIST, 6);
  const weekStart = mondayOf(asOfIST);
  const thisMonth = sumAmounts(collections.filter((c) => (c.collectionDate || "").startsWith(monthPrefix)));
  const last7 = sumAmounts(collections.filter((c) => {
    const d = c.collectionDate || "";
    return d >= sevenDayStart && d <= asOfIST;
  }));
  const advanceSplit = {
    previousWeek: { amount: 0, count: 0 },
    previousMonth: { amount: 0, count: 0 },
    advanceWeek: { amount: 0, count: 0 },
    advanceMonth: { amount: 0, count: 0 },
  };
  for (const c of collections) {
    const day = c.collectionDate || "";
    const amount = Number(c.amount) || 0;
    const inWeek = day >= weekStart && day <= asOfIST;
    const inMonth = day.startsWith(monthPrefix);
    if (isAdvanceReceipt(c)) {
      if (inWeek) { advanceSplit.advanceWeek.amount += amount; advanceSplit.advanceWeek.count++; }
      if (inMonth) { advanceSplit.advanceMonth.amount += amount; advanceSplit.advanceMonth.count++; }
    } else {
      if (inWeek) { advanceSplit.previousWeek.amount += amount; advanceSplit.previousWeek.count++; }
      if (inMonth) { advanceSplit.previousMonth.amount += amount; advanceSplit.previousMonth.count++; }
    }
  }
  const today = sumAmounts(collections.filter((c) => c.collectionDate === asOfIST));
  const unmatched = collections.filter((c) => c.matchStatus === "none").length;
  const advanceCount = collections.filter(isAdvanceReceipt).length;
  const previousCount = collections.length - advanceCount;
  const latestCollectionDate = collections.reduce((latest, c) => {
    const d = c.collectionDate || "";
    return d > latest ? d : latest;
  }, "");

  const days = Array.from({ length: 14 }, (_, i) => dayOffset(asOfIST, 13 - i));
  const daily = new Map<string, { regular: number; advance: number; total: number; count: number }>();
  for (const c of collections) {
    const day = c.collectionDate || "";
    if (!daily.has(day)) daily.set(day, { regular: 0, advance: 0, total: 0, count: 0 });
    const cur = daily.get(day)!;
    const amount = Number(c.amount) || 0;
    cur.total += amount;
    cur.count += 1;
    if (isAdvanceReceipt(c)) {
      cur.advance += amount;
    } else {
      cur.regular += amount;
    }
  }
  const maxDaily = Math.max(1, ...days.map((d) => daily.get(d)?.total || 0));
  const lastActivityDate = useMemo(() => {
    let latest = "";
    for (const c of collections) if (c.collectionDate && c.collectionDate > latest) latest = c.collectionDate;
    for (const r of customers) if (r.lastInvoiceDate && r.lastInvoiceDate > latest) latest = r.lastInvoiceDate;
    return latest || null;
  }, [collections, customers]);

  return (
    <div className="space-y-10">
      {compare && <ComparisonSection compare={compare} />}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Receivables"
          title="Outstanding & ageing"
          description="Customer balances, overdue exposure and ageing buckets derived from the imported debtor ledger."
          accent="zinc"
          icon="receivables"
          right={
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                Region
                <select
                  value={regionFilter}
                  onChange={(e) => setRegionFilter(e.target.value as DebtorRegionFilter)}
                  className="bg-transparent font-medium text-zinc-800 outline-none dark:text-zinc-200"
                >
                  {(["ALL", "R1", "R2", "R3", "R4", "UNMAPPED"] as const).map((f) => (
                    <option key={f} value={f}>{debtorRegionLabel(f, regions)}</option>
                  ))}
                </select>
              </label>
              <span className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                {rs.customerCount} customers{regionFilter !== "ALL" ? ` · ${debtorRegionLabel(regionFilter, regions)}` : ""}
              </span>
              <span className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                {rs.invoiceCount} invoices
              </span>
            </div>
          }
        />

        <RegionStrip rows={regionRows} active={regionFilter} onPick={setRegionFilter} />

        <div className="grid grid-cols-1 gap-3">
          <MetricCard label="Total debtors receivable" value={formatINR(rs.totalReceivable, false)} hint={`Open invoice value${regionFilter !== "ALL" ? ` · ${debtorRegionLabel(regionFilter, regions)}` : " across all customers"}`} accent="rose" emphasis />
        </div>

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-100 px-5 py-4 dark:border-zinc-800/70">
            <div>
              <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Ageing distribution</h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">Total receivable across {rs.customerCount} customer{rs.customerCount === 1 ? "" : "s"}{regionFilter !== "ALL" ? ` · ${debtorRegionLabel(regionFilter, regions)}` : ""}</p>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 dark:text-zinc-500">Total debtors receivable</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{formatINR(bucketTotal, false)}</div>
            </div>
          </div>

          <div className="space-y-5 p-5">
            <div className="flex h-4 w-full overflow-hidden rounded-full bg-zinc-100 ring-1 ring-inset ring-zinc-200/60 dark:bg-zinc-800 dark:ring-zinc-700/40">
              {bucketTotal > 0
                ? BUCKETS.map((b) => {
                    const value = Math.max(0, rs[b.key]);
                    if (value <= 0) return null;
                    return (
                      <div
                        key={b.key}
                        className={`${b.bar} h-full first:rounded-l-full last:rounded-r-full`}
                        style={{ width: `${(value / bucketTotal) * 100}%` }}
                        title={`${b.label}: ${formatINR(value, false)}`}
                      />
                    );
                  })
                : <div className="h-full w-full bg-zinc-200/60 dark:bg-zinc-700/40" />}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
              {BUCKETS.map((b) => {
                const value = Math.max(0, rs[b.key]);
                const pct = bucketTotal > 0 ? (value / bucketTotal) * 100 : 0;
                return (
                  <div key={b.key} className={`rounded-xl border p-3 ${b.tile}`}>
                    <div className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                      <span className={`h-1.5 w-1.5 rounded-full ${b.dot}`} />
                      {b.label}
                    </div>
                    <div className={`mt-1.5 text-sm font-semibold tabular-nums ${b.text}`}>{formatINR(value)}</div>
                    <div className="mt-0.5 text-[10px] tabular-nums text-zinc-400 dark:text-zinc-500">{pct.toFixed(1)}% of total receivable</div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-4 border-t border-zinc-100 pt-4 sm:grid-cols-4 dark:border-zinc-800/60">
              <MiniStat label="Above 90 days" value={formatINR(rs.above90Total, false)} />
              <MiniStat label="Avg receivable / customer" value={formatINR(avgReceivable, false)} />
              <MiniStat label="Invoices" value={String(rs.invoiceCount)} />
              <MiniStat label="Customers" value={String(rs.customerCount)} />
            </div>
          </div>
        </Card>

        <PromiseOverview customers={regionCustomers} asOfIST={asOfIST} />
      </section>

      <section className="relative space-y-4 border-t border-zinc-200/80 pt-8 dark:border-zinc-800/80">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-zinc-300/70 to-transparent dark:via-zinc-700/70" />
        <SectionHeading
          eyebrow="Collections"
          title="Receipts & daily pace"
          description="Money received against invoices — region-wise collection performance, totals, latest activity and the daily collection rhythm."
          accent="emerald"
          icon="collections"
          right={
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                {collections.length} receipt{collections.length === 1 ? "" : "s"}
              </span>
              {latestCollectionDate && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-medium text-emerald-700 shadow-sm dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                  Latest {shortDate(latestCollectionDate)}
                </span>
              )}
            </div>
          }
        />

        <CollectionPerformance
          performance={performance}
          lockedToRange={!!performanceLockedToRange}
          onPeriodChange={onPerformancePeriodChange}
          regions={regions}
          activeRegion={regionFilter}
          onPickRegion={setRegionFilter}
          lastActivityDate={lastActivityDate}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Collected this month" value={formatINR(thisMonth)} hint={new Date(`${asOfIST}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })} emphasis />
          <MetricCard label="Last 7 days" value={formatINR(last7)} hint={last7 === 0 ? "No receipts in this window" : "By collection date"} />
          <MetricCard label="Collected today" value={formatINR(today)} hint={shortDate(asOfIST)} />
          <MetricCard label="Unmatched / advances" value={`${unmatched} / ${advanceCount}`} hint="Unmatched receipts / advance receipts" accent={unmatched > 0 ? "amber" : "zinc"} />
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Card className="flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-100 px-5 py-4 dark:border-zinc-800/70">
              <div>
                <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Daily collections</h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Last 14 days by collection date · against previous bill vs advances
                  {latestCollectionDate ? ` · latest receipt ${shortDate(latestCollectionDate)}` : ""}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-sm bg-emerald-500" />
                    Against previous bill
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-sm bg-violet-500" />
                    Advances
                  </span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 dark:text-zinc-500">Last 7 days</div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatINR(last7, false)}</div>
              </div>
            </div>

            <div className="p-5">
              {collections.length === 0 ? (
                <EmptyState title="No collections recorded yet" hint="Paste the receipts sheet from the Accounts tab to see the daily collection trend here." />
              ) : (
                <div className="flex h-48 items-end gap-1.5 overflow-x-auto pb-1">
                  {days.map((day) => {
                    const v = daily.get(day);
                    const total = v?.total || 0;
                    const regular = v?.regular || 0;
                    const advance = v?.advance || 0;
                    const height = total > 0 ? Math.max(6, (total / maxDaily) * 100) : 1.5;
                    const advanceShare = total > 0 ? (advance / total) * 100 : 0;
                    const regularShare = Math.max(0, 100 - advanceShare);
                    const active = day === asOfIST;
                    return (
                      <div
                        key={day}
                        className="flex min-w-[38px] flex-1 flex-col items-center justify-end gap-1.5 self-stretch"
                        title={`${shortDate(day)}: ${formatINR(total, false)} total · ${formatINR(regular, false)} previous bill · ${formatINR(advance, false)} advances · ${v?.count || 0} receipt${(v?.count || 0) === 1 ? "" : "s"}`}
                      >
                        <span className={`text-[9px] tabular-nums ${total > 0 ? "font-medium text-zinc-500 dark:text-zinc-400" : "text-transparent"}`}>
                          {formatCompactINR(total) || "0"}
                        </span>
                        <div className={`flex w-full flex-1 items-end rounded-lg px-1 ${active ? "bg-emerald-50/80 ring-1 ring-inset ring-emerald-200/70 dark:bg-emerald-950/20 dark:ring-emerald-900/50" : "bg-zinc-50/80 dark:bg-zinc-950/30"}`}>
                          <div className="w-full overflow-hidden rounded-t-md" style={{ height: `${height}%` }}>
                            {total > 0 ? (
                              <div className="flex h-full w-full flex-col-reverse">
                                <div
                                  className={`${active ? "bg-gradient-to-t from-emerald-600 to-emerald-400" : "bg-gradient-to-t from-emerald-600/80 to-emerald-400/80 hover:from-emerald-600 hover:to-emerald-400"} transition-colors`}
                                  style={{ height: `${regularShare}%` }}
                                />
                                {advance > 0 && (
                                  <div
                                    className={`${active ? "bg-gradient-to-t from-violet-600 to-violet-400" : "bg-gradient-to-t from-violet-600/85 to-violet-400/85 hover:from-violet-600 hover:to-violet-400"} transition-colors`}
                                    style={{ height: `${advanceShare}%` }}
                                  />
                                )}
                              </div>
                            ) : (
                              <div className="h-full w-full bg-zinc-200 dark:bg-zinc-800" />
                            )}
                          </div>
                        </div>
                        <span className={`text-[9px] tabular-nums ${active ? "font-semibold text-emerald-600 dark:text-emerald-400" : "text-zinc-400 dark:text-zinc-500"}`}>
                          {dayLabel(day)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <ReceiptAgeingMini split={receiptAgeing} collections={collections} />
          </Card>

          <Card className="flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4 dark:border-zinc-800/70">
              <div>
                <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Advance vs previous bill</h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Receipts with “advance” in the remarks vs collections against previous bills, this week and this month
                </p>
              </div>
              <span className="whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-medium text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300">
                {previousCount} previous bill · {advanceCount} advance{advanceCount === 1 ? "" : "s"}
              </span>
            </div>

            <div className="grid flex-1 grid-cols-2 border-t border-zinc-200/80 dark:border-zinc-800">
              <AdvanceQuadrant
                bucket="previousWeek"
                category="Against Previous Bill"
                period="This week"
                value={advanceSplit.previousWeek.amount}
                count={advanceSplit.previousWeek.count}
                className="border-b border-r border-zinc-200/80 dark:border-zinc-800"
              />
              <AdvanceQuadrant
                bucket="previousMonth"
                category="Against Previous Bill"
                period="This month"
                value={advanceSplit.previousMonth.amount}
                count={advanceSplit.previousMonth.count}
                className="border-b border-zinc-200/80 dark:border-zinc-800"
              />
              <AdvanceQuadrant
                bucket="advanceWeek"
                category="Advance"
                period="This week"
                value={advanceSplit.advanceWeek.amount}
                count={advanceSplit.advanceWeek.count}
                className="border-r border-zinc-200/80 dark:border-zinc-800"
              />
              <AdvanceQuadrant
                bucket="advanceMonth"
                category="Advance"
                period="This month"
                value={advanceSplit.advanceMonth.amount}
                count={advanceSplit.advanceMonth.count}
              />
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
}
