"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { Button, TabBar } from "@/components/ui";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { fetchInstances } from "@/integrations/gateway-api";
import type { InstancesPayload } from "@/integrations/gateway-types";
import { AiTab } from "./AiTab";
import { ApflowPanel } from "./ApflowPanel";

export default function IntegrationsDashboard() {
  const dash = useLiveDashboard<InstancesPayload>(fetchInstances, { events: ["integrations", "data-changed"] });
  const [tab, setTab] = useState<"ap_flow" | "ai">("ap_flow");
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "danger" } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5200);
    return () => clearTimeout(timer);
  }, [notice]);

  const notify = (message: string, tone: "success" | "danger" = "success") => setNotice({ message, tone });

  const data = dash.data;
  const manifest = data?.providers.find(row => row.provider === "ap_flow");

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-xl font-extrabold text-[var(--text-primary)]">Integrations</h1>
        <TabBar items={[{ key: "ap_flow" as const, label: "ap_flow" }, { key: "ai" as const, label: "AI Providers" }]}
          active={tab} onChange={setTab} variant="segmented" ariaLabel="Integrations" />
      </div>
      {tab === "ai" ? <AiTab /> : <>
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
      ) : data && manifest ? (
        <ApflowPanel manifest={manifest} instances={data.instances.filter(row => row.provider === "ap_flow")}
          stats={data.stats.sources} onChanged={dash.refresh} onNotice={notify} />
      ) : <p>ap_flow is unavailable.</p>}
      </>}
    </div>
  );
}
