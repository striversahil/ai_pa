"use client";

// QuoteAnalyzer — Sales → Analyzer, repointed to LOCAL quotes (2026-12-16).
//
// It reads the same `/api/core-quotes` list the Quotes board does, so there is
// no second source and no external sync to wait for. Three sections:
//   · KPI tiles      — live quotes, follow-up due, this month's decisions
//   · movement       — created / accepted / declined inside a chosen range
//   · priority calls — open quotes with the oldest last note, biggest first
// A row opens the same quote drawer the board uses.
import React, { useCallback, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, FileText, IndianRupee, RefreshCw, Search, Send, Target } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { ErrorState, FilterChips } from "@/components/ui";
import { inrShort, inrWhole } from "@/lib/format";
import { fmtDayLong } from "@/lib/calendar";
import { fetchQuotes, QUOTE_EVENTS } from "@/core-quote/api";
import { OPEN_QUOTE_STATUSES, quoteStatusLabel, UNMAPPED, UNMAPPED_ORG } from "@/core-quote/queue";
import {
  movementLabel, PRESETS, presetRange, priorityQuotes, quoteKpis, quoteMovement,
  type MovementKind, type RangePreset,
} from "@/core-quote/analyzer";
import { REGIONS } from "@/telecalling/regions";
import { fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import type { CoreQuote } from "@/core-quote/types";
import QuotationDrawer from "./core-quote/QuotationDrawer";

const REGION_IDS = new Set(REGIONS.map((r) => r.id as string));
const regionOf = (q: CoreQuote) => (REGION_IDS.has(q.region) ? q.region : UNMAPPED);
const regionLabel = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";
/** Business-unit key of a quote ('' → the unmapped bucket). */
const orgOf = (q: CoreQuote) => String(q.org ?? "") || UNMAPPED_ORG;

const MOVEMENT_TONE: Record<MovementKind, string> = {
  created: "text-sky-600 dark:text-sky-400",
  accepted: "text-emerald-600 dark:text-emerald-400",
  declined: "text-rose-600 dark:text-rose-400",
};

export default function QuoteAnalyzer() {
  const [preset, setPreset] = useState<RangePreset>("today");
  const [from, setFrom] = useState(() => presetRange("today", "", "").from);
  const [to, setTo] = useState(() => presetRange("today", "", "").to);
  const [region, setRegion] = useState("");
  const [org, setOrg] = useState("");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const range = useMemo(() => presetRange(preset, from, to), [preset, from, to]);
  // Live quotes drive the KPI tiles + the call list (every open quote, newest
  // first). Closed quotes are asked for INSIDE the chosen window, so a year of
  // backfilled history cannot push this month's decisions out of the page.
  const open = useLiveQuery(useCallback(() => fetchQuotes({ status: [...OPEN_QUOTE_STATUSES], limit: 100 }), []), { events: QUOTE_EVENTS });
  const closed = useLiveQuery(
    useCallback(() => fetchQuotes({ status: ["accepted", "declined"], limit: 100, from: range.from, to: range.to }), [range.from, range.to]),
    { events: QUOTE_EVENTS, deps: [range.from, range.to] },
  );

  const orgs = useSharedLiveQuery("sales:organizations", fetchOrganizations, { events: ORG_EVENTS, pollMs: 120_000, staleMs: 300_000 });
  const organizations = orgs.data?.organizations ?? [];

  const quotes = useMemo(() => {
    const byId = new Map<string, CoreQuote>();
    for (const q of [...(open.data?.rows ?? []), ...(closed.data?.rows ?? [])]) byId.set(q.id, q);
    return [...byId.values()];
  }, [open.data, closed.data]);

  const scoped = useMemo(
    () => quotes.filter((q) => (!region || regionOf(q) === region) && (!org || orgOf(q) === org)),
    [quotes, region, org],
  );
  const kpis = useMemo(() => quoteKpis(scoped), [scoped]);
  const movement = useMemo(() => quoteMovement(scoped, range), [scoped, range]);
  const priority = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const all = priorityQuotes(scoped);
    if (!needle) return all;
    return all.filter((r) => [r.quote.quoteNo, r.quote.clientName, r.quote.contactName, r.quote.createdBy, r.quote.soNumber].join(" ").toLowerCase().includes(needle));
  }, [scoped, query]);

  const loading = open.loading && !open.data;
  if (!loading && open.error && !open.data) return <ErrorState message="Could not load quotes." onRetry={open.refresh} />;

  const pickPreset = (p: Exclude<RangePreset, "custom">) => {
    setPreset(p);
    const r = presetRange(p, from, to);
    setFrom(r.from);
    setTo(r.to);
  };
  const refresh = () => { open.refresh(); closed.refresh(); };
  const copyTsv = () => {
    const head = ["Quote No", "Client", "Prepared by", "Status", "Value", "Created", "Last note", "SO No"];
    const lines = priority.map((r) => [
      r.quote.quoteNo, r.quote.clientName, r.quote.createdBy, quoteStatusLabel(r.quote),
      String(Math.round(r.value)), r.quote.createdAt.slice(0, 10), (r.quote.lastNoteAt ?? "").slice(0, 10), r.quote.soNumber,
    ].map((v) => String(v ?? "").replace(/[\t\n\r]+/g, " ")).join("\t"));
    navigator.clipboard.writeText([head.join("\t"), ...lines].join("\n"))
      .then(() => alert("Quote analysis copied as TSV — paste into Excel or Google Sheets."))
      .catch(() => alert("Could not copy to the clipboard."));
  };

  const chips = [{ key: "", label: "All regions" }, ...REGIONS.map((r) => ({ key: r.id as string, label: r.id as string })), { key: UNMAPPED, label: "Unmapped" }];
  const capped = (open.data?.total ?? 0) > (open.data?.rows.length ?? 0) || (closed.data?.total ?? 0) > (closed.data?.rows.length ?? 0);

  return (
    <div className="space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold tracking-tight">Analyzer</h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Live quotes, this range&apos;s movement and the call list — read straight from the local Quotes board.
            {capped ? " Showing the newest 100 per status group." : ""}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={copyTsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 shadow-sm hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800">
            <FileText className="h-3.5 w-3.5" /> Copy TSV
          </button>
          <button type="button" onClick={refresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 shadow-sm hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800">
            <RefreshCw className={`h-3.5 w-3.5 ${open.refreshing || closed.refreshing ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Live quotes" value={kpis.open} icon={FileText} accent="text-indigo-600 dark:text-indigo-400" />
        <Kpi label="Sent" value={kpis.sent} icon={Send} accent="text-sky-600 dark:text-sky-400" />
        <Kpi label="Follow-up due" value={kpis.followUpDue} hint="no note in 3+ days" icon={Clock} accent="text-amber-600 dark:text-amber-400" />
        <Kpi label="Live value" value={inrShort(kpis.openValue)} icon={IndianRupee} accent="text-zinc-700 dark:text-zinc-200" />
        <Kpi label="Accepted this month" value={kpis.accepted} hint={`${kpis.winRate}% win rate`} icon={CheckCircle2} accent="text-emerald-600 dark:text-emerald-400" />
        <Kpi label="Won value" value={inrShort(kpis.acceptedValue)} hint="accepted this month" icon={Target} accent="text-teal-600 dark:text-teal-400" />
      </div>

      {/* ── Movement in the chosen window ─────────────────────────────────── */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">Movement</h3>
            <p className="text-[11px] text-zinc-500">Created, accepted and declined quotes in the window.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => pickPreset(p.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${preset === p.id
                  ? "border-transparent bg-indigo-600 text-white"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"}`}>
                {p.label}
              </button>
            ))}
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset("custom"); }}
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-800 dark:bg-zinc-900" />
            <span className="text-[11px] text-zinc-400">→</span>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset("custom"); }}
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-800 dark:bg-zinc-900" />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(["created", "accepted", "declined"] as MovementKind[]).map((k) => {
            const b = movement.buckets[k];
            return (
              <div key={k} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{movementLabel(k)}</div>
                <div className={`mt-1 text-xl font-bold tabular-nums ${MOVEMENT_TONE[k]}`}>{b.count}</div>
                <div className="text-[11px] text-zinc-500">{inrWhole(b.value)}</div>
              </div>
            );
          })}
        </div>

        {movement.rows.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500 dark:border-zinc-700">
            Nothing moved in this window.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
                <tr><th className="px-2 py-1.5">Event</th><th className="px-2 py-1.5">Quote</th><th className="px-2 py-1.5">Client</th><th className="px-2 py-1.5">Agent</th><th className="px-2 py-1.5 text-right">Value</th><th className="px-2 py-1.5">Day</th></tr>
              </thead>
              <tbody>
                {movement.rows.slice(0, 12).map((r) => (
                  <tr key={r.key} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className={`px-2 py-1.5 font-semibold ${MOVEMENT_TONE[r.kind]}`}>{movementLabel(r.kind)}</td>
                    <td className="px-2 py-1.5 font-mono">{r.quoteNo}</td>
                    <td className="max-w-[14rem] truncate px-2 py-1.5" title={r.client}>{r.client}</td>
                    <td className="px-2 py-1.5 text-zinc-500">{r.agent}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{inrWhole(r.value)}</td>
                    <td className="px-2 py-1.5 text-zinc-500">{fmtDayLong(r.day)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {movement.rows.length > 12 ? (
              <p className="px-2 pt-2 text-[11px] text-zinc-500">+ {movement.rows.length - 12} more in this window.</p>
            ) : null}
          </div>
        )}
      </section>

      {/* ── Filters + call list ───────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChips
          ariaLabel="Region"
          chips={chips.map((c) => ({ ...c, count: quotes.filter((q) => !c.key || regionOf(q) === c.key).length }))}
          active={region}
          onPick={setRegion}
          titleOf={(k) => (k && k !== UNMAPPED ? regionLabel(k) : undefined)}
        />
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Quote no., client, agent…"
            className="w-64 rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60" />
        </div>
      </div>

      {/* Business-unit chips (2026-12-16): independent of region — the KPIs,
          movement and call list all narrow to the chosen unit. */}
      {organizations.length > 0 ? (
        <FilterChips
          ariaLabel="Business unit"
          chips={[
            { key: "", label: "All business units", count: quotes.length },
            ...organizations.map((o) => ({ key: o.code, label: o.shortName || o.name || o.code, count: quotes.filter((q) => orgOf(q) === o.code).length })),
            { key: UNMAPPED_ORG, label: "Unmapped", count: quotes.filter((q) => orgOf(q) === UNMAPPED_ORG).length },
          ]}
          active={org}
          onPick={setOrg}
        />
      ) : null}

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold"><AlertTriangle className="h-4 w-4 text-amber-500" /> Calling priority</h3>
            <p className="text-[11px] text-zinc-500">Open quotes, oldest last note first. Click a row to open it.</p>
          </div>
          <span className="text-[11px] text-zinc-500">{priority.length} quote{priority.length === 1 ? "" : "s"}</span>
        </div>
        {loading ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800" />)}</div>
        ) : priority.length === 0 ? (
          <p className="p-8 text-center text-xs text-zinc-500">{query ? "No quote matches this search." : "No open quotes — nothing to chase."}</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {priority.slice(0, 50).map(({ quote, value, daysSinceNote, stale }) => (
              <li key={quote.id}>
                <button type="button" onClick={() => setOpenId(quote.id)}
                  className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                  <span className="w-28 shrink-0 font-mono text-xs font-semibold">{quote.quoteNo}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{quote.clientName || "—"}</span>
                    <span className="block truncate text-[10px] text-zinc-500">
                      {quote.createdBy || "—"} · {regionOf(quote)}{quote.soNumber ? ` · ${quote.soNumber}` : ""}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${stale ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300"}`}>
                    {stale ? `${daysSinceNote}d no note` : daysSinceNote === 0 ? "noted today" : `${daysSinceNote}d`}
                  </span>
                  <span className={`shrink-0 text-right text-xs font-semibold tabular-nums ${MOVEMENT_TONE.created}`}>{inrShort(value)}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {openId ? (
        <QuotationDrawer
          id={openId}
          onClose={() => setOpenId(null)}
          navFilters={{ status: OPEN_QUOTE_STATUSES.join(","), region, org, q: query.trim() }}
          onNavigate={(id) => setOpenId(id)}
        />
      ) : null}
    </div>
  );
}

function Kpi({ label, value, hint, icon: Icon, accent }: { label: string; value: React.ReactNode; hint?: string; icon: typeof FileText; accent: string }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{label}</span>
        <Icon className={`h-4 w-4 ${accent}`} />
      </div>
      <div className={`mt-1.5 text-2xl font-bold tabular-nums ${accent}`}>{value}</div>
      {hint ? <div className="text-[10px] text-zinc-400">{hint}</div> : null}
    </div>
  );
}
