"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import { useLiveQuery, useLiveEvent } from "@/hooks/useLiveData";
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
import type { DashData, CallTagValue, AgentViewData, CallTagDelta } from "./telecalling-dashboard/types";
import { adaptDashData, TELECALLING_EVENTS, regionKey, regionQuery, adaptAgentView, adaptBoardStaff, fmtNum } from "./telecalling-dashboard/helpers";
import { RegionPipelines } from "./telecalling-dashboard/RegionPipelines";

// Pieces split into ./telecalling-dashboard/ (importable on their own); re-exported for compat.
export type { DashData, DailyRow, CallTagDelta, RosterRow } from "./telecalling-dashboard/types";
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
      // `follow_ups=1` brings every region's open pipeline back WITH the board:
      // the region tabs used to fan out one `?region=` request each (5 requests,
      // each running a full leaderboard aggregation server-side) on every load
      // and every live event. Region switching is now a local read.
      const res = await fetch(`${workspaceDataUrl("telecalling")}?${periodQuery}&follow_ups=1`);
      if (!res.ok) throw new Error(`Failed to load leaderboard (HTTP ${res.status})`);
      return adaptDashData(await res.json());
    },
    { events: TELECALLING_EVENTS, deps: [periodQuery], clearOnError: false },
  );

  // The board carries every region open pipeline too (regionFollowUps): the
  // pipelines run on the SAME one request. 2026-12-01: the Lead Conversion /
  // Lead Generation tabs are gone, one leaderboard dashboard remains.

  const [regionFilter, setRegionFilter] = useState<string | null>(null);
  // Call-tag filters (Sheets-style): Not answering / Busy / Callback (+ due-by
  // date for callbacks). Pure client-side over the loaded follow-ups.
  const [tagFilter, setTagFilter] = useState<"ALL" | CallTagValue>("ALL");
  const [callbackDueBy, setCallbackDueBy] = useState<string>("");

  // A scoped (non-manager) sales agent is locked to their OWN region: their
  // pipeline opens on it and they cannot switch regions.
  const selfAgentId = dash.data?.meta?.selfAgentId ?? null;
  const selfRegion = dash.data?.meta?.viewer?.region ?? "";
  useEffect(() => {
    if (selfAgentId) setRegionFilter(regionKey(selfRegion));
  }, [selfAgentId, selfRegion]);

  // `dash.data.regionFollowUps` holds EVERY region's open estimates (server-built
  // from one query). No per-region prefetch hook: switching a region tab used to
  // fire a request whose server side ran the whole leaderboard aggregation.
  const drillMap = useMemo(() => {
    const src = ((dash.data as any)?.regionFollowUps ?? {}) as Record<string, any>;
    const out: Record<string, AgentViewData | null> = {};
    for (const [key, view] of Object.entries(src)) out[key] = adaptAgentView(view);
    return out;
  }, [dash.data]);
  // ── Sheets-style instant tags ──────────────────────────────────────────
  // The backend pushes the changed row INSIDE the telecalling live event
  // (delta, not a full refetch — same idea as Sheets cell ops over one
  // socket), and a tag tap applies locally on click (optimistic echo). This
  // override map is the local model patch: event deltas + own taps land here
  // in milliseconds. The debounced refetch (whose rows carry server-overlaid
  // fresh tags) reconciles and clears it — a failed save reverts + shows the
  // error instead of lying.
  const [tagOverrides, setTagOverrides] = useState<Record<string, CallTagDelta>>({});
  // NOTE: overrides are deliberately NEVER bulk-cleared on refetch. Clearing
  // them on every agentViews.data change caused the production bug where rapid
  // taps appeared to shift/vanish: overlapping single-agent refreshes resolve
  // out of order, and a stale (older-read) response arriving last overwrote
  // newer taps after the wipe removed their protection. An override can only
  // ever equal confirmed server state, because: (a) a tap writes the override
  // and the PUT commits before any refresh reads; a failed PUT removes its
  // override in save()'s catch; (b) any other tab/user's change arrives as a
  // live tag delta that overwrites the override; (c) tags are sticky
  // server-side (engines never clear them), so a persisted override cannot
  // shadow a newer server state. A stale refresh is therefore always
  // corrected by the override, never the other way round.
  useLiveEvent((e) => {
    // Tag deltas arrive as their own "telecalling-tag" type precisely so they
    // do NOT match TELECALLING_EVENTS (no ~20-request refetch storm — the
    // delta patch below is the whole update). The legacy "telecalling" match
    // covers the brief window where the backend ships ahead of this bundle.
    if (e.type !== "telecalling-tag" && e.type !== "telecalling") return;
    const d = (e as unknown as { callTag?: { estimateId?: unknown } }).callTag;
    if (d && typeof d.estimateId === "string") {
      const dd = d as unknown as CallTagDelta & { estimateId: string };
      setTagOverrides((prev) => ({
        ...prev,
        [String(dd.estimateId)]: {
          callTag: dd.callTag ?? null,
          callbackDate: dd.callbackDate ?? null,
          callTagBy: dd.callTagBy ?? null,
          callTagByName: dd.callTagByName ?? null,
          callTagAt: dd.callTagAt ?? null,
        },
      }));
    }
  });
  const applyTagOverride = useCallback((estimateId: string, delta: CallTagDelta | null) => {
    setTagOverrides((prev) => {
      if (!delta) {
        const { [estimateId]: _omit, ...rest } = prev;
        return rest;
      }
      return { ...prev, [estimateId]: delta };
    });
  }, []);
  /**
   * Reconcile ONE region's pipeline after a tag/next-step save (1 cheap request
   * — the drill endpoint reads that region's open estimates and nothing else).
   * The optimistic override already painted the tap; this confirms server state.
   */
  const refreshOneAgent = useCallback(async (key: string | null) => {
    if (!key) { dash.refresh(); return; }
    try {
      const res = await fetch(`${workspaceDataUrl("telecalling")}?region=${encodeURIComponent(regionQuery(key))}`);
      if (!res.ok) return;
      const view = await res.json();
      dash.setData((prev) => (prev
        ? { ...prev, regionFollowUps: { ...((prev as any).regionFollowUps ?? {}), [key]: view } }
        : prev));
    } catch { /* override patch already shows the tap; next event refetch reconciles */ }
  }, [dash]);
  const agentViewsMap = useMemo(() => {
    const src = drillMap;
    if (Object.keys(tagOverrides).length === 0) return src;
    const out: Record<string, AgentViewData | null> = {};
    for (const [id, v] of Object.entries(src)) {
      if (!v || !Array.isArray(v.followUps)) { out[id] = v; continue; }
      out[id] = {
        ...v,
        followUps: v.followUps.map((f) => (tagOverrides[f.estimateId] ? { ...f, ...tagOverrides[f.estimateId] } : f)),
      };
    }
    return out;
  }, [drillMap, tagOverrides]);
  const getAgentView = (key: string | null): AgentViewData | null => (key ? agentViewsMap[key] ?? null : null);
  const selectedAgentView = getAgentView(regionFilter);
  // No-pickup subset of the selected agent's follow-ups.
  const convFollowUps = selectedAgentView?.followUps ?? [];
  // Call-tag filter counts ( Sheets-style quick filters over the same rows).
  const tagCounts = useMemo(() => {
    const c: Record<CallTagValue, number> = { NO_ANSWER: 0, BUSY: 0, CALLBACK: 0 };
    for (const f of convFollowUps) {
      const t = (f.callTag ?? null) as CallTagValue | null;
      if (t && c[t] !== undefined) c[t] += 1;
    }
    return c;
  }, [convFollowUps]);
  const filtersActive = tagFilter !== "ALL";
  const visibleFollowUps = convFollowUps.filter((f) => {
    if (tagFilter !== "ALL") {
      if ((f.callTag ?? null) !== tagFilter) return false;
      if (tagFilter === "CALLBACK" && callbackDueBy && (f.callbackDate ?? "") > callbackDueBy) return false;
    }
    return true;
  });
  // Distinct Zoho orgs across the loaded follow-ups + at-risk rows. The org
  // badges render only when 2+ orgs are present (single-org = today's view).
  const teleOrgs = useMemo(() => {
    const set = new Set<string>();
    for (const v of Object.values(drillMap)) {
      for (const f of v?.followUps ?? []) {
        if (f?.organizationId) set.add(String(f.organizationId));
      }
    }
    for (const r of dash.data?.risk?.atRisk ?? []) {
      if ((r as any)?.organizationId) set.add(String((r as any).organizationId));
    }
    return [...set].sort();
  }, [drillMap, dash.data]);

  // Risk is informational in the region model (red/zombie + stale next step
  // surface as attention flags; nothing is re-poached at EOD anymore).
  const showRisk = true;

  const kpi = dash.data?.kpi;
  // Region cards drive the pipeline picker (R1-R4 + Unmapped for managers).
  const regionBoard = dash.data?.regions ?? [];
  const unmappedBlock = dash.data?.unmapped ?? null;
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
                      onOpenRegion={() => setRegionFilter(regionKey(r.id))}
                      targetStart={teamTarget?.targetStart}
                      workingDays={dash.data?.meta?.workingDays}
                    />
                  ))}
                  {boardRegions.length === 0 && (
                    <p className="py-10 text-center text-sm text-[var(--text-tertiary)]">No regions loaded.</p>
                  )}
                </div>
              </section>

              {/* The race and the region pipelines in ONE view: the podium is the
                  ranking, the picker below opens a region open estimates (what the
                  retired Lead Conversion tab used to be). */}
              <RegionPipelines
                selfAgentId={selfAgentId}
                regions={regionBoard}
                unmapped={unmappedBlock}
                regionFilter={regionFilter}
                onPick={setRegionFilter}
                dash={dash}
                selected={selectedAgentView}
                visibleFollowUps={visibleFollowUps}
                filtersActive={filtersActive}
                tagCounts={tagCounts}
                tagFilter={tagFilter}
                onTagFilter={setTagFilter}
                callbackDueBy={callbackDueBy}
                onCallbackDueBy={setCallbackDueBy}
                orgs={teleOrgs}
                showRisk={showRisk}
                onSaved={() => void refreshOneAgent(regionFilter)}
                onTag={applyTagOverride}
              />
              {/* Accepted value no region can claim — real revenue that must
                  reconcile, parked below the race on purpose. */}
              <TlStrip items={(dash.data as any)?.tlTargets ?? []} periodLabel={dash.data?.meta?.periodLabel} />
              <HoldingPens
                direct={dash.data?.direct ?? null}
                unlinked={dash.data?.unlinked ?? null}
                onOpenUnlinked={() => setRegionFilter("UNMAPPED")}
              />
      </div>
    </div>
  );
}
