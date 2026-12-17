"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileText, Inbox, MessageCircle } from "lucide-react";
import type { AdsStats, MetaAdResponseRecord, MetaResponseType } from "@/lib/ads-types";
import { RESPONSE_TYPE_LABELS } from "@/lib/ads-utils";
import { formatDate, formatNumber } from "@/lib/format";
import { cn, EmptyState } from "../ui";

const FILTERS: Array<{ key: MetaResponseType | "ALL"; label: string }> = [
  { key: "ALL", label: "All responses" },
  { key: "LEAD_AD", label: "Lead form" },
  { key: "CTWA", label: "Click-to-WhatsApp" },
  { key: "LANDING_FORM", label: "Landing form" },
];

function typeTone(type: MetaResponseType): string {
  if (type === "LEAD_AD") return "bg-sky-50 text-sky-700";
  if (type === "CTWA") return "bg-emerald-50 text-emerald-700";
  return "bg-violet-50 text-violet-700";
}

export function AdsResponses({
  responses,
  stats,
}: {
  responses: MetaAdResponseRecord[];
  stats: AdsStats;
}) {
  const [filter, setFilter] = useState<MetaResponseType | "ALL">("ALL");
  const visible = filter === "ALL" ? responses : responses.filter((row) => row.type === filter);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Lead form", value: stats.leadAds, icon: FileText, hint: "Instant form webhooks" },
          { label: "Click-to-WhatsApp", value: stats.ctwa, icon: MessageCircle, hint: "WhatsApp ad referrals" },
          { label: "Landing form", value: stats.landingForms, icon: Inbox, hint: "Submitted on /t links" },
          { label: "Form submits", value: stats.formSubmits, icon: Inbox, hint: "Tracked submit events" },
        ].map((item) => (
          <div key={item.label} className="app-card px-4 py-3.5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">{item.label}</p>
                <p className="mt-1.5 text-[21px] font-semibold tabular-nums tracking-[-0.04em] text-[var(--ink)]">
                  {formatNumber(item.value)}
                </p>
              </div>
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500">
                <item.icon size={15} />
              </span>
            </div>
            <p className="mt-1 text-[10px] text-slate-400">{item.hint}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={cn(
              "rounded-full px-3 py-1.5 text-[10.5px] font-medium transition",
              filter === item.key ? "bg-[#141412] text-white" : "bg-white text-slate-500 ring-1 ring-[var(--line)] hover:text-slate-700"
            )}
          >
            {item.label}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-slate-400">
          Showing {formatNumber(visible.length)} of {formatNumber(stats.responses)} responses
        </span>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={filter === "ALL" ? "No ad responses yet" : "No responses of this type"}
          description="When a Lead Ad form is submitted, a CTWA chat starts or a tracked landing form is sent, it appears here and in the Global Inbox."
        />
      ) : (
        <div className="space-y-2.5">
          {visible.map((row) => (
            <article key={row.id} className="app-card px-4 py-3.5">
              <div className="flex flex-wrap items-start gap-2.5">
                <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide", typeTone(row.type))}>
                  {RESPONSE_TYPE_LABELS[row.type] || row.type}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h3 className="truncate text-[12px] font-semibold text-slate-800">
                      {row.contact_name || row.headline || row.lead_title || row.ad_name || "Ad response"}
                    </h3>
                    {row.lead_status ? (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {row.lead_status}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500">
                    {row.contact_phone ? <span className="mono">{row.contact_phone}</span> : null}
                    {row.contact_email ? <span className="truncate">{row.contact_email}</span> : null}
                    {row.campaign_name ? <span>Campaign: {row.campaign_name}</span> : null}
                    {row.ad_name ? <span>Ad: {row.ad_name}</span> : null}
                    {row.form_id ? <span className="mono">form {row.form_id}</span> : null}
                    {row.ctwa_clid ? <span className="mono" title={row.ctwa_clid}>ctwa {row.ctwa_clid.slice(0, 12)}…</span> : null}
                  </div>
                  <p className="mt-1 text-[9.5px] text-slate-400" title={formatDate(row.created_at)}>
                    {formatDate(row.created_at)} · {row.source}
                  </p>
                </div>
                {row.conversation_id ? (
                  <Link href={"/inbox?c=" + row.conversation_id} className="btn btn-ghost btn-sm shrink-0">
                    Open in inbox <ArrowUpRight size={11} />
                  </Link>
                ) : null}
              </div>
              {row.payload && Object.keys(row.payload).length > 0 ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[10px] font-medium text-slate-400 hover:text-slate-600">Raw payload</summary>
                  <pre className="mono mt-1.5 max-h-52 overflow-auto rounded-lg bg-[#fafaf7] p-2.5 text-[9.5px] leading-relaxed text-slate-500 whitespace-pre-wrap">
                    {JSON.stringify(row.payload, null, 2)}
                  </pre>
                </details>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
