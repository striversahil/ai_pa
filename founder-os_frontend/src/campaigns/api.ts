// campaigns/api.ts — Sales → Campaigns worker calls + shapes (Worker-only).
// mirror: founder-os_backend/src/modules/campaigns/types.ts (wire shapes).
import { useEffect, useState } from "react";
import { api } from "@/api/client";

export type CampaignKind = "lead_gen" | "payment" | "estimate";
export type CampaignStatus = "active" | "paused" | "ended";
export type RepeatKind = "daily" | "every_n" | "weekdays";
export type LeadStrategy = "route" | "value";

export const KIND_LABEL: Record<CampaignKind, string> = {
  lead_gen: "Lead Generation",
  payment: "Payment Follow up",
  estimate: "Estimate Follow up",
};

export interface Campaign {
  id: string;
  name: string;
  kind: CampaignKind;
  status: CampaignStatus;
  region: string;
  agents: string[];
  clientTypes: string[];
  strategy: LeadStrategy;
  dailyQuota: number;
  maxDisconnects: number;
  windowStart: string;
  windowEnd: string;
  repeatKind: RepeatKind;
  repeatEvery: number;
  weekdays: number[];
  startDate: string;
  endDate: string | null;
  cycle: number;
  createdByName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignKpis {
  queued: number; pending: number; done: number; dropped: number; recalled: number;
  calls: number; connected: number; disconnects: number; callbacks: number; talkSec: number;
  covered: number; listSize: number; lastRunDay: string | null;
}

export interface CampaignView extends Campaign {
  kindLabel: string;
  liveNow: boolean;
  nextRun: string | null;
  kpis: CampaignKpis;
  agentNames: Record<string, string>;
}

export interface CampaignDetail {
  campaign: CampaignView;
  byAgent: Array<{ telecallerId: string; name: string; queued: number; pending: number; calls: number; connected: number; disconnects: number; talkSec: number }>;
  byDay: Array<{ day: string; queued: number; calls: number; connected: number; disconnects: number }>;
  byDisposition: Array<{ disposition: string; label: string; calls: number; connected: boolean }>;
  runs: Array<{ day: string; cycle: number; queued: number; note: string; createdAt: string }>;
}

export interface CampaignAccess { canView: boolean; manageAll: boolean; regions: string[]; name: string; id: string }
export type CallerRole = "telecaller" | "team_lead" | "sales_head";
export interface CampaignOptions { agents: Record<string, Array<{ id: string; name: string; role: CallerRole }>>; clientTypes: string[] }
export type CampaignDraft = Omit<Campaign, "id" | "cycle" | "createdByName" | "updatedByName" | "createdAt" | "updatedAt">;

export const fetchCampaigns = () => api.get<{ campaigns: CampaignView[]; access: CampaignAccess }>("/campaigns");
export const fetchCampaign = (id: string) => api.get<CampaignDetail>(`/campaigns/${encodeURIComponent(id)}`);
export const fetchCampaignOptions = () => api.get<CampaignOptions>("/campaigns/options");
export const createCampaign = (body: CampaignDraft) => api.post<{ campaign: Campaign }>("/campaigns", body);
export const updateCampaign = (id: string, body: Partial<CampaignDraft>) => api.patch<{ campaign: Campaign }>(`/campaigns/${encodeURIComponent(id)}`, body);
export const setCampaignStatus = (id: string, status: CampaignStatus) => api.post<{ campaign: Campaign }>(`/campaigns/${encodeURIComponent(id)}/status`, { status });
export const rerunCampaign = (id: string) => api.post<{ ok: true }>(`/campaigns/${encodeURIComponent(id)}/rerun`);

/** Team leads are roster rows, not a scope: the worker answers who may open the tab. */
export function useCampaignAccess(enabled: boolean): CampaignAccess | null {
  const [access, setAccess] = useState<CampaignAccess | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.get<CampaignAccess>("/campaigns/access").then((a) => alive && setAccess(a)).catch(() => alive && setAccess(null));
    return () => { alive = false; };
  }, [enabled]);
  return access;
}
