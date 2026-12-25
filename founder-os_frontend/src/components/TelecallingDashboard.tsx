"use client";

import { useState, useMemo } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
// Sales-leaderboard board pieces (region podium, KPI strip, holding pens).
// Mirror: `src/telecalling/view-types.ts` documents the narrow shapes these
// components render; adapters below feed them from the Worker payload.
import { BoardHeader } from "@/components/telecalling/BoardHeader";
import { MetricStrip } from "@/components/telecalling/MetricStrip";
import { PodiumRow } from "@/components/telecalling/PodiumRow";
import { TlStrip } from "@/components/telecalling/TlStrip";
import { HoldingPens } from "@/components/telecalling/HoldingPens";
import { CARD } from "@/components/telecalling/surface";
import type { BoardRegion, BoardStaff } from "@/telecalling/view-types";
import type { TeamTarget } from "@/telecalling/targets";
import { DAILY_REGION_TARGET } from "@/telecalling/targets";
import { workspaceDataUrl } from "@/workspaces/api";
import type { DashData } from "./telecalling-dashboard/types";
import { adaptDashData, TELECALLING_EVENTS, adaptBoardStaff, fmtNum } from "./telecalling-dashboard/helpers";
import { useSwrRefresh } from "@/hooks/useSwrRefresh";

// Pieces split into ./telecalling-dashboard/ (importable on their own); re-exported for compat.
export type { DashData, DailyRow, RosterRow } from "./telecalling-dashboard/types";
export { adaptDashData, fmtNum } from "./telecalling-dashboard/helpers";

export default function TelecallingDashboard() {
  const [period, setPeriod] = useState<"today" | "week" | "lastweek" | "month" | "lastmonth" | "year" | "lastyear">("week");
  // Custom from -> to window (null = a preset is active). The server validates
  // and clamps it, then echoes the APPLIED window back in meta.periodFrom/To.
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const periodQuery = range ? `from=${range.from}&to=${range.to}` : `period=${period}`;
  const PERIOD_OPTIONS: { key: typeof period; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "week", label: "This Week" },
    { key: "lastweek", label: "Last Week" },
    { key: "month", label: "This Month" },
    { key: "lastmonth", label: "Last Month" },
    { key: "year", label: "This Year" },
    { key: "lastyear", label: "Last Year" },
  ];
  const dash = useLiveQuery<DashData>(
    async () => {
      const res = await fetch(`${workspaceDataUrl("telecalling")}?${periodQuery}`);
      if (!res.ok) throw new Error(`Failed to load leaderboard (HTTP ${res.status})`);
      return adaptDashData(await res.json());
    },
    { events: TELECALLING_EVENTS, deps: [periodQuery], clearOnError: false },
  );

  useSwrRefresh(dash.data?.meta as { swrPending?: boolean } | null | undefined, dash.refresh);

  const kpi = dash.data?.kpi;
  // Region performance — dashboard period, regions own the estimates. Full
  // close credits roll up into the region totals automatically.
  const dashRegions = dash.data?.regions ?? [];

  // ── Sales-leaderboard board state (podium drawers) ─────────────────────
  const [openWeeks, setOpenWeeks] = useState<string | null>(null);
  const [closedOpen, setClosedOpen] = useState<string | null>(null);
  /** Region whose "what did we lose?" list is open (one drawer at a time). */
  const [declinedOpen, setDeclinedOpen] = useState<string | null>(null);
  const teamTarget = (dash.data?.meta?.teamTarget ?? null) as TeamTarget | null;
  const riskByStaff = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of dash.data?.risk?.atRisk ?? []) {
      const id = (r as any).telecallerId ? String((r as any).telecallerId) : "";
      if (id) m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  }, [dash.data?.risk]);
  // Region cards → BoardRegion: the podium renders server numbers verbatim
  // (rank, target ledger, accepted list), sorted by rank.
  const boardRegions: BoardRegion[] = useMemo(
    () => [...dashRegions]
      .sort((a: any, b: any) => Number(a.rank ?? 99) - Number(b.rank ?? 99))
      .map((r: any) => ({
        id: String(r.id),
        name: String(r.name ?? r.id),
        tl: String(r.tl ?? ""),
        states: r.states ?? [],
        rank: Number(r.rank ?? 0),
        won: r.won ?? { count: 0, value: 0 },
        accepted: r.accepted,
        acceptedItems: r.acceptedItems ?? [],
        declined: r.declined ?? { count: 0, value: 0 },
        declinedItems: r.declinedItems ?? [],
        target: r.target ?? null,
        // Filter-period consumer target + Won split — without these the row
        // falls back to the since-start headline (2026-11-03 incident: rows
        // read the October ledger while the tiles read the filter).
        periodTarget: r.periodTarget ?? null,
        wonSplit: r.wonSplit,
        open: r.open ?? { count: 0, value: 0 },
        callsConnected: Number(r.callsConnected ?? 0),
        leadsGenerated: Number(r.leadsGenerated ?? 0),
        points: Number(r.points ?? 0),
        kra: r.kra,
        staff: [],
      })),
    [dashRegions],
  );
  const boardStaffByRegion = useMemo(() => {
    const m = new Map<string, BoardStaff[]>();
    for (const r of dashRegions as any[]) {
      m.set(String(r.id), (r.staff ?? []).map((s: any) => adaptBoardStaff(s, r, riskByStaff)));
    }
    return m;
  }, [dashRegions, riskByStaff]);
  /** Region → TL names covering it (two-region model: one region can have two TLs). */
  const tlByRegion = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of ((dash.data as any)?.tlTargets ?? []) as Array<{ name?: string; regions?: string[] }>) {
      for (const r of t?.regions ?? []) {
        const key = String(r);
        const list = m.get(key) ?? [];
        if (t?.name) list.push(String(t.name));
        m.set(key, list);
      }
    }
    return m;
  }, [(dash.data as any)?.tlTargets]);
  return (
    <div className="space-y-6">
      <BoardHeader
        meta={{
          day: dash.data?.meta?.day,
          periodLabel: dash.data?.meta?.periodLabel,
          periodFrom: dash.data?.meta?.periodFrom,
          periodTo: dash.data?.meta?.periodTo,
          workingDays: dash.data?.meta?.workingDays,
          activeCount: dash.data?.meta?.activeCount,
          telecallerCount: dash.data?.meta?.telecallerCount,
          unattributedLeads: Number((dash.data?.meta as any)?.unattributedLeads ?? 0),
        }}
        period={period}
        periods={PERIOD_OPTIONS}
        onPeriod={(k) => { setRange(null); setPeriod(k as typeof period); }}
        custom={range}
        customClamped={!!dash.data?.meta?.periodClamped}
        onCustom={(from, to) => setRange({ from, to })}
        onClearCustom={() => setRange(null)}
        loading={dash.loading}
        showControls
      />
      {/* ONE board: the Lead Conversion / Lead Generation tabs are gone
          (2026-12-01). The leaderboard IS the dashboard. */}
      <div className="fos-board space-y-4">
              {Boolean(dash.error) && !dash.loading && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300"
                >
                  <span>Leaderboard failed to load — {String((dash.error as any)?.message ?? dash.error)}</span>
                  <button type="button" onClick={() => dash.refresh()} className="underline">retry</button>
                </div>
              )}

              <MetricStrip kpi={kpi} teamTarget={teamTarget} loading={dash.loading} />

              {/* ONE leaderboard: regions ranked by attainment, telecallers as
                  their always-open children. Money lives on the region line —
                  per-agent ₹ would double-count the same accepted estimate. */}
              <section className={`${CARD} p-0`}>
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-card)] px-4 py-3 md:px-5">
                  <div className="min-w-0">
                    <h2 className="font-heading text-sm font-bold tracking-tight text-[var(--text-primary)]">
                      Region race · {dash.data?.meta?.periodLabel ?? "today"}
                    </h2>
                    <p className="mt-0.5 max-w-3xl text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                      Every region team owes{" "}
                      <span className="font-bold text-[var(--text-secondary)]">₹{fmtNum(DAILY_REGION_TARGET)}</span> of accepted
                      estimate value per working day (Mon–Sat) from <span className="font-bold text-[var(--text-secondary)]">end consumers</span> —
                      reseller and unclassified ₹ never count. Ranks read this filter&apos;s consumer attainment; a week&apos;s
                      shortfall still carries forward on the ledger below each bar.
                    </p>
                  </div>
                  <span className="rounded-full border border-[var(--border-card)] bg-[var(--surface-sunken)] px-2 py-1 text-[10px] font-bold text-[var(--text-tertiary)]">
                    wins &amp; ₹ follow the selected period
                  </span>
                </div>

                <div className="space-y-3 p-3 md:p-4">
                  {boardRegions.map((r, i) => (
                    <PodiumRow
                      key={r.id}
                      region={r}
                      index={i}
                      staff={boardStaffByRegion.get(r.id) ?? []}
                      tlName={(tlByRegion.get(r.id) ?? []).join(" · ") || undefined}
                      weeksOpen={openWeeks === r.id}
                      onToggleWeeks={() => setOpenWeeks((cur) => (cur === r.id ? null : r.id))}
                      closedOpen={closedOpen === r.id}
                      onToggleClosed={() => {
                        setClosedOpen((cur) => (cur === r.id ? null : r.id));
                        setDeclinedOpen(null);
                      }}
                      declinedOpen={declinedOpen === r.id}
                      onToggleDeclined={() => {
                        setDeclinedOpen((cur) => (cur === r.id ? null : r.id));
                        setClosedOpen(null);
                      }}
                      targetStart={teamTarget?.targetStart}
                      workingDays={dash.data?.meta?.workingDays}
                    />
                  ))}
                  {boardRegions.length === 0 && (
                    <p className="py-10 text-center text-sm text-[var(--text-tertiary)]">No regions loaded.</p>
                  )}
                </div>
              </section>

              {/* Accepted value no region can claim — real revenue that must
                  reconcile, parked below the race on purpose. */}
              <TlStrip items={(dash.data as any)?.tlTargets ?? []} periodLabel={dash.data?.meta?.periodLabel} />
              <HoldingPens
                direct={dash.data?.direct ?? null}
                unlinked={dash.data?.unlinked ?? null}
              />
      </div>
    </div>
  );
}
