// chat-tools-pricing.ts — sales copilot catalogue-price tool implementations.
//
// Verbatim extract from chat.ts execTool (Phase-1 split): the price-lookup
// family (find/ask/question/quote/lookup/batch/list) plus the live-catalogue
// adapters they share. Read/propose tools live in chat-tools.ts; the
// dispatcher routes by name. One concern per file: everything here prices.
import { getProductDetail, getProductIndex, getRatesForProduct } from '../../automations/product-line/service';
import { resolveCatalogue, type ResolveInput, type ResolveResult } from '../../automations/product-line/ai-resolve';
import {
  MIN_QUOTE_CONFIDENCE, applyMarkup, askableChecklist, effectivePrice, requiredChecklist,
  salesSafeQuote, scoreRates,
  type MatchGuideRow, type MatchProduct, type MatchRate, type SalesQuote,
} from '../../automations/product-line/match';
import type { ChatProposal, PriceItemState, PriceSession, PriceTableRow, SalesCtx, SpecQuestion } from './chat-types';
import {
  digestCoverage, droppedSpecKeys, dropVagueSpecs, filterChecklistSpecs, getItemState, itemIdx,
  loadPriceSession, priceWho, resolveSpecKeys, savePriceSession, specVerdict, variationDigest,
  type VariationDigest,
} from './chat-prices';

export interface ToolOut {
  result: unknown;
  proposals?: ChatProposal[];
}

/** Live catalogue rows adapted for match.ts (slim cached index — no full-table load). */
async function liveProducts(): Promise<MatchProduct[]> {
  const rows = await getProductIndex().catch(() => []);
  return rows.map((p) => ({
    id: String(p.id),
    category: String(p.category ?? ''),
    name: String(p.name ?? ''),
    aliases: Array.isArray(p.aliases) ? p.aliases.map((s: any) => String(s)) : [],
    active: p.active !== false,
  }));
}
function itemResolveInput(it: any): ResolveInput {
  return {
    productId: it?.productId || undefined,
    name: it?.name || '',
    spec: it?.spec || '',
    qty: it?.qty || '',
    verbatim: it?.verbatim || '',
  };
}
const emptyResolve = (): ResolveResult => ({ product: null, confidence: 0, source: null, suggestions: [] });
function matchProductFor(res: ResolveResult, products: MatchProduct[]): { product: MatchProduct; exact: boolean } | null {
  if (!res.product) return null;
  const found = products.find((p) => p.id === res.product!.id && p.active !== false);
  const product: MatchProduct = found ?? {
    id: res.product.id, category: res.product.category, name: res.product.name, aliases: [], active: true,
  };
  return { product, exact: res.source === 'exact' };
}
async function liveGuide(productId: string): Promise<MatchGuideRow[]> {
  const detail = await getProductDetail(String(productId)).catch(() => null);
  const rows = (((detail as any)?.guide ?? []) as any[]);
  return rows
    .filter((g: any) => g && g.active !== false && g.active !== 0)
    .map((g: any) => {
      let choices: string[] = [];
      if (g.enumJson) {
        try {
          const v = JSON.parse(String(g.enumJson));
          choices = Array.isArray(v) ? v.map(String) : [];
        } catch {
          choices = String(g.enumJson).split(',').map((s: string) => s.trim()).filter(Boolean);
        }
      }
      return {
        attrKey: String(g.attrKey ?? ''),
        question: String(g.question ?? ''),
        guideNote: g.guideNote != null ? String(g.guideNote) : null,
        sortOrder: Number(g.sortOrder ?? 0),
        isRequired: g.isRequired === true || g.isRequired === 1,
        active: true,
        ...(g.type != null ? { type: String(g.type) } : {}),
        ...(choices.length ? { choices } : {}),
        ...(g.condition ? { condition: g.condition as Record<string, unknown> } : {}),
      };
    });
}
async function liveRates(productId: string): Promise<MatchRate[]> {
  const rows = await getRatesForProduct(String(productId)).catch(() => []);
  return rows.map((r: any) => ({
    id: String(r.id),
    productId: String(r.productId ?? ''),
    attrValues: (r.attrValues && typeof r.attrValues === 'object' ? r.attrValues : {}) as Record<string, string>,
    pricePerUnit: r.pricePerUnit != null ? Number(r.pricePerUnit) : null,
    unit: String(r.unit ?? ''),
    discountPercent: r.discountPercent != null ? Number(r.discountPercent) : null,
    moq: r.moq != null ? String(r.moq) : null,
    deliveryDays: r.deliveryDays != null ? Number(r.deliveryDays) : null,
    imageUrl: (r as any)?.imageUrl ? String((r as any).imageUrl) : null,
    quotedAt: String(r.quotedAt ?? ''),
    active: r.active !== false,
  }));
}
/** Answer options mined from distinct past rate values (most-used first). */
function specOptions(rates: MatchRate[], key: string): string[] {
  const counts = new Map<string, number>();
  for (const r of rates) {
    const v = String((r.attrValues ?? {})[key] ?? '').trim().slice(0, 120);
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([v]) => v);
}
/** Item's own photo urls (image-type media only) for the per-item view. */
function itemPhotos(it: any): string[] {
  const out: string[] = [];
  for (const m of (Array.isArray(it?.media) ? it.media : [])) {
    if ((m as any)?.type === 'image' && (m as any)?.url && out.length < 6) out.push(String((m as any).url));
  }
  return out;
}
/** One vendor-blind table row from a scored catalogue rate — shared by
 *  quote_price, quote_price_batch and list_enquiry_rates, so every table
 *  carries the same full-spec + photo payload for the per-item view. */
function catalogueRow(
  product: MatchProduct,
  guide: MatchGuideRow[],
  s: { rate: MatchRate; confidence: number },
  specs: Record<string, string>,
  required: MatchGuideRow[],
  i: number,
  extra?: { itemIndex?: number; itemName?: string; tag?: string; maxBits?: number; best?: boolean },
): PriceTableRow {
  const q = salesSafeQuote(product, s as any, specs, required, guide);
  const bits = Object.entries(s.rate.attrValues ?? {})
    .map(([, v]) => String(v ?? '').trim())
    .filter(Boolean)
    .filter((v, vi, arr) => arr.indexOf(v) === vi)
    .slice(0, extra?.maxBits ?? 4);
  // BEST is earned, not positional: only a row at/above apply-confidence
  // gets the badge — a low-confidence first row must never claim it.
  const best = extra?.best ?? (i === 0 && s.confidence >= MIN_QUOTE_CONFIDENCE);
  return {
    variation: bits.length > 0 ? bits.join(' · ').slice(0, 140) : `Quote ${i + 1}`,
    markedPrice: q.markedPrice,
    unit: q.unit,
    confidence: q.confidence,
    quoteAgeDays: q.quoteAgeDays,
    moq: q.moq,
    deliveryDays: q.deliveryDays,
    rateId: String(s.rate.id ?? ''),
    best,
    ...(extra?.itemIndex != null ? { itemIndex: extra.itemIndex } : {}),
    ...(extra?.itemName ? { itemName: extra.itemName } : {}),
    ...(extra?.tag ? { tag: extra.tag } : {}),
    specs: q.allSpecs.map((a) => ({ question: a.question, value: a.value || '—' })),
    imageUrl: q.imageUrl,
  };
}

export async function execFindPrice(ctx: SalesCtx, _view: any, enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const items = Array.isArray(enquiry.items) ? enquiry.items : [];
  const parsed = itemIdx(args, items.length);
  if ('error' in parsed) return { result: { error: parsed.error } };
  const idx = parsed.idx;
  const it = items[idx];
  if (!it) return { result: { error: `no Item ${parsed.num}` } };
  const kypItem = String((it as any)?.kypItem ?? '').slice(0, 120);
  const category = String((it as any)?.category ?? 'Uncategorized').slice(0, 120);
  const products = await liveProducts();
  // User-picked productId (from a previous candidates list) skips matching.
  const pickedId = String(args.productId ?? '').trim();
  const picked = pickedId ? products.find((p) => p.id === pickedId && p.active !== false) : null;
  if (pickedId && !picked) return { result: { error: 'unknown productId — ask the user to pick from the candidates list again' } };
  let resolved = picked ? { product: picked, exact: true } : null;
  let suggestions: { id: string; name: string; category: string }[] = [];
  if (!resolved) {
    const [r] = await resolveCatalogue(ctx.env, [itemResolveInput(it)], { forceProvider: undefined });
    const res = r ?? emptyResolve();
    resolved = matchProductFor(res, products);
    suggestions = res.suggestions.map((s) => ({ id: s.id, name: s.name, category: s.category }));
  }
  if (!resolved) {
    // No confident match: only validated AI suggestions go back to the model
    // for the user to pick — never a guessed product and no heuristic list.
    if (suggestions.length > 0) {
      return {
        result: {
          error: 'no confident catalogue match', kypItem, category,
          candidates: suggestions.slice(0, 5),
          hint: 'offer these AI-suggested candidates to the user to pick one, then call find_price again with the picked productId — or route to procurement if none fit',
        },
      };
    }
    return { result: { error: 'no catalogue match', kypItem, category, hint: 'tell the user this item is routed to procurement' } };
  }
  const required = requiredChecklist(await liveGuide(resolved.product.id));
  // Price session (per-item map): same item+product → keep collected specs; else reset.
  const who = priceWho(ctx.me);
  const prev = await loadPriceSession(ctx.enquiryId, who);
  const prevSt = getItemState(prev, idx);
  const kept = prevSt.productId === resolved.product.id ? prevSt.specs : {};
  const session: PriceSession = {
    items: { ...(prev.items ?? {}), [String(idx)]: { productId: resolved.product.id, productName: resolved.product.name, specs: kept } },
    activeItem: idx,
  };
  await savePriceSession(ctx.enquiryId, who, session);
  // FULL vendor-blind rate list (no top-N cut): the model ranks these
  // against the client's verbatim wording, which deterministic scoring
  // alone can misread. No vendor fields anywhere by design.
  const allRates = (await liveRates(resolved.product.id))
    .filter((r) => r.active !== false && effectivePrice(r.pricePerUnit, r.discountPercent) != null)
    .map((r) => {
      const eff = effectivePrice(r.pricePerUnit, r.discountPercent) ?? 0;
      return {
        specs: { ...(r.attrValues ?? {}) },
        markedPrice: applyMarkup(eff),
        unit: String(r.unit ?? ''),
        moq: r.moq,
        deliveryDays: r.deliveryDays,
        quotedAt: String(r.quotedAt ?? ''),
        imageUrl: (r as any)?.imageUrl ?? null,
      };
    });
  // Grounding verdict: what the session specs asked vs what the rows carry —
  // the model ranks from this, never from confidence alone.
  const findVerdict = specVerdict(allRates.map((r) => ({ attrValues: r.specs })), kept as Record<string, string>, required);
  return {
    result: {
      itemIndex: parsed.num,
      product: { id: resolved.product.id, name: resolved.product.name, category: resolved.product.category, exact: resolved.exact },
      required: required.map((g) => ({ key: g.attrKey, question: g.question, note: g.guideNote ?? '' })),
      itemSpec: String((it as any)?.spec ?? '').slice(0, 800),
      intakeMissing: Array.isArray((it as any)?.kypMissing) ? (it as any).kypMissing.slice(0, 10) : [],
      sessionSpecs: kept,
      rates: allRates,
      rateCount: allRates.length,
      askedSpecs: findVerdict.askedSpecs,
      specVerdict: findVerdict.coverage,
    },
  };
}

export async function execAskSpecs(ctx: SalesCtx, _view: any, _enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const pid = String(args.productId ?? '').trim();
  if (!pid) return { result: { error: 'missing productId' } };
  const product = (await liveProducts()).find((p) => p.id === pid);
  if (!product) return { result: { error: 'unknown product' } };
  const guide = await liveGuide(pid);
  const required = requiredChecklist(guide);
  // Merge session specs (prior turns) with freshly passed knownSpecs.
  // ask_specs is per-product: merge across every session item on this product.
  const who = priceWho(ctx.me);
  const prev = await loadPriceSession(ctx.enquiryId, who);
  const sessionSpecs: Record<string, unknown> = {};
  for (const st of Object.values(prev.items ?? {})) {
    if ((st as PriceItemState)?.productId === pid) Object.assign(sessionSpecs, (st as PriceItemState).specs ?? {});
  }
  const knownRaw = { ...sessionSpecs, ...((args.knownSpecs && typeof args.knownSpecs === 'object' ? args.knownSpecs : {}) as Record<string, unknown>) };
  const known = filterChecklistSpecs(resolveSpecKeys(knownRaw as Record<string, string>, required.map((g) => ({ attrKey: g.attrKey, question: g.question }))), required);
  // Write merged known-specs back to every session item on this product.
  const nextItems: Record<string, PriceItemState> = { ...(prev.items ?? {}) };
  let touchedItem = false;
  for (const [k, st] of Object.entries(nextItems)) {
    if ((st as PriceItemState)?.productId === pid) {
      nextItems[k] = { ...(st as PriceItemState), specs: { ...((st as PriceItemState).specs ?? {}), ...known } };
      touchedItem = true;
    }
  }
  if (!touchedItem && prev.activeItem !== undefined) {
    const cur = getItemState(prev, prev.activeItem);
    nextItems[String(prev.activeItem)] = { productId: pid, productName: product.name, specs: { ...cur.specs, ...known }, ...(cur.variations ? { variations: cur.variations } : {}) };
  }
  await savePriceSession(ctx.enquiryId, who, { items: nextItems, activeItem: prev.activeItem, ...(prev.lookups ? { lookups: prev.lookups } : {}) });
  const rates = await liveRates(pid);
  const questions: SpecQuestion[] = [];
  // Ask base-required + gate-triggered specs that are VISIBLE under what the
  // user has already said; a nested child stays out until its trigger lands.
  for (const g of askableChecklist(guide, knownRaw)) {
    if (String((known as any)[g.attrKey] ?? (knownRaw as any)[g.attrKey] ?? '').trim()) continue;
    const options = g.choices?.length ? g.choices : specOptions(rates, g.attrKey);
    questions.push({
      key: g.attrKey,
      label: g.question,
      note: g.guideNote ?? '',
      // Details are OPTIONAL (founder order): every question skippable,
      // and quote_price may be called any time — it quotes with caveats.
      required: false,
      type: options.length >= 2 ? (g.type === 'array' ? 'multiselect' : 'options') : 'text',
      options,
    });
  }
  if (questions.length === 0) return { result: { proposed: false, note: 'all required specs already known — call quote_price' } };
  const proposal: ChatProposal = {
    kind: 'spec_form', productId: pid, productName: product.name,
    questions, label: `Specs needed · ${product.name} (${questions.length})`,
  };
  return { result: { proposed: true, questions: questions.length }, proposals: [proposal] };
}

export async function execAskQuestion(_ctx: SalesCtx, _view: any, _enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  const title = String(args.title ?? 'Quick question').slice(0, 120) || 'Quick question';
  const rawQ = Array.isArray(args.questions) ? args.questions : [];
  const questions: SpecQuestion[] = [];
  for (const q of rawQ.slice(0, 6)) {
    const label = String((q as any)?.label ?? '').trim().slice(0, 300);
    if (!label) continue;
    const opts = Array.isArray((q as any)?.options) ? (q as any).options.map((o: any) => String(o ?? '').trim()).filter(Boolean).slice(0, 8) : [];
    const want = String((q as any)?.type ?? 'text');
    // MCQ needs 2+ options, MSQ needs 2+ options — anything else degrades
    // to a text answer box rather than erroring.
    const type = (want === 'options' || want === 'multiselect') && opts.length >= 2
      ? (want as 'options' | 'multiselect')
      : want === 'number' ? 'number'
      : want === 'date' ? 'date'
      : 'text';
    questions.push({
      key: String((q as any)?.key ?? label).slice(0, 80),
      label,
      note: '',
      required: (q as any)?.required !== false,
      type,
      options: opts,
    });
  }
  if (questions.length === 0) return { result: { error: 'no valid questions given' } };
  const proposal: ChatProposal = { kind: 'spec_form', questions, productName: title, label: `${title} (${questions.length})` };
  return { result: { asked: true, questions: questions.length }, proposals: [proposal] };
}

export async function execQuotePrice(ctx: SalesCtx, _view: any, enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const pid = String(args.productId ?? '').trim();
  const itemsQ = Array.isArray(enquiry.items) ? enquiry.items : [];
  const parsedQ = itemIdx(args, itemsQ.length);
  if ('error' in parsedQ) return { result: { error: parsedQ.error } };
  const idx = parsedQ.idx;
  const product = (await liveProducts()).find((p) => p.id === pid);
  if (!product) return { result: { error: 'unknown product' } };
  const guide = await liveGuide(pid);
  const required = requiredChecklist(guide);
  // Merge order: session (prior turns) < explicit args (this turn wins).
  // Question-labeled answers (from the spec form) resolve to attrKeys.
  const who = priceWho(ctx.me);
  const prev = await loadPriceSession(ctx.enquiryId, who);
  const prevSt = getItemState(prev, idx);
  const specsIn = (args.specs && typeof args.specs === 'object' ? args.specs : {}) as Record<string, unknown>;
  const resolvedKeys = resolveSpecKeys(
    { ...((prevSt.productId === pid ? prevSt.specs : {}) as Record<string, string>), ...(specsIn as Record<string, string>) },
    required.map((g) => ({ attrKey: g.attrKey, question: g.question })),
  );
  // Keys the model passed that are NOT checklist keys — their values never
  // reached scoring. Report (don't silently drop) so the model re-passes
  // under the right attrKey instead of concluding the spec doesn't exist.
  const dropped = droppedSpecKeys(resolvedKeys, required);
  const merged = filterChecklistSpecs(resolvedKeys, required);
  const specs: Record<string, string> = {};
  for (const [k, v] of Object.entries(merged)) {
    const s = String(v ?? '').trim().slice(0, 200);
    if (s) specs[String(k)] = s;
  }
  const skipSpecs = (args as any)?.skipSpecs === true;
  // Vague words are not specs — drop + flag for targeted questions.
  const dv = dropVagueSpecs(specs, required);
  for (const k of Object.keys(specs)) if (!(k in dv.clean)) delete specs[k];
  // GUIDE-FIRST gate (founder order): nothing usable collected and the
  // product asks questions → don't quote; ask first. skipSpecs ("quote
  // with what we have") bypasses explicitly.
  if (!skipSpecs && Object.keys(specs).length === 0 && required.length > 0) {
    return {
      result: {
        needSpecs: true, productId: pid, productName: product.name,
        vague: dv.vague, hasUsablePrices: false,
        specKeys: required.map((g) => ({ key: g.attrKey, question: g.question })),
        ...(dropped.length ? { droppedSpecs: dropped } : {}),
        hint: 'no usable specs collected — call ask_specs (options auto-mined from past quotes) or ask_question for the vague ones, then quote_price. Pass values ONLY under the specKeys attrKeys above. Never re-call quote_price with empty specs.',
      },
    };
  }
  await savePriceSession(ctx.enquiryId, who, {
    items: { ...(prev.items ?? {}), [String(idx)]: { productId: pid, productName: product.name, specs, ...(prevSt.productId === pid && prevSt.variations ? { variations: prevSt.variations } : {}) } },
    activeItem: idx,
  });
  const quoteRates = await liveRates(pid);
  const scored = scoreRates(quoteRates, pid, specs, required);
  if (scored.length === 0) {
    return {
      result: { error: 'no past rates for this product', routed: 'procurement', hasUsablePrices: false },
      proposals: [{
        kind: 'price_table', itemIndex: idx,
        productId: product.id, productName: product.name,
        rows: [], label: `Past prices · ${product.name} (none found)`,
        text: 'No past prices found for this product.',
        itemMedia: itemPhotos(itemsQ[idx]),
        needsProcurement: true,
      }],
    };
  }
  const best = scored[0];
  // Full variation table (NO top-N cut): every scored past rate as a
  // vendor-blind row — the model + user rank from the whole list.
  const rows: PriceTableRow[] = scored.map((s, i) =>
    catalogueRow(product, guide, s, specs, required, i, { itemIndex: parsedQ.num }));
  // HARD GATE (founder order): below-confidence never crowns a price. The
  // table stays informational, the item routes to procurement, and no
  // price_quote proposal is emitted — a spec-mismatched top rate must not
  // be quotable. This applies even with skipSpecs:true (that flag accepts
  // unconfirmed specs, not a divergent rate).
  const quote: SalesQuote = salesSafeQuote(product, best, specs, required, guide);
  const caveated = best.confidence < MIN_QUOTE_CONFIDENCE;
  const proposals: ChatProposal[] = [{
    kind: 'price_table', itemIndex: idx,
    productId: product.id, productName: product.name,
    rows, label: `Past prices · ${product.name} (${rows.length})`,
    itemMedia: itemPhotos(itemsQ[idx]),
    needsProcurement: caveated,
  }];
  if (caveated) {
    const quoteVerdict = specVerdict(scored.map((s) => s.rate), specs, required);
    const dg = variationDigest(pid, product.name, quoteVerdict, quote, true);
    await savePriceSession(ctx.enquiryId, who, {
      items: { ...(prev.items ?? {}), [String(idx)]: { productId: pid, productName: product.name, specs, variations: dg } },
      activeItem: idx,
    });
    return {
      result: {
        proposed: false, caveated: true as const, hasUsablePrices: false,
        routed: 'procurement' as const,
        confidence: best.confidence,
        missingSpecs: quote.missingSpecs.map((m) => m.question),
        note: `no past rate matches these specs closely enough (best confidence ${best.confidence}) — routed to procurement; ${rows.length} past variations shown for reference only, none is quotable`,
        variationCount: quoteVerdict.variationCount,
        askedSpecs: quoteVerdict.askedSpecs,
        specVerdict: quoteVerdict.coverage,
        ...(dropped.length ? {
          droppedSpecs: dropped,
          specHint: `these spec keys are not required checklist keys for ${product.name} — their values did not affect scoring; re-pass values under the specVerdict keys: ${dropped.join(', ')}`,
        } : {}),
      },
      proposals,
    };
  }
  const items = Array.isArray(enquiry.items) ? enquiry.items : [];
  const existing = String((items[idx] as any)?.spec ?? '');
  // Companion spec update: append only genuinely new "Question: value" lines.
  const fresh = quote.matchedSpecs
    .map((m) => `${m.question}: ${m.value}`)
    .filter((line) => line && !existing.toLowerCase().includes(line.toLowerCase().slice(0, 60)));
  proposals.push({
    kind: 'price_quote', itemIndex: idx,
    productId: product.id, productName: product.name,
    markedPrice: quote.markedPrice, unit: quote.unit, confidence: quote.confidence,
    quoteAgeDays: quote.quoteAgeDays, moq: quote.moq, deliveryDays: quote.deliveryDays,
    text: `${product.name} @ ₹${quote.markedPrice}${quote.unit ? `/${quote.unit}` : ''} — confidence ${quote.confidence}, quote ~${quote.quoteAgeDays ?? '?'}d old${quote.moq ? `, MOQ ${quote.moq}` : ''}${quote.deliveryDays != null ? `, ${quote.deliveryDays}d delivery` : ''}`,
    label: `Apply AI price · ${product.name}`,
  });
  if (fresh.length > 0) {
    proposals.push({
      kind: 'spec_fix', itemIndex: idx,
      spec: `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${fresh.join('\n')}`.slice(0, 2000),
      label: `Update Item ${idx + 1} spec with confirmed details`,
    });
  }
  // Grounding verdict for the prose: row count + what was asked vs what the
  // rows carry. A low-confidence caveat is NOT an absence — never claim a
  // variation is missing when specVerdict rows carry it.
  const quoteVerdict = specVerdict(scored.map((s) => s.rate), specs, required);
  const dgOk = variationDigest(pid, product.name, quoteVerdict, quote, false);
  await savePriceSession(ctx.enquiryId, who, {
    items: { ...(prev.items ?? {}), [String(idx)]: { productId: pid, productName: product.name, specs, variations: dgOk } },
    activeItem: idx,
  });
  return {
    result: {
      proposed: true, caveated: false, hasUsablePrices: true,
      ...(dv.vague.length ? { vague: dv.vague } : {}),
      ...quote,
      variationCount: quoteVerdict.variationCount,
      askedSpecs: quoteVerdict.askedSpecs,
      specVerdict: quoteVerdict.coverage,
      ...(dropped.length ? {
        droppedSpecs: dropped,
        specHint: `these spec keys are not required checklist keys for ${product.name} — their values did not affect scoring; re-pass values under the specVerdict keys: ${dropped.join(', ')}`,
      } : {}),
    },
    proposals,
  };
}

export async function execLookupPrice(ctx: SalesCtx, _view: any, _enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  // Catalogue-wide rate lookup with NO enquiry item: the user just wants
  // to know the rate of something. View-only by design (no itemIndex →
  // no Apply column, no procurement button in the UI).
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const q = String((args as any)?.query ?? (args as any)?.productName ?? '').trim().slice(0, 200);
  const products = await liveProducts();
  const pickedId = String(args.productId ?? '').trim();
  const picked = pickedId ? products.find((p) => p.id === pickedId && p.active !== false) : null;
  if (pickedId && !picked) return { result: { error: 'unknown productId — ask the user to pick from the candidates list again' } };
  let resolved = picked ? { product: picked, exact: true } : null;
  let suggestions: { id: string; name: string; category: string }[] = [];
  if (!resolved && q) {
    const [r] = await resolveCatalogue(ctx.env, [{ name: q }]);
    const res = r ?? emptyResolve();
    resolved = matchProductFor(res, products);
    suggestions = res.suggestions.map((s) => ({ id: s.id, name: s.name, category: s.category }));
  }
  if (!resolved) {
    if (suggestions.length > 0) {
      return {
        result: {
          error: 'no confident catalogue match', candidates: suggestions.slice(0, 5),
          hint: 'offer these AI-suggested candidates to the user to pick one, then call lookup_price again with the picked productId',
        },
      };
    }
    return { result: { error: q ? 'no catalogue match for that product' : 'tell me which product you want the rate of', hasUsablePrices: false } };
  }
  const product = resolved.product;
  const guide = await liveGuide(product.id);
  const required = requiredChecklist(guide);
  const specsIn = (args.specs && typeof args.specs === 'object' ? args.specs : {}) as Record<string, unknown>;
  const resolvedKeys = resolveSpecKeys(
    specsIn as Record<string, string>,
    guide.map((g) => ({ attrKey: g.attrKey, question: g.question })),
  );
  const dropped = droppedSpecKeys(resolvedKeys, required);
  const merged = filterChecklistSpecs(resolvedKeys, required);
  const specs: Record<string, string> = {};
  for (const [k, v] of Object.entries(merged)) {
    const s = String(v ?? '').trim().slice(0, 200);
    if (s) specs[String(k)] = s;
  }
  // Repeat-lookup memo: this product's variations were already surfaced this
  // enquiry (digest in session). Same product + no new specs → answer from
  // the digest instead of re-scoring: compact, instant, and loop-proof (a
  // re-call can never snowball into burned steps again).
  const lookupWho = priceWho(ctx.me);
  const lookupPrev = await loadPriceSession(ctx.enquiryId, lookupWho);
  const memo = (lookupPrev.lookups ?? {})[product.id];
  const normEq = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const memoHit = memo && typeof memo === 'object' && Object.entries(specs).every(([k, v]) => {
    const asked = (memo.askedSpecs ?? {})[k];
    return asked !== undefined && normEq(asked, v);
  });
  if (memoHit) {
    const coverage = digestCoverage(memo);
    return {
      result: {
        cached: true as const, proposed: false,
        caveated: memo.routed, hasUsablePrices: !memo.routed,
        ...(memo.routed ? { routed: 'procurement' as const } : {}),
        productId: product.id, productName: product.name,
        ...(memo.best ? { markedPrice: memo.best.price, unit: memo.best.unit, confidence: memo.best.confidence } : { confidence: 0 }),
        variationCount: memo.count,
        askedSpecs: { ...(memo.askedSpecs ?? {}) },
        specVerdict: coverage,
        note: `repeat lookup served from this enquiry's variation memory (table already shown) — answer from specVerdict values, do not re-call`,
      },
      proposals: [],
    };
  }
  const lookupRates = await liveRates(product.id);
  const scored = scoreRates(lookupRates, product.id, specs, required);
  if (scored.length === 0) return { result: { error: 'no past rates for this product', hasUsablePrices: false } };
  const best = scored[0];
  const rows: PriceTableRow[] = scored.map((s, i) =>
    catalogueRow(product, guide, s, specs, required, i, { tag: 'Catalogue' }));
  const quote: SalesQuote = salesSafeQuote(product, best, specs, required, guide);
  // HARD GATE (same founder order): a spec-mismatched top rate is not a
  // rate at all. View-only table stays, but nothing is crowned — prose must
  // present rows only, never "around ₹X".
  const caveated = best.confidence < MIN_QUOTE_CONFIDENCE;
  // Grounding verdict for the prose: row count + what was asked vs what the
  // rows carry. A low-confidence caveat is NOT an absence — never claim a
  // variation is missing when specVerdict rows carry it.
  const lookupVerdict = specVerdict(scored.map((s) => s.rate), specs, required);
  const storeLookupDigest = async (dg: VariationDigest) => {
    await savePriceSession(ctx.enquiryId, lookupWho, {
      items: { ...(lookupPrev.items ?? {}) }, activeItem: lookupPrev.activeItem,
      lookups: { ...(lookupPrev.lookups ?? {}), [product.id]: dg },
    });
  };
  if (caveated) {
    await storeLookupDigest(variationDigest(product.id, product.name, lookupVerdict, quote, true));
    return {
      result: {
        proposed: true, caveated: true as const, hasUsablePrices: false,
        productId: product.id, productName: product.name,
        confidence: best.confidence,
        missingSpecs: quote.missingSpecs.map((m) => m.question),
        variationCount: lookupVerdict.variationCount,
        askedSpecs: lookupVerdict.askedSpecs,
        specVerdict: lookupVerdict.coverage,
        ...(dropped.length ? {
          droppedSpecs: dropped,
          specHint: `these spec keys are not required checklist keys for ${product.name} — their values did not affect scoring; re-pass values under the specVerdict keys: ${dropped.join(', ')}`,
        } : {}),
        note: `view-only catalogue lookup (no enquiry item): ${lookupVerdict.variationCount} past rates shown, none closely matches these specs (best confidence ${best.confidence}) — no rate is quotable from this table`,
      },
      proposals: [{
        kind: 'price_table',
        productId: product.id, productName: product.name,
        rows, label: `Catalogue prices · ${product.name} (${rows.length})`,
        text: `${product.name}: ${rows.length} past catalogue rates, none closely matching these specs (best confidence ${best.confidence}). Not on this enquiry — view only.`,
        needsProcurement: false,
      }],
    };
  }
  await storeLookupDigest(variationDigest(product.id, product.name, lookupVerdict, quote, false));
  return {
    result: {
      proposed: true, caveated: false, hasUsablePrices: true,
      productId: product.id, productName: product.name,
      markedPrice: quote.markedPrice, unit: quote.unit, confidence: quote.confidence,
      variationCount: lookupVerdict.variationCount,
      askedSpecs: lookupVerdict.askedSpecs,
      specVerdict: lookupVerdict.coverage,
      ...(dropped.length ? {
        droppedSpecs: dropped,
        specHint: `these spec keys are not required checklist keys for ${product.name} — their values did not affect scoring; re-pass values under the specVerdict keys: ${dropped.join(', ')}`,
      } : {}),
      note: 'view-only catalogue rate (no enquiry item) — no apply, no procurement',
    },
    proposals: [{
      kind: 'price_table',
      productId: product.id, productName: product.name,
      rows, label: `Catalogue prices · ${product.name} (${rows.length})`,
      text: `${product.name} around ₹${quote.markedPrice}${quote.unit ? `/${quote.unit}` : ''} (confidence ${quote.confidence}). Not on this enquiry — view only.`,
      needsProcurement: false,
    }],
  };
}

export async function execFindPriceBatch(ctx: SalesCtx, _view: any, enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const rawList = Array.isArray(args.itemIndexes) ? args.itemIndexes : [];
  const nums = [...new Set(rawList.map((n: any) => Math.floor(Number(n) || 0)).filter((n: number) => n >= 1))].slice(0, 20);
  if (nums.length === 0) return { result: { error: 'no valid item numbers — use Item 1–N as shown in the chat' } };
  const allItems = Array.isArray(enquiry.items) ? enquiry.items : [];
  const who = priceWho(ctx.me);
  const prev = await loadPriceSession(ctx.enquiryId, who);
  const nextItems: Record<string, PriceItemState> = { ...(prev.items ?? {}) };
  const out: any[] = [];
  // ONE batch resolver call for every item in the batch (exact stored ids
  // short-circuit; remaining lines share one model call).
  const posForNum: number[] = [];
  const batchInputs: ResolveInput[] = [];
  nums.forEach((num, pos) => {
    if (num <= allItems.length) {
      posForNum.push(pos);
      batchInputs.push(itemResolveInput(allItems[num - 1]));
    }
  });
  const batchRes = batchInputs.length > 0 ? await resolveCatalogue(ctx.env, batchInputs) : [];
  const resByPos = new Map<number, ResolveResult>();
  posForNum.forEach((pos, k) => resByPos.set(pos, batchRes[k] ?? emptyResolve()));
  for (let pos = 0; pos < nums.length; pos += 1) {
    const num = nums[pos];
    if (num > allItems.length) {
      out.push({ itemIndex: num, error: `no Item ${num} — this enquiry has ${allItems.length} item${allItems.length === 1 ? '' : 's'}` });
      continue;
    }
    const idx = num - 1;
    const res = resByPos.get(pos) ?? emptyResolve();
    if (!res.product) {
      const cands = res.suggestions.slice(0, 3).map((s) => ({ id: s.id, name: s.name }));
      out.push({ itemIndex: num, error: 'no confident catalogue match', candidates: cands });
      continue;
    }
    const required = requiredChecklist(await liveGuide(res.product.id));
    const prevSt = getItemState(prev, idx);
    const kept = prevSt.productId === res.product.id ? prevSt.specs : {};
    nextItems[String(idx)] = { productId: res.product.id, productName: res.product.name, specs: kept };
    const knownCount = Object.keys(kept).length;
    out.push({
      itemIndex: num,
      product: { id: res.product.id, name: res.product.name, category: res.product.category, exact: res.source === 'exact' },
      requiredSpecs: required.length,
      knownSpecs: knownCount,
    });
  }
  await savePriceSession(ctx.enquiryId, who, { items: nextItems, activeItem: nums.length ? nums[nums.length - 1] - 1 : prev.activeItem });
  return { result: { items: out } };
}

export async function execListEnquiryRates(ctx: SalesCtx, _view: any, enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const itemsAll = Array.isArray(enquiry.items) ? enquiry.items : [];
  const parsed = itemIdx(args, itemsAll.length);
  if ('error' in parsed) return { result: { error: parsed.error } };
  const idx = parsed.idx;
  const it = itemsAll[idx] as any;
  const itemName = String(it?.name ?? `Item ${parsed.num}`).slice(0, 80);
  // Vendor-blind by construction: vendor names are dropped, only the
  // numbers + vendor-neutral notes surface (mirrors salesSafeQuote).
  const rows: PriceTableRow[] = ((it?.rates ?? []) as any[]).map((r, i) => {
    const bits: string[] = [];
    const desc = String(r?.description ?? '').trim();
    if (desc) bits.push(desc.slice(0, 120));
    if (r?.specSame === false && String(r?.specDiff ?? '').trim()) {
      bits.push(`Spec: ${String(r.specDiff).trim().slice(0, 100)}`);
    }
    const refs = (Array.isArray(r?.references) ? r.references : [])
      .filter((m: any) => m?.type === 'image' && m?.url)
      .map((m: any) => String(m.url)).slice(0, 3);
    const t = new Date(String(r?.quotedAt ?? '')).getTime();
    return {
      variation: bits.length > 0 ? bits.join(' · ').slice(0, 140) : `Earlier quote ${i + 1}`,
      markedPrice: Number(r?.rate) || 0,
      unit: '',
      confidence: null,
      quoteAgeDays: isNaN(t) ? null : Math.max(0, Math.round((Date.now() - t) / 86_400_000)),
      moq: null,
      deliveryDays: null,
      best: false,
      itemIndex: parsed.num,
      itemName,
      tag: 'Earlier',
      specs: [
        ...(r?.specSame === false && String(r?.specDiff ?? '').trim()
          ? [{ question: 'Their spec', value: String(r.specDiff).trim().slice(0, 200) }] : []),
        ...((r?.sharedWithSales && String(r?.salesNote ?? '').trim())
          ? [{ question: 'Note', value: String(r.salesNote).trim().slice(0, 200) }] : []),
      ],
      imageUrl: refs[0] ?? null,
    };
  }).filter((r) => r.markedPrice > 0);
  const expected = it?.expectedRate != null ? Number(it.expectedRate) : null;
  return {
    result: {
      itemIndex: parsed.num, prices: rows.length,
      expectedRate: Number.isFinite(expected) ? expected : null,
      finalRate: it?.finalRate ?? null, hasUsablePrices: rows.length > 0,
    },
    proposals: [{
      kind: 'price_table', itemIndex: idx,
      productName: itemName,
      rows, label: `Earlier prices · Item ${parsed.num} ${itemName} (${rows.length})`,
      text: rows.length > 0
        ? `On this item so far${Number.isFinite(expected) && (expected as number) > 0 ? ` — expected ₹${expected}` : ''}${it?.finalRate != null ? `, final ₹${it.finalRate}` : ''}.`
        : 'No earlier prices on this item yet.',
      itemMedia: itemPhotos(it),
      needsProcurement: rows.length === 0,
    }],
  };
}

export async function execQuotePriceBatch(ctx: SalesCtx, _view: any, enquiry: any, args: Record<string, any>): Promise<ToolOut> {
  if (ctx.restricted) return { result: { error: 'not permitted' } };
  const rawList = Array.isArray(args.items) ? args.items : [];
  if (rawList.length === 0) return { result: { error: 'no items given' } };
  const allItems = Array.isArray(enquiry.items) ? enquiry.items : [];
  const products = await liveProducts();
  const who = priceWho(ctx.me);
  const prev = await loadPriceSession(ctx.enquiryId, who);
  const nextItems: Record<string, PriceItemState> = { ...(prev.items ?? {}) };
  const out: any[] = [];
  const rows: PriceTableRow[] = [];
  const unpriced: ChatProposal[] = [];
  for (const entry of rawList.slice(0, 20)) {
    const num = Math.floor(Number((entry as any)?.itemIndex) || 0);
    if (!(num >= 1) || num > allItems.length) {
      out.push({ itemIndex: num || 0, error: `no Item ${num} — use Item 1–${allItems.length}` });
      continue;
    }
    const idx = num - 1;
    const st = getItemState({ items: nextItems, activeItem: prev.activeItem }, idx);
    const product = products.find((p) => p.id === st.productId && p.active !== false);
    if (!product) {
      out.push({ itemIndex: num, routed: 'procurement', hasUsablePrices: false, note: 'no resolved product — run find_price_batch first' });
      unpriced.push({
        kind: 'price_table', itemIndex: idx,
        rows: [], label: `Past prices · Item ${num} (no product matched)`,
        text: 'No catalogue product matched — fetch from procurement.',
        itemMedia: itemPhotos(allItems[idx]),
        needsProcurement: true,
      });
      continue;
    }
    const guide = await liveGuide(product.id);
    const required = requiredChecklist(guide);
    const entrySpecs = ((entry as any)?.specs && typeof (entry as any).specs === 'object' ? (entry as any).specs : {}) as Record<string, unknown>;
    const batchResolved = resolveSpecKeys(
      { ...(st.specs ?? {}), ...(entrySpecs as Record<string, string>) },
      required.map((g) => ({ attrKey: g.attrKey, question: g.question })),
    );
    const batchDropped = droppedSpecKeys(batchResolved, required);
    const merged = filterChecklistSpecs(batchResolved, required);
    const specs: Record<string, string> = {};
    for (const [k, v] of Object.entries(merged)) {
      const s = String(v ?? '').trim().slice(0, 200);
      if (s) specs[String(k)] = s;
    }
    const skipAll = (args as any)?.skipSpecs === true;
    const bv = dropVagueSpecs(specs, required);
    for (const k of Object.keys(specs)) if (!(k in bv.clean)) delete specs[k];
    // GUIDE-FIRST gate per item: nothing usable → ask first, not quote.
    if (!skipAll && Object.keys(specs).length === 0 && required.length > 0) {
      out.push({
        itemIndex: num, product: product.name, needSpecs: true, hasUsablePrices: false,
        vague: bv.vague, note: 'no usable specs — ask first via ask_specs/ask_question, then quote',
        specKeys: required.map((g) => ({ key: g.attrKey, question: g.question })),
        ...(batchDropped.length ? { droppedSpecs: batchDropped } : {}),
      });
      continue;
    }
    nextItems[String(idx)] = { productId: product.id, productName: product.name, specs };
    const batchRates = await liveRates(product.id);
    const scored = scoreRates(batchRates, product.id, specs, required);
    const itemName = String((allItems[idx] as any)?.name ?? `Item ${num}`).slice(0, 80);
    if (scored.length === 0) {
      out.push({ itemIndex: num, product: product.name, routed: 'procurement', hasUsablePrices: false, note: 'no past rates for this product' });
      unpriced.push({
        kind: 'price_table', itemIndex: idx,
        productId: product.id, productName: product.name,
        rows: [], label: `Past prices · Item ${num} ${itemName} (none found)`,
        text: 'No past prices found for this product.',
        itemMedia: itemPhotos(allItems[idx]),
        needsProcurement: true,
      });
      continue;
    }
    // HARD GATE (same founder order): a spec-mismatched top rate routes to
    // procurement instead of pricing the item — no markedPrice emitted.
    const best = scored[0];
    const quote = salesSafeQuote(product, best, specs, required, guide);
    const caveated = best.confidence < MIN_QUOTE_CONFIDENCE;
    const batchVerdict = specVerdict(scored.map((s) => s.rate), specs, required);
    // Cross-turn memory: per-item variation digest (same as single paths).
    nextItems[String(idx)] = {
      productId: product.id, productName: product.name, specs,
      variations: variationDigest(product.id, product.name, batchVerdict, quote, caveated),
    };
    if (caveated) {
      out.push({
        itemIndex: num, productId: product.id, productName: product.name,
        routed: 'procurement' as const, hasUsablePrices: false,
        confidence: best.confidence,
        missing: quote.missingSpecs.map((m) => m.question),
        note: `no past rate matches these specs closely enough (best confidence ${best.confidence}) — routed to procurement`,
        variationCount: batchVerdict.variationCount,
        askedSpecs: batchVerdict.askedSpecs,
        specVerdict: batchVerdict.coverage,
        ...(batchDropped.length ? { droppedSpecs: batchDropped } : {}),
      });
    } else {
      out.push({
        itemIndex: num, productId: product.id, productName: product.name,
        markedPrice: quote.markedPrice, unit: quote.unit, confidence: quote.confidence,
        quoteAgeDays: quote.quoteAgeDays, moq: quote.moq, deliveryDays: quote.deliveryDays,
        ...(bv.vague.length ? { vague: bv.vague } : {}),
        hasUsablePrices: true,
        variationCount: batchVerdict.variationCount,
        askedSpecs: batchVerdict.askedSpecs,
        specVerdict: batchVerdict.coverage,
        ...(batchDropped.length ? { droppedSpecs: batchDropped } : {}),
      });
    }
    // Every variation per item lands in the combined table (per-row
    // Apply) — no top-N cut; the model + user rank the whole list.
    scored.forEach((s, si) => {
      rows.push(catalogueRow(product, guide, s, specs, required, si, { itemIndex: num, itemName, tag: 'Catalogue', maxBits: 3 }));
    });
  }
  await savePriceSession(ctx.enquiryId, who, { items: nextItems, activeItem: prev.activeItem, ...(prev.lookups ? { lookups: prev.lookups } : {}) });
  const proposals: ChatProposal[] = [
    ...(rows.length > 0 ? [{
      kind: 'price_table' as const,
      productName: 'Batch prices',
      rows, label: `Batch prices · ${out.filter((o) => typeof o.markedPrice === 'number').length}/${out.length} items priced`,
      needsProcurement: out.some((o) => (o as any).routed === 'procurement'),
    }] : []),
    ...unpriced,
  ];
  return { result: { items: out, proposed: rows.length > 0 }, proposals };
}
