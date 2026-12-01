"use client";

// IntegrationsDashboard.tsx — the root-only integration workspace: one page,
// four operator views (Overview / Connections / Activity / AI), all driven by
// the v2 manifest plus the unified gateway instance + ingest APIs.

import React, { useEffect, useState } from "react";
import { Activity, AlertTriangle, Cable, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import { Badge, Button, TabBar } from "@/components/ui";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { fetchInstances } from "@/integrations/gateway-api";
import type { InstancesPayload } from "@/integrations/gateway-types";
import { AiTab } from "./AiTab";
import { DeliveriesTab } from "./DeliveriesTab";
import { OverviewTab } from "./OverviewTab";
import { ProviderDrawer } from "./ProviderDrawer";
import { ProvidersTab } from "./ProvidersTab";

type Tab = "overview" | "providers" | "activity" | "ai";

export default function IntegrationsDashboard() {
  const dash = useLiveDashboard<InstancesPayload>(fetchInstances, { events: ["integrations", "data-changed"] });
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedProvider, setSelectedProvider] = useState("");
  const [activityQuery, setActivityQuery] = useState("");
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "danger" } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5200);
    return () => clearTimeout(timer);
  }, [notice]);

  const notify = (message: string, tone: "success" | "danger" = "success") => setNotice({ message, tone });

  const data = dash.data;
  const manifest = data?.providers.find((row) => row.provider === selectedProvider) || null;
  const providerInstances = manifest && data ? data.instances.filter((row) => row.provider === manifest.provider) : [];
  const pending = Number(data?.stats.counts.pending || 0) + Number(data?.stats.counts.processing || 0);
  const dead = Number(data?.stats.counts.dead_letter || 0);
  const processed = Number(data?.stats.counts.processed || 0);
  const enabledAccounts = (data?.instances || []).filter((row) => row.enabled).length;

  const openActivity = (provider?: string) => {
    setSelectedProvider("");
    setActivityQuery(provider || "");
    setTab("activity");
  };

  const changeTab = (next: Tab) => {
    if (next === "activity" && tab !== "activity") setActivityQuery("");
    setTab(next);
  };

  const openAi = () => { setSelectedProvider(""); setTab("ai"); };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4">
      <header className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3.5 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-heading text-xl font-extrabold tracking-tight text-[var(--text-primary)]">Integrations</h1>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              One gateway for inbound webhooks and outbound calls. Every integration is its own named account with its own endpoint.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {data ? <Badge tone="neutral">manifest v{data.version}</Badge> : null}
            {data ? <Badge tone={dead ? "danger" : pending ? "warning" : "success"} dot>{dead ? `${dead} dead letter${dead === 1 ? "" : "s"}` : pending ? `${pending} in queue` : "healthy"}</Badge> : null}
            <Button size="sm" variant="secondary" icon={<RefreshCw size={12} />} onClick={dash.refresh} disabled={dash.refreshing || dash.loading}>{dash.refreshing ? "Refreshing…" : "Refresh"}</Button>
          </div>
        </div>
        {data ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--border-card)] pt-2.5 text-[10px] text-[var(--text-tertiary)]">
            <span className="flex items-center gap-1.5"><Cable size={11} /> {data.providers.length} providers</span>
            <span className="flex items-center gap-1.5"><ShieldCheck size={11} /> {enabledAccounts} active of {data.instances.length} integration{data.instances.length === 1 ? "" : "s"}</span>
            <span className="flex items-center gap-1.5"><CheckCircle2 size={11} /> {processed.toLocaleString("en-IN")} processed</span>
            <span className="flex items-center gap-1.5"><Activity size={11} /> {pending} pending · {dead} dead</span>
            <span className="ml-auto hidden font-mono text-[9px] opacity-70 sm:inline">/api/webhooks/&lt;provider&gt;/&lt;key&gt;</span>
          </div>
        ) : null}
      </header>

      {notice && (
        <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] font-bold ${notice.tone === "danger"
          ? "border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10 text-[var(--color-danger)]"
          : "border-[var(--color-success)]/30 bg-[var(--color-success)]/10 text-[var(--color-success)]"}`}>
          <span className="flex items-center gap-1.5">{notice.tone === "danger" ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />} {notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} className="opacity-70 transition hover:opacity-100" aria-label="Dismiss">×</button>
        </div>
      )}

      {dash.error && !data ? (
        <div className="rounded-2xl border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10 p-6 text-center">
          <AlertTriangle size={20} className="mx-auto mb-2 text-[var(--color-danger)]" />
          <p className="text-sm font-extrabold text-[var(--text-primary)]">Could not load the gateway</p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{String((dash.error as any)?.message || dash.error)}</p>
          <Button className="mt-3" size="sm" onClick={dash.refresh} icon={<RefreshCw size={12} />}>Retry</Button>
        </div>
      ) : dash.loading && !data ? (
        <div className="space-y-3">
          <div className="h-9 w-80 animate-pulse rounded-xl bg-[var(--bg-input)]" />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((n) => <div key={n} className="h-28 animate-pulse rounded-2xl bg-[var(--bg-input)]" />)}
          </div>
          <div className="h-64 animate-pulse rounded-2xl bg-[var(--bg-input)]" />
        </div>
      ) : data ? (
        <>
          <TabBar
            items={[
              { key: "overview" as const, label: "Overview" },
              { key: "providers" as const, label: "Connections", count: data.providers.length },
              { key: "activity" as const, label: "Activity", count: pending + dead, tone: dead ? "danger" as const : undefined },
              { key: "ai" as const, label: "AI providers" },
            ]}
            active={tab}
            onChange={changeTab}
            variant="segmented"
            ariaLabel="Integration workspace tabs"
          />

          {tab === "overview" && <OverviewTab data={data} onBrowse={() => setTab("providers")} onOpenProvider={setSelectedProvider} onViewActivity={openActivity} />}
          {tab === "providers" && <ProvidersTab data={data} onOpen={setSelectedProvider} onViewActivity={openActivity} onOpenAi={openAi} />}
          {tab === "activity" && (
            <DeliveriesTab key={activityQuery || "all"} sources={data.stats.sources} initialQuery={activityQuery}
              onChanged={dash.refresh} onNotice={notify} />
          )}
          {tab === "ai" && <AiTab />}
        </>
      ) : null}

      {manifest && data && (
        <ProviderDrawer
          manifest={manifest}
          instances={providerInstances}
          categories={data.categories}
          stats={data.stats.sources}
          onClose={() => setSelectedProvider("")}
          onChanged={dash.refresh}
          onViewActivity={openActivity}
          onOpenAi={openAi}
        />
      )}
    </div>
  );
}
