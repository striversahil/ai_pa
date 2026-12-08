// ── Dialer campaigns: shapes (2026-12-08) ───────────────────────────────────
// A campaign is a timed, repeating calling plan for one region's agents.
// During its IST window every assigned phone dials ONLY that campaign's queue;
// outside every window the phones fall back to the manual-push queue.

export type CampaignKind = 'lead_gen' | 'payment' | 'estimate';
export type CampaignStatus = 'active' | 'paused' | 'ended';
/** daily · every N days (2 = alternate days) · chosen weekdays (0 = Sunday). */
export type RepeatKind = 'daily' | 'every_n' | 'weekdays';
/** Lead Generation order: field-route sequence, or highest business value first. */
export type LeadStrategy = 'route' | 'value';

export const CAMPAIGN_KINDS: CampaignKind[] = ['lead_gen', 'payment', 'estimate'];
export const KIND_LABEL: Record<CampaignKind, string> = {
  lead_gen: 'Lead Generation',
  payment: 'Payment Follow up',
  estimate: 'Estimate Follow up',
};
/** DialerQueue.purpose for each kind (the call log's Lead / Payment split reads it). */
export const KIND_PURPOSE: Record<CampaignKind, string> = { lead_gen: 'lead', payment: 'payment', estimate: 'estimate' };

export interface Campaign {
  id: string;
  name: string;
  kind: CampaignKind;
  status: CampaignStatus;
  region: string;
  /** Telecaller ids; empty = every telecaller seated in the region. */
  agents: string[];
  /** Lead Generation only: client type bases (empty = every type). */
  clientTypes: string[];
  strategy: LeadStrategy;
  /** Lead Generation only: new clients per agent per run. */
  dailyQuota: number;
  /** Not-connected tries before a client leaves the campaign. */
  maxDisconnects: number;
  windowStart: string;
  windowEnd: string;
  repeatKind: RepeatKind;
  repeatEvery: number;
  weekdays: number[];
  startDate: string;
  endDate: string | null;
  /** Lead Generation: how many times the whole list has been covered (+1). */
  cycle: number;
  createdBy: string;
  createdByName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignKpis {
  queued: number;
  pending: number;
  done: number;
  dropped: number;
  recalled: number;
  calls: number;
  connected: number;
  disconnects: number;
  callbacks: number;
  talkSec: number;
  /** Lead Generation: clients covered this cycle / clients in the list. */
  covered: number;
  listSize: number;
  lastRunDay: string | null;
}

export interface CampaignView extends Campaign {
  kindLabel: string;
  /** Is the window open right now (and today a run day)? */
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

export interface CampaignAccess {
  canView: boolean;
  /** Sales head / root: every region. */
  manageAll: boolean;
  /** Regions a team lead may manage (empty for managers — they manage all). */
  regions: string[];
  name: string;
  id: string;
}

export class CampaignError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
