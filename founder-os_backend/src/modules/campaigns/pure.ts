// ── Dialer campaigns: pure rules (sync-only; guard `dialer-campaigns`) ──────
// mirror: founder-os_frontend/src/campaigns/schedule.ts (isRunDay, inWindow,
// nextRun — the board's "live now / next run" labels). Change together.
import {
  CAMPAIGN_KINDS, CampaignError,
  type Campaign, type CampaignKind, type CampaignStatus, type LeadStrategy, type RepeatKind,
} from './types';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REGION = /^R[1-4]$/;
const IST_MS = 5.5 * 3600_000;
const DAY_MS = 86_400_000;

export const QUOTA_MAX = 500;
export const DISCONNECT_MAX = 10;
export const CAMPAIGN_BATCH_PREFIX = 'camp:';

/** IST calendar day (YYYY-MM-DD) of an instant. */
export function istDayOf(at: Date | string | number): string {
  const ms = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
  return new Date(ms + IST_MS).toISOString().slice(0, 10);
}

/** IST minute of day (0–1439). */
export function istMinute(at: Date | string | number): number {
  const ms = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
  const d = new Date(ms + IST_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const dayNumber = (day: string): number => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** 0 = Sunday … 6 = Saturday for an IST day string. */
export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** Does the campaign run on this IST day (status ignored)? */
export function isRunDay(c: Pick<Campaign, 'repeatKind' | 'repeatEvery' | 'weekdays' | 'startDate' | 'endDate'>, day: string): boolean {
  if (!DAY.test(day) || day < c.startDate) return false;
  if (c.endDate && day > c.endDate) return false;
  if (c.repeatKind === 'weekdays') return c.weekdays.includes(weekdayOf(day));
  const every = c.repeatKind === 'every_n' ? Math.max(1, c.repeatEvery) : 1;
  return (dayNumber(day) - dayNumber(c.startDate)) % every === 0;
}

/** Is the campaign's IST window open at `at` (half-open [start, end))? */
export function inWindow(c: Pick<Campaign, 'windowStart' | 'windowEnd'>, at: Date | string | number): boolean {
  const now = istMinute(at);
  return now >= toMin(c.windowStart) && now < toMin(c.windowEnd);
}

/** Active, a run day, and inside the window. */
export function isLive(c: Campaign, at: Date | string | number = Date.now()): boolean {
  return c.status === 'active' && isRunDay(c, istDayOf(at)) && inWindow(c, at);
}

/** The next window start (ISO) at or after `at`, within 60 days; null when none. */
export function nextRun(c: Campaign, at: Date | string | number = Date.now()): string | null {
  if (c.status !== 'active') return null;
  const ms = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
  const today = istDayOf(ms);
  for (let i = 0; i <= 60; i++) {
    const day = new Date(Date.parse(`${today}T00:00:00Z`) + i * DAY_MS).toISOString().slice(0, 10);
    if (!isRunDay(c, day)) continue;
    const startMs = Date.parse(`${day}T00:00:00Z`) - IST_MS + toMin(c.windowStart) * 60_000;
    const endMs = Date.parse(`${day}T00:00:00Z`) - IST_MS + toMin(c.windowEnd) * 60_000;
    if (endMs <= ms) continue;
    return new Date(Math.max(startMs, ms)).toISOString();
  }
  return null;
}

/**
 * Two campaigns that could put the same phone in two windows at once. Being
 * conservative is deliberate: same agent + overlapping dates + overlapping
 * clock window is refused even if the repeat days might never coincide —
 * the sales head shifts a window rather than guessing which campaign wins.
 */
export function schedulesCollide(a: Campaign, b: Campaign, agentsA: string[], agentsB: string[]): boolean {
  if (a.id === b.id || a.status === 'ended' || b.status === 'ended') return false;
  if (!agentsA.some((x) => agentsB.includes(x))) return false;
  const aEnd = a.endDate ?? '9999-12-31';
  const bEnd = b.endDate ?? '9999-12-31';
  if (a.startDate > bEnd || b.startDate > aEnd) return false;
  return toMin(a.windowStart) < toMin(b.windowEnd) && toMin(b.windowStart) < toMin(a.windowEnd);
}

/** Stable agent pick for a phone number — a re-run never moves a client. */
export function agentForNumber(mobile: string, agents: string[]): string {
  const key = String(mobile ?? '').replace(/\D/g, '').slice(-10);
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return agents[h % agents.length];
}

export function campaignBatchId(id: string, cycle: number, day: string): string {
  return `${CAMPAIGN_BATCH_PREFIX}${id}:${cycle}:${day}`;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function list(raw: unknown, max: number, item: (v: unknown) => string): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(item).filter(Boolean))].slice(0, max);
}

/** Validate a create/edit body (throws CampaignError naming the field). */
export function normalizeCampaign(raw: any, base: Partial<Campaign> = {}): Omit<Campaign, 'id' | 'cycle' | 'createdBy' | 'createdByName' | 'updatedByName' | 'createdAt' | 'updatedAt'> {
  const pick = <T>(key: keyof Campaign, fallback: T): any => (raw?.[key] !== undefined ? raw[key] : (base as any)[key] ?? fallback);
  const name = String(pick('name', '')).trim().slice(0, 80);
  if (name.length < 3) throw new CampaignError('Give the campaign a name (3+ characters)');
  const kind = String(pick('kind', '')) as CampaignKind;
  if (!CAMPAIGN_KINDS.includes(kind)) throw new CampaignError('Pick a campaign type');
  const region = String(pick('region', '')).trim().toUpperCase();
  if (!REGION.test(region)) throw new CampaignError('Pick a region (R1–R4)');
  const windowStart = String(pick('windowStart', '')).trim();
  const windowEnd = String(pick('windowEnd', '')).trim();
  if (!HHMM.test(windowStart) || !HHMM.test(windowEnd)) throw new CampaignError('Calling window times must be HH:MM (IST)');
  if (windowStart >= windowEnd) throw new CampaignError('Calling window must end after it starts');
  const repeatKind = String(pick('repeatKind', 'daily')) as RepeatKind;
  if (!['daily', 'every_n', 'weekdays'].includes(repeatKind)) throw new CampaignError('Pick how the campaign repeats');
  const weekdays = (Array.isArray(pick('weekdays', [])) ? pick('weekdays', []) : [])
    .map((d: unknown) => Math.round(Number(d))).filter((d: number) => d >= 0 && d <= 6);
  const uniqueDays = [...new Set<number>(weekdays)].sort();
  if (repeatKind === 'weekdays' && uniqueDays.length === 0) throw new CampaignError('Pick at least one weekday');
  const startDate = String(pick('startDate', '')).trim();
  if (!DAY.test(startDate)) throw new CampaignError('Start date is required (YYYY-MM-DD)');
  const endRaw = pick('endDate', null);
  const endDate = endRaw ? String(endRaw).trim() : null;
  if (endDate && (!DAY.test(endDate) || endDate < startDate)) throw new CampaignError('End date must be on or after the start date');
  const status = String(pick('status', 'active')) as CampaignStatus;
  if (!['active', 'paused', 'ended'].includes(status)) throw new CampaignError('Unknown status');
  const strategy = String(pick('strategy', 'route')) as LeadStrategy;
  if (!['route', 'value'].includes(strategy)) throw new CampaignError('Pick a calling order');
  return {
    name, kind, status, region,
    agents: list(pick('agents', []), 50, (v) => String(v ?? '').trim().slice(0, 64)),
    clientTypes: kind === 'lead_gen' ? list(pick('clientTypes', []), 20, (v) => String(v ?? '').trim().slice(0, 60)) : [],
    strategy: kind === 'lead_gen' ? strategy : 'route',
    dailyQuota: kind === 'lead_gen' ? clampInt(pick('dailyQuota', 50), 1, QUOTA_MAX, 50) : 0,
    maxDisconnects: clampInt(pick('maxDisconnects', 3), 1, DISCONNECT_MAX, 3),
    windowStart, windowEnd, repeatKind,
    repeatEvery: repeatKind === 'every_n' ? clampInt(pick('repeatEvery', 2), 2, 30, 2) : 1,
    weekdays: repeatKind === 'weekdays' ? uniqueDays : [],
    startDate, endDate,
  };
}

/** Human summary of the repeat rule ("Every 2 days", "Mon, Wed, Fri"). */
export function repeatLabel(c: Pick<Campaign, 'repeatKind' | 'repeatEvery' | 'weekdays'>): string {
  if (c.repeatKind === 'daily') return 'Daily';
  if (c.repeatKind === 'every_n') return c.repeatEvery === 2 ? 'Alternate days' : `Every ${c.repeatEvery} days`;
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return c.weekdays.map((d) => names[d]).join(', ');
}
