/**
 * Debtors Tracker — name/text primitives for the client → region matcher.
 *
 * Extracted from `pure.ts` (2026-12-04) so the resolver file stays under the
 * 400-line split threshold; the matcher tiers live in `pure.ts`, the text
 * maths here. Sync-only, no I/O — imported by the pure resolver and the
 * bundled guard.
 */

/** Legal-form words that never identify a client. */
const LEGAL_WORDS = new Set([
  'PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'INC', 'CO', 'COMPANY',
  'CORP', 'CORPORATION', 'MS', 'M/S',
]);

/** Upper-case, punctuation → single spaces (parenthesised text is kept). */
export function normalizeMatchName(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Unambiguous plurals, so MILL ↔ MILLS and FOOD ↔ FOODS stop costing the
 *  rare token's weight (that alone made Donthi tie with a generic mill). */
const STEM: Record<string, string> = {
  MILLS: 'MILL', WORKS: 'WORK', STORES: 'STORE', FOODS: 'FOOD',
  PRODUCTS: 'PRODUCT', INDUSTRIES: 'INDUSTRY', ENTERPRISES: 'ENTERPRISE',
  TRADERS: 'TRADER', MILLERS: 'MILLER', UDYOGS: 'UDYOG', CEREALS: 'CEREAL',
};

/** Identity words of a name: legal forms dropped, length > 1, plurals stemmed. */
export function matchTokens(raw: unknown): string[] {
  return normalizeMatchName(raw)
    .split(' ')
    .filter((t) => t.length > 1 && !LEGAL_WORDS.has(t))
    .map((t) => STEM[t] ?? t);
}

export function trigramsOf(normalized: string): Set<string> {
  const s = ' ' + normalized + ' ';
  const out = new Set<string>();
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
  return out;
}

export function dice(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return (2 * shared) / (a.size + b.size);
}

/** Last 10 digits — the identity the phone matcher compares on. */
export function phoneDigits(raw: unknown): string {
  return String(raw ?? '').replace(/\D/g, '').slice(-10);
}

function idfOf(df: number, total: number): number {
  return Math.log((total + 1) / (df + 1));
}

/** Inverse-document-frequency weighted token overlap (generic words weigh ~0). */
export function tokenIdfDice(tokens: readonly string[], other: readonly string[], df: Map<string, number>, total: number): number {
  const a = new Set(tokens);
  const b = new Set(other);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  let union = 0;
  for (const t of a) {
    const w = idfOf(df.get(t) ?? 0, total);
    union += w;
    if (b.has(t)) shared += w;
  }
  for (const t of b) if (!a.has(t)) union += idfOf(df.get(t) ?? 0, total);
  return union > 0 ? shared / union : 0;
}

/**
 * How much of the CLIENT's identity weight the candidate covers. Extra master
 * tokens (branch, city, "(KA) Mysore") are free — symmetric dice punishes
 * them, which made "DONTHI ROLLER FLOUR MILL" tie with "MS Roller Flour Mill".
 */
export function tokenCoverage(tokens: readonly string[], other: readonly string[], df: Map<string, number>, total: number): number {
  const a = new Set(tokens);
  const b = new Set(other);
  let weight = 0;
  let hit = 0;
  for (const t of a) {
    const w = idfOf(df.get(t) ?? 0, total);
    weight += w;
    if (b.has(t)) hit += w;
  }
  return weight > 0 ? hit / weight : 0;
}

/** Coverage blended with symmetric dice: coverage alone would let a
 *  one-word query coast (FOODS ≡ FOODS PVT LTD), dice alone hides the rare
 *  token the candidate is missing. */
export function tokenScore(tokens: readonly string[], other: readonly string[], df: Map<string, number>, total: number): number {
  return 0.6 * tokenCoverage(tokens, other, df, total) + 0.4 * tokenIdfDice(tokens, other, df, total);
}
