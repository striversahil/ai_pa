/**
 * Debtors Tracker — region-map persistence (D1 only).
 *
 * Reads the Sales Customer Master once per call (listAllCustomers is keyset-
 * paged 500 at a time), plans batched statements for the debtors contact
 * rows and never touches a `regionSource='manual'` row unless asked.
 */
import { prisma } from '../../../shared/prisma';
import { getD1Database } from '../../../shared/prisma-d1';
import { listAllCustomers } from '../../../modules/master-data/store';
import { runStatements } from '../batch-write';
import type { SqlStatement } from '../batch-write';
import { paymentCustomerUpdate } from '../imports-parts/plan';
import { buildRegionIndex } from './pure';
import type {
  MasterRegionRow, RegionCandidate, RegionIndex, RegionMapCounts, RegionMatch, RegionMatchKind,
  RegionReviewRow, RegionSource,
} from './types';

/** Parse a JSON column that may already be an array (shim returns parsed). */
function arr(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x ?? '')).filter(Boolean);
  try {
    const parsed = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(parsed) ? parsed.map((x) => String(x ?? '')).filter(Boolean) : [];
  } catch { return []; }
}

export async function loadMasterRegionIndex(): Promise<RegionIndex> {
  const rows: any[] = await listAllCustomers();
  const master: MasterRegionRow[] = (rows ?? []).map((r) => ({
    id: String(r?.id ?? ''),
    companyName: String(r?.companyName ?? ''),
    displayName: String(r?.displayName ?? ''),
    region: String(r?.region ?? ''),
    zone: String(r?.zone ?? ''),
    state: String(r?.state ?? ''),
    city: String(r?.district ?? ''),
    phones: arr(r?.phonesJson),
    emails: arr(r?.emailsJson),
  })).filter((r) => r.id && (r.displayName || r.companyName));
  return buildRegionIndex(master);
}

export interface DebtorRegionRow {
  customerKey: string;
  customerName: string;
  phone: string;
  email: string;
  region: string;
  regionSource: RegionSource;
  regionMatchKind: RegionMatchKind | '';
  regionScore: number;
  masterCustomerId: string;
  masterName: string;
  regionCandidatesJson: string;
}

/**
 * Live Customer Master region for debtor rows whose region is master-sourced
 * (`regionSource='master'` and a linked master id). The dashboard reads this
 * map instead of the stored snapshot so a Customer Master region change
 * (district/catalog edit) flows through without a debtors remap. Manual and
 * sheet rows are never overridden here.
 */
export async function loadLiveMasterRegions(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const db = getD1Database();
  if (!db) return out;
  try {
    const res = await db.prepare(
      `SELECT p.customerKey AS customerKey, c.region AS region
         FROM "PaymentCustomer" p
         JOIN "core_customer" c ON c.id = p.masterCustomerId
        WHERE p.regionSource = 'master'
          AND TRIM(COALESCE(p.masterCustomerId, '')) <> ''
          AND COALESCE(c.status, '') <> 'DELETED'`,
    ).all();
    for (const r of ((res?.results ?? []) as any[])) {
      const key = String(r?.customerKey ?? '');
      if (!key) continue;
      const region = String(r?.region ?? '').trim().toUpperCase();
      out.set(key, /^(R1|R2|R3|R4)$/.test(region) ? region : '');
    }
  } catch { /* fall back to stored snapshot */ }
  return out;
}

export async function loadDebtorRegionRows(): Promise<DebtorRegionRow[]> {
  const rows: any[] = await prisma.paymentCustomer.findMany({}) as any[];
  return (rows ?? []).map((r) => ({
    customerKey: String(r?.customerKey ?? ''),
    customerName: String(r?.customerName ?? ''),
    phone: String(r?.phone ?? ''),
    email: String(r?.email ?? ''),
    region: String(r?.region ?? ''),
    regionSource: (String(r?.regionSource ?? '') as RegionSource),
    regionMatchKind: (String(r?.regionMatchKind ?? '') as RegionMatchKind | ''),
    regionScore: Number(r?.regionScore ?? 0) || 0,
    masterCustomerId: String(r?.masterCustomerId ?? ''),
    masterName: String(r?.masterName ?? ''),
    regionCandidatesJson: String(r?.regionCandidatesJson ?? '[]'),
  }));
}

/** Kinds that may overwrite a stored region. */
export function isConfidentKind(kind: string): boolean {
  return kind === 'exact' || kind === 'stripped' || kind === 'compact'
    || kind === 'phone' || kind === 'email' || kind === 'fuzzy';
}

export interface ResolutionFields {
  region: string;
  regionSource: RegionSource;
  regionMatchKind: RegionMatchKind;
  regionScore: number;
  masterCustomerId: string;
  masterName: string;
  regionCandidatesJson: string;
  regionMatchedAt: string;
}

/**
 * Turn a resolution into the columns stored on `PaymentCustomer`.
 * A confident hit always wins (the Sales book is the authority); a
 * suggestion/ambiguous/unmatched row keeps whatever region it already had
 * (including a sheet value) so nothing is ever guessed away.
 */
export function resolutionFields(row: { region?: string; regionSource?: RegionSource }, match: RegionMatch, now = new Date().toISOString()): ResolutionFields {
  const currentRegion = String(row.region ?? '').trim().toUpperCase();
  const currentSource = (row.regionSource ?? '') as RegionSource;
  const confident = isConfidentKind(match.kind);
  const international = match.kind === 'international';
  const keep = !confident && !international;
  const region = keep ? currentRegion : (international ? '' : match.region);
  let regionSource: RegionSource = keep
    ? (currentSource || (currentRegion ? 'sheet' : ''))
    : 'master';
  if (keep && regionSource === 'master' && !region) regionSource = '';
  const candidates = keep ? match.candidates : [];
  return {
    region,
    regionSource,
    regionMatchKind: match.kind,
    regionScore: Math.round(Number(match.score) * 100) / 100,
    masterCustomerId: confident || international ? match.masterCustomerId : (match.candidates[0]?.id ?? ''),
    masterName: String(match.masterName ?? '').slice(0, 200),
    regionCandidatesJson: candidates.length ? JSON.stringify(candidates.slice(0, 3)) : '[]',
    regionMatchedAt: now,
  };
}

/** Unchanged provenance? Then a re-paste writes nothing for this row. */
export function resolutionChanged(row: DebtorRegionRow, fields: ResolutionFields): boolean {
  return row.region !== fields.region
    || row.regionSource !== fields.regionSource
    || row.regionMatchKind !== fields.regionMatchKind
    || row.masterCustomerId !== fields.masterCustomerId
    || row.regionCandidatesJson !== fields.regionCandidatesJson
    || Math.abs(row.regionScore - fields.regionScore) > 0.005;
}

/** Mirror a region onto every invoice line of the customer (same rule as
 *  updateCustomerContact). Batched — one statement, never a read. */
export function regionMirrorStatements(customerName: string, region: string, at = new Date()): SqlStatement[] {
  if (!customerName) return [];
  return [{
    sql: 'UPDATE "DebtorInvoice" SET "region" = ?, "updatedAt" = ? WHERE "customerName" = ?',
    params: [region, at, customerName],
  }];
}

export interface PlannedResolution {
  patch: Record<string, unknown>;
  statements: SqlStatement[];
  fields: ResolutionFields;
  regionChanged: boolean;
}

/** Plan the batched writes for one resolved row. */
export function planRegionResolution(row: DebtorRegionRow, match: RegionMatch, opts: { includeManual?: boolean } = {}): PlannedResolution | null {
  if (!opts.includeManual && row.regionSource === 'manual') return null;
  const fields = resolutionFields(row, match);
  if (!resolutionChanged(row, fields)) return null;
  const patch: Record<string, unknown> = { ...fields, updatedAt: new Date() };
  const statements: SqlStatement[] = [paymentCustomerUpdate(row.customerKey, patch)];
  const regionChanged = fields.region !== row.region;
  // Mirror even when the contact row already agrees: the invoice lines of the
  // same paste may carry the sheet's region (or none) and must converge too.
  if (fields.region || regionChanged) {
    statements.push(...regionMirrorStatements(row.customerName, fields.region));
  }
  return { patch, statements, fields, regionChanged };
}

export function reviewRow(row: DebtorRegionRow): RegionReviewRow {
  let candidates: RegionCandidate[] = [];
  try {
    const parsed = JSON.parse(row.regionCandidatesJson || '[]');
    if (Array.isArray(parsed)) candidates = parsed as RegionCandidate[];
  } catch { /* corrupt JSON = no candidates */ }
  return { ...row, candidates };
}

const KIND_RANK: Record<string, number> = {
  suggested: 0, ambiguous: 1, unmatched: 2, international: 3,
};

/** Server-paged review list: only rows a human may want to confirm. */
export async function listRegionReview(opts: {
  page?: number; limit?: number; q?: string; status?: string;
} = {}): Promise<{ rows: RegionReviewRow[]; total: number; totalPages: number; page: number; limit: number }> {
  const page = Math.max(1, Math.trunc(Number(opts.page) || 1));
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(opts.limit) || 50)));
  const q = String(opts.q ?? '').trim().toLowerCase();
  const status = String(opts.status ?? 'needs_review');
  const all = (await loadDebtorRegionRows()).map(reviewRow);
  const filtered = all.filter((r) => {
    if (status === 'needs_review') {
      if (!['suggested', 'ambiguous', 'unmatched'].includes(r.regionMatchKind)) return false;
    } else if (status === 'international') {
      if (r.regionMatchKind !== 'international') return false;
    } else if (status === 'mapped') {
      if (r.regionMatchKind !== 'exact' && r.regionMatchKind !== 'stripped' && r.regionMatchKind !== 'compact'
        && r.regionMatchKind !== 'phone' && r.regionMatchKind !== 'email' && r.regionMatchKind !== 'fuzzy') return false;
    }
    if (!q) return true;
    return [r.customerName, r.masterName, r.phone, r.email].some((v) => v.toLowerCase().includes(q));
  });
  filtered.sort((a, b) => {
    const ra = KIND_RANK[a.regionMatchKind] ?? 9;
    const rb = KIND_RANK[b.regionMatchKind] ?? 9;
    if (ra !== rb) return ra - rb;
    if (b.regionScore !== a.regionScore) return b.regionScore - a.regionScore;
    return a.customerName.localeCompare(b.customerName);
  });
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (Math.min(page, totalPages) - 1) * limit;
  return { rows: filtered.slice(start, start + limit), total, totalPages, page: Math.min(page, totalPages), limit };
}

export async function regionMapCounts(): Promise<RegionMapCounts> {
  const rows = await loadDebtorRegionRows();
  const counts: RegionMapCounts = {
    total: rows.length, mapped: 0, suggested: 0, ambiguous: 0, unmatched: 0,
    international: 0, manual: 0, sheet: 0, blank: 0, byRegion: {},
  };
  for (const row of rows) {
    switch (row.regionMatchKind) {
      case 'suggested': counts.suggested++; break;
      case 'ambiguous': counts.ambiguous++; break;
      case 'unmatched': counts.unmatched++; break;
      case 'international': counts.international++; break;
      case 'exact': case 'stripped': case 'compact': case 'phone': case 'email': case 'fuzzy':
        counts.mapped++; break;
      default: break;
    }
    if (row.regionSource === 'manual') counts.manual++;
    if (row.regionSource === 'sheet') counts.sheet++;
    if (!row.region) counts.blank++;
    if (row.region) counts.byRegion[row.region] = (counts.byRegion[row.region] ?? 0) + 1;
  }
  return counts;
}

export { runStatements };
export type { SqlStatement };
