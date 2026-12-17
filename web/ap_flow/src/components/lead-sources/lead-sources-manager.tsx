"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Inbox,
  Plus,
  RefreshCw,
  Webhook,
} from "lucide-react";
import type { PublicLeadSource } from "@/lib/lead-source-types";
import { formatNumber } from "@/lib/format";
import { PageHeader } from "../ui";
import { LeadSourceCard } from "./lead-source-card";
import { LeadSourceForm } from "./lead-source-form";

function configHref(source: PublicLeadSource): string | null {
  if (source.channel === "WHATSAPP") return "/settings/integrations/whatsapp";
  if (source.channel === "EMAIL") return "/settings/integrations/email";
  if (["INDIAMART", "TRADEINDIA", "ALIBABA", "JUSTDIAL", "OTHER"].includes(source.channel)) {
    return "/settings/integrations/marketplaces";
  }
  if (source.channel === "META_ADS") return "/ads";
  if (source.channel === "MANUAL") return "/inbox";
  return null;
}

export function LeadSourcesManager({
  initialSources,
  startNew = false,
}: {
  initialSources: PublicLeadSource[];
  startNew?: boolean;
}) {
  const [sources, setSources] = useState(initialSources);
  const [formOpen, setFormOpen] = useState(startNew);
  const [editing, setEditing] = useState<PublicLeadSource | null>(null);
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/lead-sources", { cache: "no-store" });
      const data = (await response.json()) as { sources?: PublicLeadSource[] };
      if (response.ok && data.sources) setSources(data.sources);
    } catch {
      // Keep the current list if the refresh fails.
    }
  }, []);

  const custom = sources.filter((source) => source.isCustom);
  const builtin = sources.filter((source) => !source.isCustom);
  const receiving = custom.filter((source) => source.enabled && !source.archived).length;
  const totalLeads = sources.reduce((sum, source) => sum + source.leadCount, 0);

  function openNew() {
    setEditing(null);
    setFormOpen(true);
  }

  function onSaved(source: PublicLeadSource) {
    setFormOpen(false);
    setEditing(null);
    setNotice(source.name + " saved. Copy its webhook URL into your form.");
    void refresh();
  }

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Leads"
        title="Lead Sources"
        description="Every channel that creates leads. Create one webhook per website form so each submission stays a distinct source in the Global Inbox."
        actions={
          <>
            <button type="button" onClick={() => void refresh()} className="btn btn-ghost">
              <RefreshCw size={14} /> Refresh
            </button>
            <button type="button" onClick={openNew} className="btn btn-primary">
              <Plus size={15} /> New lead source
            </button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Custom sources", value: custom.length, hint: receiving + " receiving", icon: Webhook, tone: "bg-sky-50 text-sky-600" },
          { label: "Leads captured", value: totalLeads, hint: "Across every source", icon: Inbox, tone: "bg-emerald-50 text-emerald-600" },
          { label: "Channels connected", value: new Set(sources.map((source) => source.channel)).size, hint: "WhatsApp, email, marketplaces, forms", icon: CheckCircle2, tone: "bg-amber-50 text-amber-600" },
        ].map((item) => (
          <div key={item.label} className="app-card flex items-center gap-3 px-4 py-3.5">
            <div className={"grid h-9 w-9 place-items-center rounded-xl " + item.tone}>
              <item.icon size={16} />
            </div>
            <div>
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.07em] text-slate-400">{item.label}</p>
              <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-slate-900">{formatNumber(item.value)}</p>
              <p className="text-[10px] text-slate-400">{item.hint}</p>
            </div>
          </div>
        ))}
      </div>

      {notice ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss">×</button>
        </div>
      ) : null}

      {formOpen ? (
        <LeadSourceForm
          initial={editing || undefined}
          onCancel={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={onSaved}
        />
      ) : null}

      <h2 className="mb-3 text-[13px] font-semibold text-slate-900">Website forms &amp; custom webhooks</h2>
      {custom.length === 0 ? (
        <div className="app-card mb-6 px-6 py-10 text-center">
          <div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[var(--brand-soft)] text-[#596b13]">
            <Webhook size={20} />
          </div>
          <h3 className="mt-3 text-[14px] font-semibold text-slate-900">Add your first form webhook</h3>
          <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-relaxed text-slate-500">
            Have three forms? Create three sources. Each gets its own secret URL, field mapping and lead filter in the
            Global Inbox.
          </p>
          <button type="button" onClick={openNew} className="btn btn-primary mt-4">
            <Plus size={14} /> New lead source
          </button>
        </div>
      ) : (
        <div className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
          {custom.map((source) => (
            <LeadSourceCard
              key={source.id}
              source={source}
              onChanged={refresh}
              onEdit={(item) => {
                setEditing(item);
                setFormOpen(true);
              }}
            />
          ))}
        </div>
      )}

      <h2 className="mb-3 text-[13px] font-semibold text-slate-900">Built-in sources</h2>
      <div className="app-card overflow-hidden">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Channel</th>
                <th>Leads</th>
                <th>Configuration</th>
              </tr>
            </thead>
            <tbody>
              {builtin.map((source) => {
                const href = configHref(source);
                return (
                  <tr key={source.id}>
                    <td className="font-medium text-slate-800">
                      {source.name}
                      {source.enabled ? null : (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[9.5px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200/70">
                          <Ban size={9} /> Disabled
                        </span>
                      )}
                    </td>
                    <td className="text-slate-500">{source.channel}</td>
                    <td className="tabular-nums text-slate-700">{formatNumber(source.leadCount)}</td>
                    <td>
                      {href ? (
                        <Link href={href} className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800">
                          Configure <ArrowUpRight size={11} />
                        </Link>
                      ) : (
                        <span className="text-[10.5px] text-slate-400">
                          Legacy built-in web source — create a custom source above instead.
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
