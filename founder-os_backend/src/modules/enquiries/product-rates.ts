// product-rates.ts — known Product Line vendor rates for one enquiry item.
//
// Privileged desks only (procurement scope or Management Review — the same
// gate as canSeeProcurementRequests, enforced at the route). Resolution:
// stored/user-picked productId or exact canonical product name → rates
// (free, no AI); otherwise the shared AI-first catalogue resolver
// (product-line/ai-resolve.ts: text only, validated active productId, 0.65
// gate, KV-cached by catalogue revision). On an AI miss the picker gets the
// model's validated suggestions plus the full active catalogue for a manual
// pick — no heuristic guessing and no match shows no rates for that item.
// Reads the live tables through the cached product-line accessors; vendor
// identity is included on purpose (both desks already see vendors) — sales
// never reaches this module (no picker on the sales surface, redaction
// unchanged).
//
// Mirror: founder-os_frontend/src/enquiry/api.ts (KnownRateRow wire shape).
import { getProductDetail, getRatesForProduct } from '../../automations/product-line/service';
import { getLiveCatalog } from '../../automations/product-line/catalog-live';
import { resolveCatalogue } from '../../automations/product-line/ai-resolve';

export interface KnownRateRow {
  id: string;
  vendorName: string;
  vendorType: string;
  pricePerUnit: number;
  unit: string;
  discountPercent: number | null;
  moq: string | null;
  deliveryDays: number | null;
  quotedAt: string;
  /** Captured spec snapshot (attrKey → value), displayed as-is. */
  specs: Record<string, string>;
}

export interface KnownProductHit {
  id: string;
  name: string;
  category: string;
  exact: boolean;
}

export interface KnownRateCandidate {
  id: string;
  name: string;
  category: string;
}

export interface KnownRatesResult {
  product: KnownProductHit | null;
  exact: boolean;
  /** How the product was found: exact canonical identity, or the AI resolver
   *  (the picker labels AI-matched rows for trust). */
  source: 'exact' | 'ai' | null;
  confidence: number;
  rates: KnownRateRow[];
  /** attrKey → guide question, so the picker labels specs (not raw slugs). */
  specLabels: Record<string, string>;
  /** Validated AI alternatives for a manual pick (miss only). */
  candidates: KnownRateCandidate[];
  /** Full active catalogue for manual picking when the item did not resolve. */
  catalogue: KnownRateCandidate[];
}

export function toKnownRates(rows: any[]): KnownRateRow[] {
  return ((rows as any[]) ?? [])
    .filter((r) => r && (r as any).active !== false && (r as any).pricePerUnit != null)
    .map((r: any) => ({
      id: String(r.id ?? ''),
      vendorName: String((r as any).vendorName ?? ''),
      vendorType: String((r as any).vendorType ?? ''),
      pricePerUnit: Number((r as any).pricePerUnit),
      unit: String((r as any).unit ?? ''),
      discountPercent: (r as any).discountPercent != null ? Number((r as any).discountPercent) : null,
      moq: (r as any).moq != null ? String((r as any).moq) : null,
      deliveryDays: (r as any).deliveryDays != null ? Number((r as any).deliveryDays) : null,
      quotedAt: String((r as any).quotedAt ?? ''),
      specs: ((r as any).attrValues && typeof (r as any).attrValues === 'object' ? (r as any).attrValues : {}) as Record<string, string>,
    }))
    .filter((r) => r.id && r.vendorName && Number.isFinite(r.pricePerUnit));
}

async function specLabelsFor(productId: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const detail = await getProductDetail(String(productId));
    for (const g of ((detail as any)?.guide ?? []) as any[]) {
      if (g && g.active !== false && g.active !== 0 && g.attrKey) out[String(g.attrKey)] = String(g.question ?? g.attrKey);
    }
  } catch { /* product without a guide — specs still display raw */ }
  return out;
}

async function ratesFor(productId: string): Promise<{ rates: KnownRateRow[]; specLabels: Record<string, string> }> {
  const [rows, specLabels] = await Promise.all([
    getRatesForProduct(String(productId)).catch(() => []),
    specLabelsFor(productId),
  ]);
  return { rates: toKnownRates(rows), specLabels };
}

async function activeCatalogue(): Promise<KnownRateCandidate[]> {
  const live = await getLiveCatalog().catch(() => null);
  return ((live as any)?.products ?? [])
    .filter((p: any) => p && p.active !== false && p.id)
    .map((p: any) => ({ id: String(p.id), name: String(p.label ?? p.name ?? ''), category: String(p.category ?? '') }))
    .filter((p: KnownRateCandidate) => !!p.id && !!p.name);
}

const emptyResult = (catalogue: KnownRateCandidate[] = []): KnownRatesResult => ({
  product: null,
  exact: false,
  source: null,
  confidence: 0,
  rates: [],
  specLabels: {},
  candidates: [],
  catalogue,
});

/** Known rates for an enquiry item (name/spec/qty/dims) or a chosen productId.
 *  Exact canonical identity is a free shortcut; misses go to the shared AI
 *  resolver; an AI miss returns validated suggestions + the full catalogue. */
export async function lookupKnownRates(
  env: any,
  input: { name?: unknown; spec?: unknown; dims?: unknown; qty?: unknown; productId?: unknown },
): Promise<KnownRatesResult> {
  const pid = String(input?.productId ?? '').trim();
  const name = String(input?.name ?? '').trim();
  if (!pid && !name) return emptyResult();

  const catalogue = await activeCatalogue();
  if (pid) {
    const row = catalogue.find((p) => p.id === pid);
    if (!row) return emptyResult(catalogue);
    const { rates, specLabels } = await ratesFor(pid);
    return {
      product: { id: row.id, name: row.name, category: row.category, exact: true },
      exact: true,
      source: 'exact',
      confidence: 1,
      rates,
      specLabels,
      candidates: [],
      catalogue: [],
    };
  }

  const res = await resolveCatalogue(env, [{
    name,
    spec: String(input?.spec ?? ''),
    dims: String(input?.dims ?? ''),
    qty: String(input?.qty ?? ''),
  }]).then((list) => list[0]).catch((): { product: null; confidence: number; source: null; suggestions: [] } => ({
    product: null, confidence: 0, source: null, suggestions: [],
  }));

  if (res.product) {
    const { rates, specLabels } = await ratesFor(res.product.id);
    const exact = res.source === 'exact';
    return {
      product: { id: res.product.id, name: res.product.name, category: res.product.category, exact },
      exact,
      source: exact ? 'exact' : 'ai',
      confidence: res.confidence,
      rates,
      specLabels,
      candidates: [],
      catalogue: [],
    };
  }

  return {
    ...emptyResult(catalogue),
    confidence: res.confidence,
    candidates: (res.suggestions ?? []).slice(0, 5).map((s) => ({
      id: s.id, name: s.name, category: s.category,
    })),
  };
}
