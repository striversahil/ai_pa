"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Inbox, PlugZap } from "lucide-react";
import type { PublicConnector } from "@/lib/marketplace-types";
import { formatNumber } from "@/lib/format";
import { PageHeader } from "../ui";
import { ConnectorCard } from "./connector-card";

export function ConnectorsManager({
  initial,
  leadCounts,
}: {
  initial: PublicConnector[];
  leadCounts: Record<string, number>;
}) {
  const [connectors, setConnectors] = useState(initial);

  function update(next: PublicConnector) {
    setConnectors((list) => list.map((item) => (item.provider === next.provider ? next : item)));
  }

  const enabled = connectors.filter((item) => item.enabled).length;
  const totalLeads = connectors.reduce((sum, item) => sum + (leadCounts[item.sourceId] || 0), 0);

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Lead ingestion"
        title="Marketplaces"
        description="Connect IndiaMART, TradeIndia, JustDial, Alibaba.com and any other B2B marketplace. Every inquiry lands in the same Global Inbox and is deduped by provider id and contact identity."
        actions={
          <Link href="/inbox" className="btn btn-dark">
            <Inbox size={14} /> Open Global Inbox <ArrowUpRight size={13} />
          </Link>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Connectors enabled", value: enabled + " / " + connectors.length, icon: PlugZap, tone: "bg-sky-50 text-sky-600" },
          { label: "Marketplace leads captured", value: formatNumber(totalLeads), icon: Inbox, tone: "bg-emerald-50 text-emerald-600" },
          { label: "Sync path", value: "Push + Pull", icon: PlugZap, tone: "bg-amber-50 text-amber-600" },
        ].map((item) => (
          <div key={item.label} className="app-card flex items-center gap-3 px-4 py-3.5">
            <div className={"grid h-9 w-9 place-items-center rounded-xl " + item.tone}>
              <item.icon size={16} />
            </div>
            <div>
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.07em] text-slate-400">{item.label}</p>
              <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-slate-900">{item.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mb-5 flex items-start gap-2 rounded-xl border border-[var(--line)] bg-white px-4 py-3 text-[11px] leading-relaxed text-slate-500">
        <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand)]" />
        <p>
          Push connectors give you a secret webhook URL to paste into the marketplace. Pull connectors poll on the
          Worker cron inside each provider&apos;s rate limit and backfill window. Credentials and webhook secrets are
          encrypted at rest; failures show on the card and a push connector auto-disables after 48 hours of failed
          deliveries.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {connectors.map((connector) => (
          <ConnectorCard
            key={connector.provider}
            initial={connector}
            leadCount={leadCounts[connector.sourceId] || 0}
            onUpdated={update}
          />
        ))}
      </div>
    </div>
  );
}
