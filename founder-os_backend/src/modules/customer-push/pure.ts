// pure.ts — request validation for the Customer push (no I/O).
import type { Distribution } from './types';

/** Domain failure with an HTTP status the route can pass through. */
export class PushError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'PushError';
    this.status = status;
  }
}

export const REGIONS = ['R1', 'R2', 'R3', 'R4'] as const;

/**
 * The transformed customer book carries the Zoho `zone`, never a region code:
 * R1 = North, R2 = Central, R3 = East, R4 = West & South. A push still picks
 * a region (its agents live there), so every book query is scoped by the zone
 * that region owns. Rows imported before the transformed extract, or edited by
 * hand, keep working through their stored `region` fallback.
 */
export const ZONE_BY_REGION: Record<(typeof REGIONS)[number], string> = {
  R1: 'North',
  R2: 'Central',
  R3: 'East',
  R4: 'West & South',
};

export function normalizeRegion(raw: unknown): string {
  const value = String(raw ?? '').trim().toUpperCase();
  if (!REGIONS.includes(value as any)) throw new PushError('region must be one of R1, R2, R3, R4');
  return value;
}

/** Zone label a region's book lives under (the tab code is normalized first). */
export function zoneForRegion(region: unknown): string {
  const code = String(region ?? '').trim().toUpperCase();
  return ZONE_BY_REGION[code as keyof typeof ZONE_BY_REGION] ?? '';
}

/**
 * Inverse of zoneForRegion: the R1–R4 region a Zoho zone belongs to.
 * '' for any zone outside the four (International included) — there is no
 * region code to inherit there, so callers must keep the row unmapped rather
 * than invent one. Mirror: integrations/ingestion zone handling.
 */
export function regionForZone(zone: unknown): string {
  const value = String(zone ?? '').trim().toLowerCase();
  if (!value) return '';
  for (const [code, label] of Object.entries(ZONE_BY_REGION)) {
    if (label.toLowerCase() === value) return code;
  }
  return '';
}

export function normalizeState(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) throw new PushError('state is required');
  return value.slice(0, 120);
}

export function normalizeDistrict(raw: unknown): string {
  return String(raw ?? '').trim().slice(0, 120);
}

/** '' = all types; otherwise one customerTypeBase family. */
export function normalizeClientType(raw: unknown): string {
  return String(raw ?? '').trim().slice(0, 120);
}

export function normalizeDistribution(raw: unknown): Distribution {
  return String(raw ?? '').trim() === 'single' ? 'single' : 'split';
}

export function normalizeAgentKey(raw: unknown): string {
  return String(raw ?? '').trim().slice(0, 120);
}

/** `cp_<base36 time><random>` — sortable enough for a ledger id. */
export function newId(prefix = 'cp'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}
