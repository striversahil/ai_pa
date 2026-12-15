import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Plus,
  Send,
  Users,
  Zap,
} from "lucide-react";
import { q } from "@/lib/db";
import { getPublicSettings } from "@/lib/settings";
import { formatNumber, percent, relativeTime } from "@/lib/format";
import { PageHeader, ProgressBar, EmptyState, cn } from "@/components/ui";
import { StatusBadge } from "@/components/status";
import type { CampaignRecord } from "@/lib/types";

const TABS = ["ALL", "RUNNING", "PAUSED", "COMPLETED", "DRAFT", "FAILED"];

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const params = await searchParams;
  const status = (params.status || "ALL").toUpperCase();
  const filter = TABS.includes(status) ? status : "ALL";
  const [campaigns, counts, settings] = await Promise.all([
    filter === "ALL"
      ? q<CampaignRecord & { template_name: string; category: string }>(
          "SELECT c.*, t.name AS template_name, t.category FROM campaigns c JOIN templates t ON t.id = c.template_id ORDER BY c.created_at DESC"
        )
      : q<CampaignRecord & { template_name: string; category: string }>(
          "SELECT c.*, t.name AS template_name, t.category FROM campaigns c JOIN templates t ON t.id = c.template_id WHERE c.status = $1 ORDER BY c.created_at DESC",
          [filter]
        ),
    q<{ status: string; count: number }>("SELECT status, count(*)::int AS count FROM campaigns GROUP BY status"),
    getPublicSettings(),
  ]);
  const countMap: Record<string, number> = { ALL: 0 };
  for (const row of counts.rows) {
    countMap[row.status] = row.count;
    countMap.ALL += row.count;
  }
  const totalAudience = campaigns.rows.reduce((sum, campaign) => sum + campaign.total_count, 0);
  const totalDelivered = campaigns.rows.reduce((sum, campaign) => sum + campaign.delivered_count, 0);
  const totalSent = campaigns.rows.reduce((sum, campaign) => sum + campaign.sent_count, 0);
  const active = campaigns.rows.filter((campaign) => ["RUNNING", "QUEUED"].includes(campaign.status)).length;

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Bulk messaging"
        title="Campaigns"
        description="Send approved templates to a validated audience, then watch delivery happen in real time."
        actions={
          <Link href="/campaigns/new" className="btn btn-primary">
            <Plus size={16} /> New campaign
          </Link>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="app-card flex items-center gap-3 px-4 py-3.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><Send size={16} /></div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Messages sent</p>
            <p className="text-[17px] font-semibold text-slate-900">{formatNumber(totalSent)}</p>
          </div>
        </div>
        <div className="app-card flex items-center gap-3 px-4 py-3.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-sky-50 text-sky-600"><Users size={16} /></div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Audience in view</p>
            <p className="text-[17px] font-semibold text-slate-900">{formatNumber(totalAudience)}</p>
          </div>
        </div>
        <div className="app-card flex items-center gap-3 px-4 py-3.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600"><Zap size={16} /></div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Live now</p>
            <p className="text-[17px] font-semibold text-slate-900">{active}</p>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {TABS.map((tab) => {
          const isActive = filter === tab;
          return (
            <Link
              key={tab}
              href={tab === "ALL" ? "/campaigns" : "/campaigns?status=" + tab}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-medium transition",
                isActive ? "bg-slate-900 text-white" : "bg-white text-slate-500 ring-1 ring-slate-200 hover:text-slate-800"
              )}
            >
              {tab === "ALL" ? "All" : tab.charAt(0) + tab.slice(1).toLowerCase()}
              <span className={cn("rounded px-1 text-[9.5px] tabular-nums", isActive ? "bg-white/15 text-white/80" : "bg-slate-100 text-slate-400")}>
                {countMap[tab] || 0}
              </span>
            </Link>
          );
        })}
      </div>

      {campaigns.rows.length === 0 ? (
        <EmptyState
          icon={Send}
          title="No campaigns here yet"
          description="Create a campaign from an approved template, upload an Excel audience and launch when the numbers look right."
          action={<Link href="/campaigns/new" className="btn btn-primary"><Plus size={15} /> Create a campaign</Link>}
        />
      ) : (
        <div className="app-card overflow-hidden">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Audience</th>
                  <th>Delivered</th>
                  <th>Read</th>
                  <th>Progress</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {campaigns.rows.map((campaign) => {
                  const progress = percent(campaign.sent_count + campaign.failed_count, campaign.total_count);
                  const deliveredRate = percent(campaign.delivered_count, campaign.sent_count);
                  const readRate = percent(campaign.read_count, campaign.sent_count);
                  return (
                    <tr key={campaign.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <div className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", campaign.status === "RUNNING" ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500")}>
                            {campaign.status === "COMPLETED" ? <CheckCircle2 size={15} /> : campaign.status === "DRAFT" ? <Clock3 size={15} /> : <Send size={15} />}
                          </div>
                          <div className="min-w-0">
                            <Link href={"/campaigns/" + campaign.id} className="block max-w-[230px] truncate text-[12.5px] font-semibold text-slate-800 hover:text-emerald-700">
                              {campaign.name}
                            </Link>
                            <p className="mt-0.5 truncate text-[10px] text-slate-400">{campaign.template_name}</p>
                          </div>
                        </div>
                      </td>
                      <td><StatusBadge status={campaign.status} /></td>
                      <td className="tabular-nums">{formatNumber(campaign.total_count)}</td>
                      <td>
                        <span className="tabular-nums text-slate-700">{formatNumber(campaign.delivered_count)}</span>
                        <span className="ml-1 text-[10px] text-slate-400">{deliveredRate}%</span>
                      </td>
                      <td>
                        <span className="tabular-nums text-slate-700">{formatNumber(campaign.read_count)}</span>
                        <span className="ml-1 text-[10px] text-slate-400">{readRate}%</span>
                      </td>
                      <td>
                        <div className="w-[100px]">
                          <ProgressBar value={progress} tone={campaign.status === "FAILED" ? "rose" : "emerald"} />
                          <p className="mt-1 text-[9.5px] tabular-nums text-slate-400">{progress}% processed</p>
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-[10.5px] text-slate-400">{relativeTime(campaign.created_at)}</td>
                      <td className="text-right">
                        <Link href={"/campaigns/" + campaign.id} className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                          <ArrowUpRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
}
