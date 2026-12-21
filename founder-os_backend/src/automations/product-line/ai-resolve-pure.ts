// ai-resolve-pure.ts — pure helpers for the AI-first catalogue resolver.
//
// No I/O: prompt construction, exact canonical identity shortcut, response
// validation and cache-key normalisation. The I/O wrapper lives in
// ai-resolve.ts. There is NO code-based alias/substring/token matching:
// aliases are prompt hints only and the model returns a validated active
// productId directly.

export const RESOLVE_CONFIDENCE_MIN = 0.65;
export const RESOLVE_CACHE_PREFIX = 'catalogue:resolve:v3:';
export const RESOLVE_REV_NAME = 'catalogue-resolve';
export const RESOLVE_TTL_MS = 6 * 3600 * 1000;
/** Misses (including inferred alternatives) expire quickly so a prompt/model
 *  improvement or a retry is never locked out for hours. */
export const RESOLVE_MISS_TTL_MS = 30 * 60 * 1000;

export interface CatalogueProduct {
  id: string;
  key: string;
  name: string;
  category: string;
  aliases: string[];
  active?: boolean;
}

export interface ResolveInput {
  /** Stored/user-picked product id (exact canonical id or key shortcut). */
  productId?: unknown;
  /** Exact canonical product name hint (never an alias). */
  kypItem?: unknown;
  name?: unknown;
  spec?: unknown;
  dims?: unknown;
  qty?: unknown;
  verbatim?: unknown;
}

export interface ResolveHit {
  id: string;
  key: string;
  name: string;
  category: string;
}

export interface ResolveResult {
  product: ResolveHit | null;
  confidence: number;
  /** 'exact' = canonical id/key/name shortcut; 'ai' = validated model pick. */
  source: 'exact' | 'ai' | null;
  /** Validated active product ids the model offered as alternatives (or its
   *  low-confidence pick) — for a manual picker, never auto-applied. */
  suggestions: ResolveHit[];
}

const normText = (v: unknown): string =>
  String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export const canonicalText = normText;

export function toResolveHit(p: CatalogueProduct): ResolveHit {
  return {
    id: String(p.id),
    key: String(p.key ?? ''),
    name: String(p.name ?? ''),
    category: String(p.category ?? ''),
  };
}

/**
 * Exact canonical identity ONLY: stored/user-picked productId (id or key) or
 * an exact product name/key. Exact alias equality never bypasses AI — aliases
 * are hints for the model, not a matching tier. Active rows only.
 */
export function exactCatalogueProduct(
  products: CatalogueProduct[],
  input: ResolveInput,
): CatalogueProduct | null {
  const list = (Array.isArray(products) ? products : []).filter((p) => p && p.active !== false && p.id);
  const pid = String(input?.productId ?? '').trim();
  if (pid) {
    const pidKey = normText(pid);
    const byId = list.find(
      (p) => p.id === pid || p.key === pid || normText(p.id) === pidKey || normText(p.key) === pidKey,
    );
    if (byId) return byId;
  }
  const names = [input?.kypItem, input?.name].map(normText).filter(Boolean);
  for (const n of names) {
    const hit = list.find((p) => normText(p.name) === n || normText(p.key) === n);
    if (hit) return hit;
  }
  return null;
}

/** Stable per-input cache fragment (normalised fields + FNV-1a hash). */
export function resolveInputKey(input: ResolveInput): string {
  const raw = [input?.productId, input?.kypItem, input?.name, input?.spec, input?.dims, input?.qty, input?.verbatim]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .join(' | ')
    .slice(0, 800);
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const slug = normText(raw).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'empty';
  return `${slug}:${(h >>> 0).toString(36)}`;
}

/** Catalogue block for the resolver prompt (ids are the only output contract). */
export function buildCataloguePrompt(products: CatalogueProduct[]): string {
  return (Array.isArray(products) ? products : [])
    .filter((p) => p && p.active !== false && p.id)
    .map((p) => {
      const aliases = (Array.isArray(p.aliases) ? p.aliases : []).map(String).filter(Boolean);
      const aliasText = aliases.length ? ` | aliases: ${aliases.join(', ')}` : '';
      return `- ${p.id} | ${p.category || 'Uncategorized'} | ${p.name}${aliasText}`;
    })
    .join('\n');
}

export const RESOLVE_SYSTEM_PROMPT = `You are a product catalogue resolver for a flour-mill spare-parts B2B catalogue.
For EACH input line, pick the single best catalogue product and return its EXACT productId from the catalogue below.
Rules:
- Use the product name, category and aliases as hints to understand trade grades, abbreviations, brand/grade words and misspellings. Aliases are hints only — never output an alias as productId.
- Only return a productId that appears in the catalogue. Never invent one.
- Missing size, ply, width, material, bore or other specification details do NOT make a line unmatchable: the spec checklist collects those later. Match the product family when the item clearly belongs to one.
- If the line names a generic product family with a general-purpose variant (for example generic "conveyor belt" → the product whose aliases include "general conveyor belt"), pick that general variant with confidence >= ${RESOLVE_CONFIDENCE_MIN} and list other variants in alternatives.
- If the item clearly belongs to a catalogue family but multiple catalogue products are plausible (for example a V-belt pulley with only diameter/grooves given, where plain-bore and taper-bush pulleys both exist), set confidence below ${RESOLVE_CONFIDENCE_MIN} (or productId null) AND ALWAYS return 1-5 plausible active productIds in "alternatives", best first. Never leave alternatives empty when the product family is in the catalogue and the line is ambiguous between multiple catalogue products.
- If the product is genuinely not in the catalogue (e.g. pressure gauge, gyro sifter machine, complete brake set, valve, mechanical seal, electrical item) or is truly custom/as-per-drawing, return productId null, confidence 0-0.3, and alternatives [].
- confidence is 0-1. Use >= ${RESOLVE_CONFIDENCE_MIN} only when the line genuinely refers to that catalogue product.
- Return STRICT JSON {"matches":[{"index":0,"productId":"pi_...","confidence":0.9,"alternatives":["pi_..."]}]} with exactly one entry per input line in input order and no other text. Use productId null when there is no confident match.`;

/** User block: one numbered line per input, built from the item's own wording. */
export function buildResolveUserContent(inputs: ResolveInput[]): string {
  return (Array.isArray(inputs) ? inputs : [])
    .map((inp, i) => {
      const parts = [inp?.name, inp?.spec, inp?.dims, inp?.qty, inp?.verbatim]
        .map((v) => String(v ?? '').trim())
        .filter(Boolean);
      const line = parts.join(' | ').slice(0, 800) || '(empty line)';
      return `${i}. ${line}`;
    })
    .join('\n');
}

function entriesOf(raw: unknown): any[] | null {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray((raw as any).matches)) return (raw as any).matches;
  return null;
}

/**
 * Validate the model's answer against the live active catalogue:
 * - only exact active productId values are accepted (no name/category/alias
 *   resolve-back, no guessing);
 * - confidence must be finite and >= RESOLVE_CONFIDENCE_MIN to auto-apply;
 * - alternatives are validated active ids only and exposed as suggestions.
 * Returns null when the response has no matches array (malformed answer).
 */
export function parseResolveResponse(
  raw: unknown,
  products: CatalogueProduct[],
  count: number,
): ResolveResult[] | null {
  const entries = entriesOf(raw);
  if (!entries) return null;
  const active = (Array.isArray(products) ? products : []).filter((p) => p && p.active !== false && p.id);
  const byId = new Map(active.map((p) => [String(p.id), p]));
  const out: ResolveResult[] = [];
  for (let i = 0; i < Math.max(0, count); i += 1) {
    const m = entries.find((e: any) => e && Number(e.index) === i) ?? entries[i] ?? {};
    const rawPid = typeof (m as any)?.productId === 'string' ? String((m as any).productId).trim() : '';
    const chosen = rawPid && byId.has(rawPid) ? byId.get(rawPid)! : null;
    const conf = Number((m as any)?.confidence);
    const confidence = Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0;
    const alts: string[] = [];
    for (const a of Array.isArray((m as any)?.alternatives) ? (m as any).alternatives : []) {
      const id = typeof a === 'string' ? a.trim() : '';
      if (!id || !byId.has(id)) continue;
      if (chosen && id === chosen.id) continue;
      if (!alts.includes(id)) alts.push(id);
    }
    if (chosen && confidence >= RESOLVE_CONFIDENCE_MIN) {
      out.push({
        product: toResolveHit(chosen),
        confidence,
        source: 'ai',
        suggestions: alts.slice(0, 5).map((id) => toResolveHit(byId.get(id)!)),
      });
      continue;
    }
    const suggestions: ResolveHit[] = [];
    if (chosen) suggestions.push(toResolveHit(chosen));
    for (const id of alts) {
      if (suggestions.length >= 5) break;
      if (!suggestions.some((s) => s.id === id)) suggestions.push(toResolveHit(byId.get(id)!));
    }
    out.push({ product: null, confidence, source: null, suggestions });
  }
  return out;
}
