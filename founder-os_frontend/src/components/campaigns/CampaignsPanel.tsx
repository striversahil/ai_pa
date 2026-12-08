"use client";

// CampaignsPanel.tsx — Sales → Campaigns (2026-12-08). Timed, repeating dialer
// campaigns (Lead Generation / Payment Follow up / Estimate Follow up) with
// their KPIs. Sales head / root manage every region; a team lead sees every
// campaign and manages the regions they cover. The old Controller "Customer
// push" lives here as **Manual push** (sales head / root; team leads for their
// own regions since 2026-12-08): its leads dial only
// while no campaign window is open for that agent.
import React, { useState } from "react";
import { Button, ConfirmDialog, EmptyState, ErrorState, SkeletonCard, TabBar } from "@/components/ui";
import CustomerPushSection from "@/components/telecalling/CustomerPushSection";
import { setCampaignStatus, type CampaignStatus, type CampaignView } from "@/campaigns/api";
import { useCampaigns } from "@/campaigns/useCampaigns";
import CampaignCard from "./CampaignCard";
import CampaignForm from "./CampaignForm";
import CampaignDetail from "./CampaignDetail";

type View = "active" | "ended" | "push";
const STATUS_ASK: Record<CampaignStatus, string> = {
  active: "Resume this campaign? Its agents dial it again from the next window.",
  paused: "Pause this campaign? Its waiting clients leave the phones now; borrowed manual leads go back to the manual queue.",
  ended: "End this campaign for good? Waiting clients leave the phones and it cannot be restarted (its KPIs stay).",
};

export default function CampaignsPanel() {
  const { data, loading, error, refresh } = useCampaigns();
  const [view, setView] = useState<View>("active");
  const [editing, setEditing] = useState<CampaignView | null | "new">(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ id: string; status: CampaignStatus } | null>(null);
  const [actionError, setActionError] = useState("");

  const access = data?.access;
  const canManage = (region: string) => !!access && (access.manageAll || access.regions.includes(region));
  const canCreate = !!access && (access.manageAll || access.regions.length > 0);
  const campaigns = (data?.campaigns ?? []).filter((c) => (view === "ended" ? c.status === "ended" : c.status !== "ended"));
  const liveCount = (data?.campaigns ?? []).filter((c) => c.liveNow).length;

  const confirmStatus = async () => {
    if (!ask) return;
    try {
      await setCampaignStatus(ask.id, ask.status);
      setActionError("");
      refresh();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setAsk(null);
    }
  };

  const tabs = [
    { key: "active", label: "Campaigns" },
    { key: "ended", label: "Ended" },
    ...(canCreate ? [{ key: "push", label: "Manual push" }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold text-[var(--text-primary)]">Dialer campaigns</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            During a campaign&apos;s window its agents&apos; phones dial only that campaign. {liveCount > 0 ? `${liveCount} live now.` : "None live right now."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <TabBar ariaLabel="Campaign views" variant="segmented" items={tabs} active={view} onChange={(k) => setView(k as View)} />
          {canCreate && view !== "push" && <Button variant="primary" onClick={() => setEditing("new")}>New campaign</Button>}
        </div>
      </div>

      {actionError && <p className="text-xs text-[var(--color-danger)]">{actionError}</p>}

      {view === "push" ? (
        <div className="space-y-2">
          <p className="rounded-[var(--radius-control)] bg-[var(--surface-soft)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            Manual push is the optional activity for when no campaign is running: pushed leads wait in each agent&apos;s manual queue and are dialled only outside campaign windows.
          </p>
          <CustomerPushSection regions={access?.manageAll ? undefined : access?.regions} />
        </div>
      ) : loading ? (
        <div className="grid gap-3"><SkeletonCard /><SkeletonCard /></div>
      ) : error && !data ? (
        <ErrorState message={String((error as Error)?.message ?? error)} onRetry={refresh} />
      ) : campaigns.length === 0 ? (
        <EmptyState
          title={view === "ended" ? "No ended campaigns" : "No campaigns yet"}
          description={view === "ended" ? undefined : "Create a Lead Generation, Payment Follow up or Estimate Follow up campaign with its own calling window and repeat days."}
          action={canCreate && view !== "ended" ? <Button variant="primary" onClick={() => setEditing("new")}>New campaign</Button> : undefined}
        />
      ) : (
        <div className="grid gap-3">
          {campaigns.map((c) => (
            <CampaignCard key={c.id} campaign={c} canManage={canManage(c.region)}
              onOpen={() => setOpenId(c.id)} onEdit={() => setEditing(c)} onStatus={(status) => setAsk({ id: c.id, status })} />
          ))}
        </div>
      )}

      {editing && access && (
        <CampaignForm
          editing={editing === "new" ? null : editing}
          regions={access.manageAll ? [] : access.regions}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh(); }}
        />
      )}
      {openId && (
        <CampaignDetail id={openId} canManage={canManage(data?.campaigns.find((c) => c.id === openId)?.region ?? "")} onClose={() => setOpenId(null)} />
      )}
      <ConfirmDialog
        open={!!ask}
        title={ask?.status === "ended" ? "End campaign" : ask?.status === "paused" ? "Pause campaign" : "Resume campaign"}
        message={ask ? STATUS_ASK[ask.status] : ""}
        confirmLabel={ask?.status === "ended" ? "End" : ask?.status === "paused" ? "Pause" : "Resume"}
        onConfirm={confirmStatus}
        onCancel={() => setAsk(null)}
      />
    </div>
  );
}
