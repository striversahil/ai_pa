// Extraction (2026-12-01): TelecallingDashboard.tsx was 812 lines. The two
// region-pipeline panels that used to sit behind the Lead Conversion tab moved
// here verbatim; they now render INSIDE the board (see TelecallingDashboard).
"use client";

import { useMemo } from "react";
import type { CallTagValue, AgentViewData } from "./types";
import { CALL_TAG_META } from "./helpers";
import { QueryErrorBanner } from "./QueryErrorBanner";
import { SatChip } from "./SatChip";
import { StaleChip } from "./StaleChip";
import { SnatchChip } from "./SnatchChip";
import { OrgBadge } from "./OrgBadge";
import { LeadChips } from "./LeadChips";
import { CallTagControl } from "./CallTagControl";
import { NextStepControl } from "./NextStepControl";
import { fmtNum } from "./helpers";

const PILL = "shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors";
const PILL_ON = "bg-indigo-600 text-white border-indigo-600 shadow-sm";
const PILL_OFF = "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700 hover:border-indigo-400 dark:hover:border-indigo-500";

export interface RegionPipelinesProps {
  /** Non-null for a scoped sales agent: locked to their own region, no picker. */
  selfAgentId: string | null;
  regions: Array<{ id: string; name: string; tl: string; states: string[]; open: { count: number }; won: { count: number }; points: number }>;
  unmapped: { count: number; value: number } | null;
  regionFilter: string | null;
  onPick: (key: string | null) => void;
  /** The board payload (loading/error) — it carries every region's pipeline. */
  dash: { loading: boolean; error: unknown; refresh: () => void };
  selected: AgentViewData | null;
  visibleFollowUps: AgentViewData["followUps"];
  filtersActive: boolean;
  tagCounts: Record<CallTagValue, number>;
  tagFilter: "ALL" | CallTagValue;
  onTagFilter: (t: "ALL" | CallTagValue) => void;
  callbackDueBy: string;
  onCallbackDueBy: (d: string) => void;
  orgs: string[];
  showRisk: boolean;
  onSaved: () => void;
  onTag: Parameters<typeof CallTagControl>[0]["onTag"];
}

/** Region picker + one region's open pipeline (follow-up cards with the
 *  Sheets-style call-tag filters). Formerly the whole Lead Conversion tab. */
export function RegionPipelines({
  selfAgentId, regions, unmapped, regionFilter, onPick, dash, selected,
  visibleFollowUps, filtersActive, tagCounts, tagFilter, onTagFilter,
  callbackDueBy, onCallbackDueBy, orgs, showRisk, onSaved, onTag,
}: RegionPipelinesProps) {
  const unmappedCount = unmapped?.count ?? 0;
  return (
    <section className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
      <div className="mb-3">
        <h3 className="text-lg font-bold mb-1">📨 Region pipeline</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {selfAgentId
            ? "Your region's open estimates — call them and log a meaningful update."
            : "Every region's open estimates. Pick a region to work its pipeline — call them and log a meaningful update."}
        </p>
      </div>

      {/* Horizontal region tabs — hidden for scoped (self-region) staff */}
      {!selfAgentId && (
        <div className="flex gap-2 overflow-x-auto pb-2 mb-4 -mx-1 px-1">
          <button onClick={() => onPick(null)} className={`${PILL} ${!regionFilter ? PILL_ON : PILL_OFF}`}>
            All regions
          </button>
          {regions.map((r) => {
            const active = regionFilter === r.id;
            return (
              <button
                key={r.id}
                onClick={() => onPick(active ? null : r.id)}
                title={`${r.name} · ${r.tl} · ${r.states.join(", ")}`}
                className={`${PILL} ${active ? PILL_ON : PILL_OFF}`}
              >
                {r.id} · {r.name}
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${active ? "bg-white/20" : "bg-zinc-100 dark:bg-zinc-700/60 text-zinc-500 dark:text-zinc-400"}`}>
                  {r.open.count}
                </span>
              </button>
            );
          })}
          {unmappedCount > 0 && (
            <button
              onClick={() => onPick(regionFilter === "UNMAPPED" ? null : "UNMAPPED")}
              title="Open estimates with no region — root should link them"
              className={`${PILL} ${regionFilter === "UNMAPPED" ? "bg-amber-600 text-white border-amber-600 shadow-sm" : "bg-white dark:bg-zinc-800 text-amber-600 dark:text-amber-400 border-amber-500/40 hover:border-amber-400"}`}
            >
              Unmapped
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-amber-500/15">{unmappedCount}</span>
            </button>
          )}
        </div>
      )}

      {!selfAgentId && !regionFilter && (
        <div className="space-y-2 relative">
          {dash.loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-white/40 dark:bg-zinc-950/40 backdrop-blur-[1px]" aria-hidden="true">
              <svg className="animate-spin w-6 h-6 text-indigo-500" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z" />
              </svg>
            </div>
          )}
          {Boolean(dash.error) && !dash.loading && (
            <QueryErrorBanner message={String((dash.error as any)?.message ?? dash.error)} onRetry={dash.refresh} />
          )}
          {regions.length === 0 && <p className="text-sm text-zinc-500">No regions loaded.</p>}
          {regions.map((r) => (
            <button
              key={r.id}
              onClick={() => onPick(r.id)}
              className="w-full flex items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors cursor-pointer group text-left"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-zinc-900 dark:text-white group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition-colors">
                  {r.id} · {r.name}
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {r.tl} · {r.states.join(", ")}
                </span>
              </span>
              <span className="text-xs text-zinc-600 dark:text-zinc-400 font-mono shrink-0 text-right">
                {r.open.count} open · {r.won.count} won · {r.points} pts
              </span>
            </button>
          ))}
          {unmappedCount > 0 && (
            <button
              onClick={() => onPick("UNMAPPED")}
              className="w-full flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 hover:border-amber-400 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-amber-600 dark:text-amber-400">Unmapped estimates</span>
              <span className="text-xs text-amber-700/80 dark:text-amber-400/80 font-mono shrink-0">
                {unmappedCount} open · ₹{fmtNum(unmapped?.value ?? 0)} — fix their district in Customer Master
              </span>
            </button>
          )}
        </div>
      )}

      {regionFilter && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-zinc-900 dark:text-white">
              {selected?.meta?.regionName ?? selected?.agent?.name ?? (regionFilter === "UNMAPPED" ? "Unmapped" : regionFilter)} — follow-ups ({selected?.agent?.followUpCount ?? 0})
            </h4>
            {!selfAgentId && (
              <button onClick={() => onPick(null)} className="text-xs text-indigo-400 hover:underline">Back to all</button>
            )}
          </div>
          {/* Call-tag filters (Sheets-style): Not answering / Busy /
              Callback (+ due-by date). Pure client-side over the
              loaded follow-ups — instant, no refetch. */}
          {(tagCounts.NO_ANSWER + tagCounts.BUSY + tagCounts.CALLBACK > 0 || tagFilter !== "ALL") && (
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(CALL_TAG_META) as CallTagValue[]).map((t) => {
                const active = tagFilter === t;
                return (
                  <button
                    key={t}
                    onClick={() => { onTagFilter(active ? "ALL" : t); if (t !== "CALLBACK") onCallbackDueBy(""); }}
                    title={t === "CALLBACK" ? "Show only follow-ups marked for callback" : CALL_TAG_META[t].title}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                      active
                        ? "bg-sky-600 text-white border-sky-600 shadow-sm"
                        : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700 hover:border-sky-400 dark:hover:border-sky-500"
                    }`}
                  >
                    <span>{CALL_TAG_META[t].icon}</span> {CALL_TAG_META[t].label} ({tagCounts[t]})
                  </button>
                );
              })}
              {tagFilter === "CALLBACK" && (
                <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  due by
                  <input
                    type="date"
                    value={callbackDueBy}
                    onChange={(e) => onCallbackDueBy(e.target.value)}
                    title="Show callbacks due on or before this date"
                    className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                  {callbackDueBy && (
                    <button onClick={() => onCallbackDueBy("")} className="text-indigo-400 hover:underline">clear</button>
                  )}
                </span>
              )}
              {tagFilter !== "ALL" && (
                <button onClick={() => { onTagFilter("ALL"); onCallbackDueBy(""); }} className="text-xs text-indigo-400 hover:underline">Show all</button>
              )}
            </div>
          )}
          {dash.loading && !selected && <p className="text-sm text-zinc-500">Loading…</p>}
          {!dash.loading && !selected && Boolean(dash.error) && (
            <p className="text-sm text-rose-500">Couldn't load follow-ups — <button className="underline font-semibold" onClick={dash.refresh}>retry</button>.</p>
          )}
          {!dash.loading && selected && (selected?.followUps?.length ?? 0) === 0 && (
            <p className="text-sm text-zinc-500">No follow-up estimates in this region.</p>
          )}
          {!dash.loading && (selected?.followUps?.length ?? 0) > 0 && visibleFollowUps.length === 0 && (
            <p className="text-sm text-zinc-500">{filtersActive ? "No follow-ups match the active filters." : "No follow-ups in this region."}</p>
          )}
          <div className="space-y-2">
            {visibleFollowUps.map((f) => (
              <div key={f.estimateId} className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="font-semibold text-sm text-zinc-900 dark:text-white truncate min-w-0">{f.customerName ?? "—"}</div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <SatChip value={f.satisfactory} />
                    <StaleChip staleHours={f.staleHours} />
                    {showRisk && <SnatchChip risk={f.risk} snatchInHours={f.snatchInHours} />}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">{f.estimateNumber ?? f.estimateId} <OrgBadge orgId={f.organizationId} orgs={orgs} /></div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-zinc-700 dark:text-zinc-300">{f.status ?? "—"}</span>
                    <span className="text-xs font-mono text-emerald-400">₹{fmtNum(Number(f.total ?? 0))}</span>
                  </div>
                </div>
                <LeadChips f={f} />
                <CallTagControl f={f} onSaved={onSaved} onTag={onTag} />
                <NextStepControl f={f} onSaved={onSaved} />
                {f.latestComment ? (
                  <p
                    className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-snug line-clamp-2"
                    title={`${f.latestComment.commentedBy}${f.latestComment.dateFormatted ? ` · ${f.latestComment.dateFormatted}` : ""}\n${f.latestComment.text}`}
                  >
                    “{f.latestComment.text}”
                    <span className="text-zinc-500 dark:text-zinc-400">
                      {" "}— {f.latestComment.commentedBy}
                      {f.latestComment.dateFormatted ? ` · ${f.latestComment.dateFormatted}` : ""}
                    </span>
                  </p>
                ) : (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">No sales notes yet.</p>
                )}
                {showRisk && (f.risk === "red" || f.risk === "zombie") && (f.staleReason ?? f.snatchReason) && (
                  <p className="text-[11px] text-rose-600/80 dark:text-rose-400/70 leading-snug line-clamp-2" title={(f.staleReason ?? f.snatchReason) ?? undefined}>
                    {f.staleReason ?? f.snatchReason}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unmapped drill: the endpoint returns no region for "unmapped",
          so show the privileged linking queue instead of follow-ups. */}
      {regionFilter === "UNMAPPED" && unmappedCount > 0 && (
        <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          {unmappedCount} unmapped estimates (₹{fmtNum(unmapped?.value ?? 0)}). Fix the linked client district in Customer Master to re-derive its region.
        </div>
      )}
    </section>
  );
}