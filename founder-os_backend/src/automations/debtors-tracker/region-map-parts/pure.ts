/**
 * Debtors Tracker — client → R1–R4 region resolution (pure: no I/O).
 *
 * Mirrors the enquiry matcher's evidence ladder (exact key first, then token
 * overlap, mirror: automations/telecalling/client-segments-parts/pure.ts) but
 * adds the two things the debtors master needs:
 *
 *  1. the Customer Master's stored `region` (district/state → SalesRegion
 *     catalog) IS the region source; a blank region stays Unmapped (legacy
 *     Zoho `zone` is never used as a fallback).
 *  2. parenthesised unit/branch qualifiers ("(DL) New Delhi",
 *     "-CHHATTISGARH") are KEPT as tokens instead of stripped, so a company
 *     with rows in several regions is disambiguated by its location hint
 *     rather than silently taking the first row.
 *
 * A region is only auto-applied when every candidate in the score window
 * agrees on ONE region. Disagreement is never guessed: it becomes a
 * suggestion/ambiguous row a human confirms.
 */
import { normalizeClientKey, tokensOf } from '../../telecalling/client-segments-parts/pure';
import type {
  MasterRegionRow, RegionCandidate, RegionClientInput, RegionIndex, RegionMatch, RegionMatchKind,
} from './types';
import { dice, matchTokens, normalizeMatchName, phoneDigits, tokenScore, trigramsOf } from './text';

/** Two-letter state codes used inside client names + their full spelling. */
const STATE_ALIAS: Record<string, string[]> = {
  DL: ['DELHI'], ND: ['DELHI'], RJ: ['RAJASTHAN'], GJ: ['GUJARAT'],
  MH: ['MAHARASHTRA'], UP: ['UTTAR', 'PRADESH'], WB: ['WEST', 'BENGAL'],
  HR: ['HARYANA'], KA: ['KARNATAKA'], TN: ['TAMIL', 'NADU'],
  TS: ['TELANGANA'], AP: ['ANDHRA', 'PRADESH'], MP: ['MADHYA', 'PRADESH'],
  CG: ['CHHATTISGARH'], BR: ['BIHAR'], AS: ['ASSAM'], OD: ['ODISHA'],
  PB: ['PUNJAB'], UK: ['UTTARAKHAND'], HP: ['HIMACHAL', 'PRADESH'],
  JK: ['JAMMU', 'KASHMIR'], CH: ['CHANDIGARH'],
};

/** Common city spellings clients write in brackets. */
const CITY_ALIAS: Record<string, string[]> = {
  HYD: ['HYDERABAD', 'TELANGANA'],
  BOMBAY: ['MUMBAI', 'MAHARASHTRA'],
  BARODA: ['VADODARA', 'GUJARAT'],
  BLBGRH: ['BULANDSHAHR', 'UTTAR', 'PRADESH'],
  BLR: ['BANGALORE', 'KARNATAKA'],
  VIJAYWADA: ['VIJAYAWADA', 'ANDHRA', 'PRADESH'],
};

/** Score weights + acceptance bars, shared by the remap and the import path. */
export const REGION_MATCH = {
  tokenWeight: 0.45,
  trigramWeight: 0.55,
  locationBonus: 0.1,
  /** Auto-apply a fuzzy region at/above this score (needs a rare token or a
   *  location hit too, so a generic-name trigram near-miss never writes). */
  acceptScore: 0.75,
  /** Keep as a suggestion (never applied) between this and acceptScore. */
  suggestScore: 0.5,
  /** Candidates within this distance of the top form the region window. */
  window: 0.05,
  /** A token found in more rows than this is too generic to seed candidates. */
  maxTokenDf: 400,
  /** A token at/below this document frequency is a real identity signal. */
  rareDf: 40,
} as const;

function expandLocation(token: string): string[] {
  return [...(STATE_ALIAS[token] ?? []), ...(CITY_ALIAS[token] ?? [])];
}

/**
 * Phone/e-mail only decide a region when the NAME agrees too: a number can be
 * a shared accountant/dealer line or a group head-office, and a pure phone hit
 * mapped "Kissan Agro Foods" onto "Baba Farid RFM" on the live book. Name
 * agreement = a rare shared token, two shared tokens, a location hint, or one
 * normalized name containing the other.
 */
function nameAffinity(idx: RegionIndex, i: number, input: RegionClientInput): boolean {
  const toks = matchTokens(input.customerName);
  const other = idx.tokens[i] ?? [];
  const otherSet = new Set(other);
  let shared = 0;
  for (const t of new Set(toks)) {
    if (!otherSet.has(t)) continue;
    shared++;
    if ((idx.tokenDf.get(t) ?? 0) <= 200) return true;
  }
  if (shared >= 2) return true;
  if (toks.some((t) => t.length > 2 && (idx.locationTokens[i]?.has(t) ?? false))) return true;
  const a = normalizeMatchName(input.customerName).replace(/ /g, '');
  const b = [...new Set([...(idx.tokens[i] ?? [])])].length ? normalizeMatchName(String(idx.rows[i]?.companyName || idx.rows[i]?.displayName || '')).replace(/ /g, '') : '';
  if (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))) return true;
  return false;
}

/** Build every index the resolver reads. One pass over the master book. */
export function buildRegionIndex(rows: MasterRegionRow[]): RegionIndex {
  const idx: RegionIndex = {
    rows,
    regionOf: [],
    fullKey: new Map(),
    strippedKey: new Map(),
    compactKey: new Map(),
    phoneIdx: new Map(),
    emailIdx: new Map(),
    tokens: [],
    trigrams: [],
    tokenDf: new Map(),
    tokenPostings: new Map(),
    locationTokens: [],
  };
  const push = (map: Map<string, number[]>, key: string, i: number) => {
    if (!key) return;
    const list = map.get(key);
    if (!list) map.set(key, [i]);
    else if (!list.includes(i)) list.push(i);
  };

  rows.forEach((row, i) => {
    const full = normalizeMatchName(row.companyName || row.displayName);
    const company = normalizeMatchName(row.companyName);
    const display = normalizeMatchName(row.displayName);
    const region = String(row.region ?? '').trim().toUpperCase();
    // Customer Master's stored region is the sole authority (district/state →
    // SalesRegion catalog, founder decision 2026-12-17). Never fall back to the
    // legacy Zoho zone: blank means Unmapped.
    idx.regionOf.push(/^(R1|R2|R3|R4)$/.test(region) ? region : '');

    push(idx.fullKey, display, i);
    push(idx.fullKey, company, i);
    push(idx.strippedKey, normalizeClientKey(row.companyName || row.displayName), i);
    push(idx.strippedKey, normalizeClientKey(row.displayName), i);
    push(idx.compactKey, normalizeClientKey(row.companyName || row.displayName).replace(/ /g, ''), i);
    push(idx.compactKey, normalizeClientKey(row.displayName).replace(/ /g, ''), i);
    for (const phone of row.phones) push(idx.phoneIdx, phoneDigits(phone), i);
    for (const email of row.emails) push(idx.emailIdx, String(email ?? '').trim().toLowerCase(), i);

    const toks = [...new Set(matchTokens(full))];
    idx.tokens.push(toks);
    idx.trigrams.push(trigramsOf(full));
    for (const t of toks) {
      idx.tokenDf.set(t, (idx.tokenDf.get(t) ?? 0) + 1);
      const list = idx.tokenPostings.get(t);
      if (!list) idx.tokenPostings.set(t, [i]);
      else if (!list.includes(i)) list.push(i);
    }

    const loc = new Set<string>();
    for (const word of [...tokensOf(normalizeMatchName(row.state)), ...tokensOf(normalizeMatchName(row.city))]) {
      if (word.length < 3) continue;
      loc.add(word);
      for (const alias of expandLocation(word)) loc.add(alias);
    }
    for (const word of matchTokens(full)) for (const alias of expandLocation(word)) loc.add(alias);
    // Reverse aliases: the row's state/city word → its 2-letter code (DELHI → DL).
    for (const [code, labels] of Object.entries(STATE_ALIAS)) {
      if (labels.some((l) => loc.has(l))) loc.add(code);
    }
    idx.locationTokens.push(loc);
  });
  return idx;
}

function candidateOf(idx: RegionIndex, i: number, score: number): RegionCandidate {
  const row = idx.rows[i];
  return {
    id: String(row?.id ?? ''),
    name: String(row?.displayName || row?.companyName || ''),
    region: idx.regionOf[i] ?? '',
    zone: String(row?.zone ?? ''),
    score: Math.round(score * 100) / 100,
  };
}

/** Deterministic best row among ids: exact-name first, then lowest id. */
function pickBest(idx: RegionIndex, ids: number[], input: RegionClientInput): number {
  const full = normalizeMatchName(input.customerName);
  const sorted = [...ids].sort((a, b) => {
    const aName = idx.rows[a]?.companyName || idx.rows[a]?.displayName || '';
    const bName = idx.rows[b]?.companyName || idx.rows[b]?.displayName || '';
    const aExact = normalizeMatchName(aName) === full ? 0 : 1;
    const bExact = normalizeMatchName(bName) === full ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return String(idx.rows[a]?.id ?? '').localeCompare(String(idx.rows[b]?.id ?? ''));
  });
  return sorted[0] ?? -1;
}

function unanimous(idx: RegionIndex, ids: number[], kind: RegionMatchKind, input: RegionClientInput): RegionMatch | null {
  if (!ids.length) return null;
  const regions = [...new Set(ids.map((i) => idx.regionOf[i]).filter(Boolean))];
  if (regions.length !== 1) return null;
  const i = pickBest(idx, ids, input);
  if (i < 0) return null;
  const row = idx.rows[i];
  return {
    kind,
    region: regions[0] as string,
    masterCustomerId: String(row.id ?? ''),
    masterName: String(row.displayName || row.companyName || ''),
    score: 1,
    candidates: [],
  };
}

/** All ids are International rows (zone International) → no R1–R4 exists. */
function internationalOnly(idx: RegionIndex, ids: number[], input: RegionClientInput): RegionMatch | null {
  if (!ids.length) return null;
  if (ids.some((i) => idx.regionOf[i])) return null;
  const intl = ids.filter((i) => String(idx.rows[i]?.zone ?? '').trim() === 'International');
  if (!intl.length) return null;
  const i = pickBest(idx, intl, input);
  if (i < 0) return null;
  const row = idx.rows[i];
  return {
    kind: 'international',
    region: '',
    masterCustomerId: String(row.id ?? ''),
    masterName: String(row.displayName || row.companyName || ''),
    score: 1,
    candidates: [],
  };
}

function suggests(idx: RegionIndex, scored: Array<{ i: number; score: number }>): RegionCandidate[] {
  return scored.slice(0, 3).map((s) => candidateOf(idx, s.i, s.score));
}

/** Fuzzy pass: token-IDF + trigram + location hint, unanimous-region gate. */
function fuzzyMatch(input: RegionClientInput, idx: RegionIndex): RegionMatch {
  const full = normalizeMatchName(input.customerName);
  const toks = matchTokens(full);
  const tri = trigramsOf(full);
  const total = idx.rows.length;
  const pool = new Set<number>();
  for (const t of toks) {
    if ((idx.tokenDf.get(t) ?? 0) > REGION_MATCH.maxTokenDf) continue;
    for (const i of idx.tokenPostings.get(t) ?? []) pool.add(i);
  }

  const scored: Array<{ i: number; score: number; location: boolean; rare: boolean }> = [];
  const consider = (i: number) => {
    const rowToks = new Set(idx.tokens[i] ?? []);
    const location = toks.some((t) => t.length > 2 && (idx.locationTokens[i]?.has(t) ?? false));
    const rare = toks.some((t) => t.length > 2 && rowToks.has(t) && (idx.tokenDf.get(t) ?? 0) <= REGION_MATCH.rareDf);
    const score = REGION_MATCH.tokenWeight * tokenScore(toks, idx.tokens[i] ?? [], idx.tokenDf, total)
      + REGION_MATCH.trigramWeight * dice(tri, idx.trigrams[i] ?? new Set())
      + (location ? REGION_MATCH.locationBonus : 0);
    if (score >= REGION_MATCH.suggestScore) scored.push({ i, score, location, rare });
  };
  // Token postings miss spelling variants of the only identity word
  // (Godawari ↔ Godavari), so the trigram scan always contributes: it is one
  // pass over the book and the remap is the only caller with 100s of rows.
  for (let i = 0; i < idx.rows.length; i++) {
    if (dice(tri, idx.trigrams[i] ?? new Set()) >= 0.72) pool.add(i);
  }
  for (const i of pool) consider(i);

  if (!scored.length) {
    return { kind: 'unmatched', region: '', masterCustomerId: '', masterName: '', score: 0, candidates: [] };
  }
  scored.sort((a, b) => b.score - a.score
    || Number(b.location) - Number(a.location)
    || String(idx.rows[a.i]?.id ?? '').localeCompare(String(idx.rows[b.i]?.id ?? '')));
  const top = scored[0].score;
  const win = scored.filter((s) => s.score >= top - REGION_MATCH.window);
  const withRegion = win.filter((s) => idx.regionOf[s.i]);
  const regions = [...new Set(withRegion.map((s) => idx.regionOf[s.i]))];
  const intlInWindow = win.some((s) => !idx.regionOf[s.i] && String(idx.rows[s.i]?.zone ?? '').trim() === 'International');
  const i = pickBest(idx, win.map((s) => s.i), input);
  const row = i >= 0 ? idx.rows[i] : idx.rows[win[0].i];
  const base = {
    masterCustomerId: String(row?.id ?? ''),
    masterName: String(row?.displayName || row?.companyName || ''),
    score: Math.round(top * 100) / 100,
  };

  // A window that mixes International with a region is not agreement.
  const best = win.find((s) => s.i === i) ?? win[0];
  if (regions.length === 1 && !intlInWindow && top >= REGION_MATCH.acceptScore && (best.rare || best.location)) {
    return { kind: 'fuzzy', region: regions[0] as string, ...base, candidates: [] };
  }
  if (!withRegion.length) {
    const intl = internationalOnly(idx, win.map((s) => s.i), input);
    if (intl) return { ...intl, score: base.score };
  }
  return {
    kind: regions.length > 1 || intlInWindow ? 'ambiguous' : 'suggested',
    region: '',
    ...base,
    candidates: suggests(idx, win),
  };
}

/**
 * Resolve one debtors client. Evidence ladder (first unanimous tier wins):
 * phone → e-mail → full name → stripped customer key → fuzzy score.
 */
export function resolveRegion(input: RegionClientInput, idx: RegionIndex): RegionMatch {
  const name = String(input.customerName ?? '').trim();
  if (!name) {
    return { kind: 'unmatched', region: '', masterCustomerId: '', masterName: '', score: 0, candidates: [] };
  }
  const full = normalizeMatchName(name);
  const stripped = normalizeClientKey(name);
  const compact = stripped.replace(/ /g, '');
  const phone = phoneDigits(input.phone);
  const email = String(input.email ?? '').trim().toLowerCase();

  const tiers: Array<[RegionMatchKind, number[]]> = [];
  if (phone.length === 10) {
    const byPhone = (idx.phoneIdx.get(phone) ?? []).filter((i) => nameAffinity(idx, i, input));
    tiers.push(['phone', byPhone]);
  }
  if (email) {
    const byEmail = (idx.emailIdx.get(email) ?? []).filter((i) => nameAffinity(idx, i, input));
    tiers.push(['email', byEmail]);
  }
  if (full) tiers.push(['exact', idx.fullKey.get(full) ?? []]);
  if (stripped) tiers.push(['stripped', idx.strippedKey.get(stripped) ?? []]);
  if (compact) tiers.push(['compact', idx.compactKey.get(compact) ?? []]);

  for (const [kind, ids] of tiers) {
    if (!ids.length) continue;
    const hit = unanimous(idx, ids, kind, input);
    if (hit) return hit;
    const intl = internationalOnly(idx, ids, input);
    if (intl) return intl;
  }
  return fuzzyMatch({ ...input, customerName: name }, idx);
}
