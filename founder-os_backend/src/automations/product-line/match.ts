// match.ts — sales-side price scoring over the LIVE product-line tables.
//
// Pure + framework-free (no prisma, no KV, no fetch): callers load rows via
// the per-product service accessors (getProductIndex / getProductDetail /
// getRatesForProduct) and pass them in, so both the Worker and Express can
// import this. Mirror note: rounding (ceil5/finalRound) mirrors
// frontend/src/enquiry/pricing.ts — change both together, never drift.
//
// Healthy product identification lives in product-line/ai-resolve.ts (the ONE
// shared AI-first catalogue resolver) — this module intentionally carries NO
// alias/substring/token matcher. Reads live D1 tables ONLY (ProductItem /
// KypGuide / VendorRate) — never any static KYP sheet. Vendor identity is
// stripped in salesSafeQuote(): the LLM only ever receives the stripped view,
// so it cannot leak vendors.

import { conditionApplicable } from './match-guide';

export interface MatchProduct {
  id: string;
  category: string;
  name: string;
  aliases: string[];
  active: boolean;
}

export interface MatchGuideRow {
  attrKey: string;
  question: string;
  guideNote: string | null;
  sortOrder: number;
  isRequired: boolean;
  active: boolean;
  /** Spec type (needed so an `array` spec is asked as a multi-pick). */
  type?: string;
  /** Declared choices (enum) for the ask form. */
  choices?: string[];
  /** Raw `condition` JSON (bounds rules + gates). */
  condition?: Record<string, unknown> | null;
}

export interface MatchRate {
  id: string;
  productId: string | null;
  attrValues: Record<string, string>;
  pricePerUnit: number | null;
  unit: string;
  discountPercent: number | null;
  moq: string | null;
  deliveryDays: number | null;
  /** Vendor's rate photo (VendorRate.imageUrl) — safe for sales (no vendor id). */
  imageUrl: string | null;
  quotedAt: string;
  active: boolean;
}

/** Vendor-blind quote shown to sales + the LLM. NO vendor fields by design. */
export interface SalesQuote {
  productId: string;
  productName: string;
  unit: string;
  /** Effective vendor price (discount applied) — internal, for reference. */
  effectivePrice: number;
  /** Customer-facing price: +25% markup, finalRound applied. */
  markedPrice: number;
  confidence: number;
  moq: string | null;
  deliveryDays: number | null;
  quotedAt: string;
  quoteAgeDays: number | null;
  matchedSpecs: { key: string; question: string; value: string }[];
  missingSpecs: { key: string; question: string }[];
  /** Vendor's rate photo — safe for sales (no vendor identity). */
  imageUrl: string | null;
  /** EVERYTHING the rate states, labeled with full-guide questions
   *  (required + optional) — the per-item "all available info" view. */
  allSpecs: { key: string; question: string; value: string }[];
}

/** Flat sales markup over effective vendor rates (founder decision). */
export const SALES_MARKUP_PERCENT = 25;

/** Below this confidence the chat routes the item to procurement instead. */
export const MIN_QUOTE_CONFIDENCE = 0.6;

function norm(s: unknown): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Round UP to the next multiple of 5 (mirrors frontend pricing.ts). */
export function ceil5(x: number): number {
  return Math.ceil((x - 1e-6) / 5) * 5;
}

/** Under 100 → rupee-round; >= 100 → ceil5 (mirrors frontend pricing.ts). */
export function finalRound(x: number): number {
  return x < 100 ? Math.round(x) : ceil5(x);
}

/** Vendor effective price: price → vendor discount (mirrors copilot.ts). */
export function effectivePrice(pricePerUnit: number | null, discountPercent: number | null): number | null {
  if (pricePerUnit == null || !Number.isFinite(pricePerUnit) || pricePerUnit <= 0) return null;
  const d = discountPercent != null && Number.isFinite(discountPercent) ? discountPercent : 0;
  return pricePerUnit * (1 - d / 100);
}

/** Customer price: effective → +25% → finalRound. */
export function applyMarkup(eff: number): number {
  return finalRound(eff * (1 + SALES_MARKUP_PERCENT / 100));
}

// Guide-row selection lives in match-guide.ts (400-line budget).
export { askableChecklist, requiredChecklist } from './match-guide';

function ageDays(quotedAt: string): number | null {
  const t = new Date(String(quotedAt ?? '')).getTime();
  if (isNaN(t)) return null;
  return Math.max(0, (Date.now() - t) / 86_400_000);
}

/** Per-spec credit: exact-after-normalize = 1, either-contains = 0.5, else 0. */
function specCredit(want: string, got: string): number {
  const w = norm(want);
  const g = norm(got);
  if (!w || !g) return 0;
  if (w === g) return 1;
  if (w.includes(g) || g.includes(w)) return 0.5;
  return 0;
}

export interface ScoredRate {
  rate: MatchRate;
  confidence: number;
  overlap: number;
  recency: number;
}

/**
 * Score active priced rates for a product against collected specs.
 * confidence = required-spec overlap ONLY (average per-spec credit:
 * exact-after-normalize = 1, either-contains = 0.5, else 0). No recency,
 * no exact-ratio bonuses — a fresh but spec-mismatched rate must never
 * outrank a true spec match. Sorted best-first.
 */
export function scoreRates(
  rates: MatchRate[],
  productId: string,
  specs: Record<string, string>,
  required: MatchGuideRow[],
): ScoredRate[] {
  const want: Record<string, string> = {};
  for (const [k, v] of Object.entries(specs ?? {})) {
    const s = String(v ?? '').trim();
    if (s) want[String(k)] = s;
  }
  const out: ScoredRate[] = [];
  for (const r of rates ?? []) {
    if (!r || r.active === false) continue;
    if (r.productId !== productId) continue;
    const eff = effectivePrice(r.pricePerUnit, r.discountPercent);
    if (eff == null) continue;
    const vals = r.attrValues ?? {};
    let got = 0;
    let exact = 0;
    let counted = 0;
    // An inactive spec is not part of the ask, so it must not dilute the score
    // (it would read as "vendor quoted less").
    const scoring = required.filter((g) => conditionApplicable(g, want));
    for (const g of scoring) {
      const rv = String(vals[g.attrKey] ?? '').trim();
      if (!rv) continue; // rate doesn't quote this spec — not penalized
      const wv = want[g.attrKey];
      if (!wv) continue; // we don't know this spec yet — not penalized
      counted++;
      const c = specCredit(wv, rv);
      got += c;
      if (c === 1) exact++;
    }
    const overlap = counted > 0 ? got / counted : 0.5; // no comparable specs → neutral
    const age = ageDays(r.quotedAt);
    const recency = age == null ? 0.5 : 1 / (1 + age / 180);
    const exactRatio = counted > 0 ? exact / counted : 0;
    // Founder order: confidence is spec overlap, nothing else. Recency and
    // exact-ratio are still reported (trace/diagnostics) but carry no weight.
    const confidence = Math.round(overlap * 100) / 100;
    out.push({ rate: r, confidence, overlap, recency });
  }
  out.sort((a, b) => b.confidence - a.confidence);
  return out;
}

/**
 * Build the vendor-blind sales view of the best-scoring rate. Vendor
 * identity (id/name/type/contact/location) is dropped here — callers must
 * never pass the raw RateRow to the LLM.
 */
export function salesSafeQuote(
  product: MatchProduct,
  scored: ScoredRate,
  specs: Record<string, string>,
  required: MatchGuideRow[],
  /** Full active guide (required + optional) for the allSpecs view. */
  guides?: MatchGuideRow[],
): SalesQuote {
  const r = scored.rate;
  const eff = effectivePrice(r.pricePerUnit, r.discountPercent) ?? 0;
  const matchedSpecs: SalesQuote['matchedSpecs'] = [];
  const missingSpecs: SalesQuote['missingSpecs'] = [];
  for (const g of required) {
    const v = String(specs?.[g.attrKey] ?? '').trim();
    if (v) matchedSpecs.push({ key: g.attrKey, question: g.question, value: v.slice(0, 200) });
    else missingSpecs.push({ key: g.attrKey, question: g.question });
  }
  // All-specs view: what the RATE states, labeled by the full guide.
  // Falls back to required-only labels when the full guide isn't passed.
  const labelRows = (guides ?? required).filter((g) => g && g.attrKey);
  const seen = new Set<string>();
  const allSpecs: SalesQuote['allSpecs'] = [];
  for (const g of labelRows) {
    if (seen.has(g.attrKey)) continue;
    seen.add(g.attrKey);
    allSpecs.push({
      key: g.attrKey,
      question: g.question,
      value: String((r.attrValues ?? {})[g.attrKey] ?? '').trim().slice(0, 200),
    });
  }
  return {
    productId: product.id,
    productName: product.name,
    unit: String(r.unit ?? ''),
    effectivePrice: Math.round(eff * 100) / 100,
    markedPrice: applyMarkup(eff),
    confidence: scored.confidence,
    moq: r.moq,
    deliveryDays: r.deliveryDays,
    quotedAt: String(r.quotedAt ?? ''),
    quoteAgeDays: ageDays(r.quotedAt) != null ? Math.round(ageDays(r.quotedAt) as number) : null,
    matchedSpecs,
    missingSpecs,
    imageUrl: (r as any)?.imageUrl ? String((r as any).imageUrl) : null,
    allSpecs,
  };
}
