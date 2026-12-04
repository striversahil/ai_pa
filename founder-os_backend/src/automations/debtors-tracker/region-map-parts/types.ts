/**
 * Debtors Tracker — region-map types.
 *
 * The debtors customer master carries a free-text R1–R4 region that the
 * accounts sheet fills by hand (and often gets wrong). The Sales Customer
 * Master is the authority: every live client row carries a Zoho `zone`
 * (North / Central / East / West & South / International) which maps 1:1 to
 * the sales region (modules/customer-push/pure.ts#regionForZone).
 *
 * This module resolves a debtors client to that authority by identity
 * (phone / e-mail / exact name) and, when those miss, by the SAME fuzzy
 * token score the enquiry matcher uses. A resolution is only auto-applied
 * when every candidate in the score window sits in ONE region — a split
 * window stays a suggestion for a human.
 */

/** How a client's region was decided. */
export type RegionMatchKind =
  | 'exact' // full normalized name hit (paren qualifiers kept)
  | 'stripped' // customer key hit: legal suffixes + paren qualifiers stripped
  | 'compact' // stripped key with every space removed (Real Grain ↔ Realgrain)
  | 'phone' // last-10-digit phone hit
  | 'email' // exact e-mail hit
  | 'fuzzy' // token/trigram score, unanimous region window
  | 'suggested' // fuzzy top candidate, region NOT applied (needs a human)
  | 'international' // the master row is International — there is no R1–R4
  | 'ambiguous' // candidates exist, their regions disagree
  | 'unmatched'; // nothing in the master resembles the name

/** One master row offered as evidence (top 3 stored on suggested/ambiguous). */
export interface RegionCandidate {
  id: string;
  name: string;
  /** R1–R4 derived from the row's zone ('' = International / unknown). */
  region: string;
  zone: string;
  score: number;
}

/** The resolution for one debtors client. */
export interface RegionMatch {
  kind: RegionMatchKind;
  /** R1–R4 to apply; '' for suggested / international / ambiguous / unmatched. */
  region: string;
  masterCustomerId: string;
  masterName: string;
  /** 0..1 confidence (1 for identity hits). */
  score: number;
  candidates: RegionCandidate[];
}

/** What the resolver needs from a debtors client row. */
export interface RegionClientInput {
  customerName: string;
  phone?: string;
  email?: string;
}

/** The slice of a Sales Customer Master row the resolver reads. */
export interface MasterRegionRow {
  id: string;
  companyName: string;
  displayName: string;
  region: string;
  zone: string;
  state: string;
  city: string;
  phones: string[];
  emails: string[];
}

/** Stored provenance on `PaymentCustomer` (migration 0206). */
export type RegionSource = '' | 'master' | 'sheet' | 'manual';

/** One row of the accounts review list. */
export interface RegionReviewRow {
  customerKey: string;
  customerName: string;
  phone: string;
  email: string;
  /** The region currently applied (R1–R4 or ''). */
  region: string;
  regionSource: RegionSource;
  regionMatchKind: RegionMatchKind | '';
  regionScore: number;
  masterCustomerId: string;
  masterName: string;
  candidates: RegionCandidate[];
}

/** Headline counters for the review card. */
export interface RegionMapCounts {
  total: number;
  /** master-authored region present */
  mapped: number;
  suggested: number;
  ambiguous: number;
  unmatched: number;
  international: number;
  manual: number;
  sheet: number;
  blank: number;
  byRegion: Record<string, number>;
}

/** Result of one remap run (dry runs return the same shape, nothing written). */
export interface RemapReport {
  dryRun: boolean;
  total: number;
  scanned: number;
  skippedManual: number;
  confident: number;
  suggested: number;
  ambiguous: number;
  unmatched: number;
  international: number;
  regionChanged: number;
  provenanceUpdated: number;
  byRegion: Record<string, number>;
  /** Before → after sample, capped (the panel shows it before an apply). */
  changes: Array<{
    customerKey: string;
    customerName: string;
    before: string;
    after: string;
    kind: RegionMatchKind;
    score: number;
    masterName: string;
  }>;
}

/** Prebuilt indexes over the master book (built once per call, never stored). */
export interface RegionIndex {
  rows: MasterRegionRow[];
  /** R1–R4 per row, derived from zone (row.region wins when it is valid). */
  regionOf: string[];
  fullKey: Map<string, number[]>;
  strippedKey: Map<string, number[]>;
  compactKey: Map<string, number[]>;
  phoneIdx: Map<string, number[]>;
  emailIdx: Map<string, number[]>;
  tokens: string[][];
  trigrams: Array<Set<string>>;
  tokenDf: Map<string, number>;
  tokenPostings: Map<string, number[]>;
  /** State + city + abbreviation aliases per row (location hint). */
  locationTokens: Array<Set<string>>;
}
