"use client";

// CampaignCard.tsx — one campaign on the board: schedule, live state and the
// KPIs the sales head watches (calls, connected, disconnects, coverage).
import React from "react";
import { Badge, Button, Card } from "@/components/ui";
import type { CampaignView } from "@/campaigns/api";
import { fmtRun, fmtTalk, pct, repeatLabel } from "@/campaigns/schedule";

const KIND_TONE = { lead_gen: "brand", payment: "warning", estimate: "info" } as const;

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</div>
      <div className="font-heading text-lg font-bold tabular-nums text-[var(--text-primary)]">{value}</div>
    </div>
  );
}

export default function CampaignCard({
  campaign: c, canManage, onOpen, onEdit, onStatus,
}: {
  campaign: CampaignView;
  canManage: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onStatus: (status: "active" | "paused" | "ended") => void;
}) {
  const k = c.kpis;
  const agentCount = c.agents.length;
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button type="button" onClick={onOpen} className="min-w-0 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-heading text-base font-semibold text-[var(--text-primary)]">{c.name}</span>
            <Badge tone={KIND_TONE[c.kind]}>{c.kindLabel}</Badge>
            <Badge tone="neutral">{c.region}</Badge>
            {c.liveNow && <Badge tone="success" dot>Live now</Badge>}
            {c.status === "paused" && <Badge tone="warning">Paused</Badge>}
            {c.status === "ended" && <Badge tone="neutral">Ended</Badge>}
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {c.windowStart}–{c.windowEnd} IST · {repeatLabel(c)} · from {c.startDate}{c.endDate ? ` to ${c.endDate}` : ""}
            {" · "}{agentCount ? `${agentCount} agent${agentCount === 1 ? "" : "s"}` : "all region agents"}
            {c.kind === "lead_gen" && ` · ${c.dailyQuota}/agent/run · ${c.strategy === "route" ? "field route order" : "highest business value first"}`}
            {c.kind === "lead_gen" && c.clientTypes.length > 0 && ` · ${c.clientTypes.join(", ")}`}
          </p>
          {c.status === "active" && !c.liveNow && (
            <p className="mt-0.5 text-xs text-[var(--text-tertiary)]">Next window: {fmtRun(c.nextRun)}</p>
          )}
        </button>
        {canManage && c.status !== "ended" && (
          <div className="flex shrink-0 gap-1.5">
            <Button size="sm" variant="ghost" onClick={onEdit}>Edit</Button>
            {c.status === "active"
              ? <Button size="sm" variant="secondary" onClick={() => onStatus("paused")}>Pause</Button>
              : <Button size="sm" variant="secondary" onClick={() => onStatus("active")}>Resume</Button>}
            <Button size="sm" variant="danger" onClick={() => onStatus("ended")}>End</Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        <Stat label="Queued" value={k.queued} hint="Clients placed on phones by this campaign" />
        <Stat label="Waiting" value={k.pending} hint="Still to be dialled (incl. retries and callbacks)" />
        <Stat label="Calls" value={k.calls} />
        <Stat label="Connected" value={`${k.connected} · ${pct(k.connected, k.calls)}`} />
        <Stat label="Disconnects" value={k.disconnects} hint={`Not-connected calls; a client leaves after ${c.maxDisconnects}`} />
        <Stat label="Dropped" value={k.dropped} hint={`Hit the ${c.maxDisconnects}-disconnect limit`} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span>
          Talk time {fmtTalk(k.talkSec)} · callbacks {k.callbacks} · last run {k.lastRunDay ?? "—"}
          {c.kind === "lead_gen" && k.listSize > 0 && ` · cycle ${c.cycle}: ${k.covered}/${k.listSize} clients (${pct(k.covered, k.listSize)})`}
        </span>
        <button type="button" onClick={onOpen} className="font-semibold text-[var(--color-brand-indigo)] hover:underline">
          Details →
        </button>
      </div>
    </Card>
  );
}
