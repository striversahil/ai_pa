// dm-leads/attribution-pure.ts — campaign attribution shapes + selection rules.
// Sync-only: phone/email normalisation, send-time checks, primary campaign
// choice. I/O lives in attribution-store.ts / attribution.ts.

export type AttributionKind = 'whatsapp' | 'meta' | 'email' | 'none';
export type AttributionMatchKind = Exclude<AttributionKind, 'none'>;

export interface LeadAttributionMatch {
  kind: AttributionMatchKind;
  channelLabel: string;
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  templateName: string;
  subject: string;
  sentAt: string;
  matchedBy: string;
  details?: Record<string, string>;
}

export interface LeadAttribution {
  kind: AttributionKind;
  primary: LeadAttributionMatch | null;
  matches: LeadAttributionMatch[];
  resolvedAt: string;
}

const clean = (v: unknown, max = 300): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Digits-only phone identity: last 10 digits so +91 / 91 / local spellings match. */
export function phoneKey(value: unknown): string {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function normalizeEmail(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

/** Parse ISO / SQLite UTC timestamps to epoch ms (NaN when unreadable). */
export function parseAttributionTime(value: unknown): number {
  const raw = String(value ?? '').trim();
  if (!raw) return NaN;
  let s = raw;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) s = s.replace(' ', 'T') + 'Z';
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += 'Z';
  return Date.parse(s);
}

/** A campaign must have been sent before the lead arrived (small clock slack). */
export function isSentBeforeLead(sentAt: unknown, leadAt: unknown, toleranceMs = 5 * 60_000): boolean {
  const sent = parseAttributionTime(sentAt);
  if (!Number.isFinite(sent)) return false;
  const lead = parseAttributionTime(leadAt);
  if (!Number.isFinite(lead)) return true;
  return sent <= lead + toleranceMs;
}

export function normalizeMatch(input: Partial<LeadAttributionMatch>): LeadAttributionMatch | null {
  const kind = input.kind;
  if (kind !== 'whatsapp' && kind !== 'meta' && kind !== 'email') return null;
  const match: LeadAttributionMatch = {
    kind,
    channelLabel: clean(input.channelLabel, 60) || (kind === 'whatsapp' ? 'WhatsApp' : kind === 'meta' ? 'Meta Ads' : 'Email'),
    campaignId: clean(input.campaignId, 160),
    campaignName: clean(input.campaignName, 240),
    adId: clean(input.adId, 160),
    adName: clean(input.adName, 240),
    templateName: clean(input.templateName, 240),
    subject: clean(input.subject, 300),
    sentAt: clean(input.sentAt, 60),
    matchedBy: clean(input.matchedBy, 80),
    ...(input.details && Object.keys(input.details).length ? { details: input.details } : {}),
  };
  if (!match.campaignId && !match.campaignName && !match.adId && !match.adName && !match.subject) return null;
  return match;
}

function dedupeKey(m: LeadAttributionMatch): string {
  return [m.kind, m.campaignId, m.campaignName, m.adId, m.adName, m.sentAt].join('|').toLowerCase();
}

function priority(m: LeadAttributionMatch, leadChannel: string): number {
  const channel = String(leadChannel ?? '').toLowerCase();
  if (m.kind === 'meta' && ['ctwa_referral', 'meta_lead_form', 'landing_form'].includes(m.matchedBy)) return 100;
  if (m.kind === 'whatsapp' && /whatsapp/.test(channel)) return 80;
  if (m.kind === 'email' && /email|gmail/.test(channel)) return 80;
  if (m.kind === 'meta') return 70;
  if (m.kind === 'whatsapp') return 50;
  return 40;
}

/** Latest matching campaign is primary; explicit Meta referrals outrank
 *  channel campaigns, then channel-specific campaigns outrank the rest. */
export function selectPrimaryAttribution(
  matches: LeadAttributionMatch[],
  leadChannel = '',
): { primary: LeadAttributionMatch | null; matches: LeadAttributionMatch[] } {
  const seen = new Set<string>();
  const cleanMatches: LeadAttributionMatch[] = [];
  for (const raw of matches) {
    const m = normalizeMatch(raw);
    if (!m) continue;
    const key = dedupeKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    cleanMatches.push(m);
  }
  cleanMatches.sort((a, b) => {
    const pa = priority(a, leadChannel);
    const pb = priority(b, leadChannel);
    if (pa !== pb) return pb - pa;
    const ta = parseAttributionTime(a.sentAt);
    const tb = parseAttributionTime(b.sentAt);
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });
  return { primary: cleanMatches[0] ?? null, matches: cleanMatches };
}

export function snapshotFromMatches(
  matches: LeadAttributionMatch[],
  leadChannel: string,
  resolvedAt = new Date().toISOString(),
): LeadAttribution {
  const selected = selectPrimaryAttribution(matches, leadChannel);
  return {
    kind: selected.primary?.kind ?? 'none',
    primary: selected.primary,
    matches: selected.matches,
    resolvedAt: clean(resolvedAt, 60),
  };
}

export function emptyAttribution(resolvedAt = ''): LeadAttribution {
  return { kind: 'none', primary: null, matches: [], resolvedAt: clean(resolvedAt, 60) };
}
