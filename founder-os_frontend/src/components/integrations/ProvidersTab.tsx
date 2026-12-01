"use client";

// ProvidersTab.tsx — the catalog. One card per manifest provider, never a
// hard-coded list; account state and last activity come from the live payload.
// A provider may hold MANY named integrations, each with its own endpoint —
// the card shows the count, the drawer owns the individual URLs.

import React, { useMemo, useState } from "react";
import { ArrowRight, Check, CheckCircle2, CirclePause, Copy, Inbox, Plus, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { relAgo } from "@/lib/format";
import type { InstancesPayload, InstanceView, ProviderManifest, SourceStat } from "@/integrations/gateway-types";
import { categoryLabel, countFor, lastActivityFor } from "@/integrations/gateway-pure";
import { copyText } from "@/integrations/gateway-copy";
import { CategoryBadge, EmptyState, ProviderMark, inputClass, selectClass } from "./gateway-ui";

type StateFilter = "all" | "configured" | "needs_setup" | "paused";

function providerState(rows: InstanceView[], instanceRequired: boolean): StateFilter {
  if (!rows.length) return instanceRequired ? "needs_setup" : "configured";
  if (!rows.some((row) => row.enabled)) return "paused";
  return "configured";
}

function ProviderCard({
  manifest, rows, categories, sources, onOpen, onViewActivity, onOpenAi,
}: {
  manifest: ProviderManifest;
  rows: InstanceView[];
  categories: Record<string, string>;
  sources: SourceStat[];
  onOpen: () => void;
  onViewActivity: () => void;
  onOpenAi: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const pool = manifest.instanceRequired === false;
  const state = providerState(rows, !pool);
  const enabled = rows.filter((row) => row.enabled).length;
  const endpointRow = rows.length === 1 ? rows[0] : null;
  const activity = lastActivityFor(sources, manifest.provider);
  const total = countFor(sources, manifest.provider);

  const accent = pool ? "border-l-[var(--color-violet)]"
    : state === "needs_setup" ? "border-l-[var(--text-tertiary)]"
    : state === "paused" ? "border-l-[var(--color-warning)]"
    : "border-l-[var(--color-success)]";

  return (
    <div className={`group flex flex-col rounded-xl border border-l-2 border-[var(--border-card)] bg-[var(--bg-card)] p-4 shadow-[var(--shadow-soft)] transition duration-150 hover:-translate-y-px hover:border-[var(--color-brand-indigo)]/35 hover:shadow-[var(--shadow-raised)] ${accent}`}>
      <div className="flex items-start gap-3">
        <ProviderMark provider={manifest.provider} size={42} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[13px] font-extrabold leading-tight text-[var(--text-primary)]">{manifest.label}</h3>
            {pool ? <Badge tone="violet">AI pool</Badge>
              : state === "configured" ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[var(--color-success)]" />
              : state === "paused" ? <CirclePause size={15} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
              : <Plus size={15} className="mt-0.5 shrink-0 text-[var(--text-tertiary)]" />}
          </div>
          <p className="mt-0.5 truncate text-[10px] text-[var(--text-tertiary)]">
            {categoryLabel(categories, manifest.category)}{manifest.direction ? ` · ${manifest.direction === "both" ? "two-way" : manifest.direction}` : ""}
          </p>
        </div>
      </div>

      <p className="mt-2.5 line-clamp-2 min-h-[32px] text-[11px] leading-relaxed text-[var(--text-secondary)]">{manifest.description}</p>

      <div className="mt-3 flex items-center gap-3 border-t border-[var(--border-card)] pt-2.5 text-[10px]">
        <span className="text-[var(--text-tertiary)]">
          {pool ? "Shared pool" : rows.length ? <><b className="text-[var(--text-primary)]">{enabled}</b> of {rows.length} active</> : "No integration yet"}
        </span>
        <span className="text-[var(--text-tertiary)]">{total.toLocaleString("en-IN")} events</span>
        <span className="ml-auto text-[var(--text-tertiary)]">{activity ? relAgo(activity) : "never"}</span>
      </div>

      <div className="mt-3 flex items-center gap-1.5">
        <Button size="sm" variant={state === "needs_setup" ? "primary" : "secondary"} className="flex-1"
          icon={state === "needs_setup" ? <Plus size={12} /> : pool ? <Sparkles size={12} /> : <SlidersHorizontal size={12} />}
          onClick={pool ? onOpenAi : onOpen}>
          {pool ? "Manage AI providers" : state === "needs_setup" ? "Create integration" : "Manage"}
        </Button>
        {endpointRow?.webhookUrl ? (
          <button type="button" title={copied ? "Copied" : "Copy this integration’s endpoint"} aria-label="Copy endpoint"
            onClick={async () => { if (await copyText(endpointRow.webhookUrl)) { setCopied(true); setTimeout(() => setCopied(false), 1400); } }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-card)] text-[var(--text-tertiary)] transition hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]">
            {copied ? <Check size={13} className="text-[var(--color-success)]" /> : <Copy size={13} />}
          </button>
        ) : null}
        {activity ? (
          <button type="button" title="View activity" aria-label="View activity" onClick={onViewActivity}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-card)] text-[var(--text-tertiary)] transition hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]">
            <ArrowRight size={13} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ProvidersTab({
  data, onOpen, onViewActivity, onOpenAi,
}: {
  data: InstancesPayload;
  onOpen: (provider: string) => void;
  onViewActivity: (provider: string) => void;
  onOpenAi: () => void;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [state, setState] = useState<StateFilter>("all");

  const counts = useMemo(() => {
    const map = new Map<string, InstanceView[]>();
    for (const manifest of data.providers) map.set(manifest.provider, []);
    for (const row of data.instances) map.get(row.provider)?.push(row);
    return map;
  }, [data.instances, data.providers]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return data.providers.filter((manifest) => {
      const rows = counts.get(manifest.provider) || [];
      if (category !== "all" && manifest.category !== category) return false;
      if (state !== "all" && providerState(rows, manifest.instanceRequired !== false) !== state) return false;
      if (!term) return true;
      return [manifest.label, manifest.provider, manifest.description || "", categoryLabel(data.categories, manifest.category),
        ...rows.flatMap((row) => [row.label, row.instanceKey])]
        .some((value) => value.toLowerCase().includes(term));
    });
  }, [data.providers, data.categories, counts, category, state, search]);

  const needsSetup = data.providers.filter(
    (manifest) => manifest.instanceRequired !== false && !(counts.get(manifest.provider) || []).length,
  ).length;
  const totalIntegrations = data.instances.length;
  const filtersActive = category !== "all" || state !== "all" || !!search.trim();
  const reset = () => { setSearch(""); setCategory("all"); setState("all"); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-heading text-base font-extrabold text-[var(--text-primary)]">Connections</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {data.providers.length} providers · {totalIntegrations} integration{totalIntegrations === 1 ? "" : "s"}{needsSetup ? ` · ${needsSetup} waiting for their first one` : ""}.
          </p>
        </div>
        {filtersActive && <Button size="sm" variant="ghost" onClick={reset}>Clear filters</Button>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[13rem] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input className={`${inputClass} pl-8`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search providers or integration names…" aria-label="Search providers" />
        </div>
        <select className={`${selectClass} w-auto`} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
          <option value="all">All categories</option>
          {Object.entries(data.categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className={`${selectClass} w-auto`} value={state} onChange={(e) => setState(e.target.value as StateFilter)} aria-label="Filter by state">
          <option value="all">Any state</option>
          <option value="configured">Configured</option>
          <option value="needs_setup">Needs setup</option>
          <option value="paused">Paused</option>
        </select>
      </div>

      {!filtered.length ? (
        <EmptyState icon={<Sparkles size={18} />} title="No provider matches" body="Clear a filter or search for a different service." action={<Button size="sm" onClick={reset}>Clear filters</Button>} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((manifest) => (
            <ProviderCard key={manifest.provider} manifest={manifest} rows={counts.get(manifest.provider) || []}
              categories={data.categories} sources={data.stats.sources}
              onOpen={() => onOpen(manifest.provider)} onViewActivity={() => onViewActivity(manifest.provider)} onOpenAi={onOpenAi} />
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border-card)] px-3 py-2.5 text-[10px] text-[var(--text-tertiary)]">
        <Inbox size={13} /> A provider with no integration still appears here: the manifest is the catalog, not a list of already-connected services.
        <ArrowRight size={12} className="ml-auto" />
      </div>
    </div>
  );
}
