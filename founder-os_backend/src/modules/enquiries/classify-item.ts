// classify-item.ts — sales picks an AI-inferred product (or marks an item
// unclassified). The selection is validated against the live catalogue, the
// item is grounded to that product, and the live required-spec check is
// re-run immediately so completeness + AI spec flags + a verification remark
// reflect the agent's chosen product. No heuristic matching.
import { mutateEnquiry } from './fresh-write';
import { getLiveCatalog } from '../../automations/product-line/catalog-live';
import { mergeAiSpecFlags, aiSpecProgress } from './ai-spec-flags';
import { evaluateItemSpec, listRequiredQuestions, specCheckRemark } from './spec-check';
import type { EnquiryStore } from './store';
import { itemSnapshot } from './vision-intake-parts/pure';

export interface ClassifyItemArgs {
  itemIndex?: unknown;
  /** Permanent line id; wins over the position when sent. */
  lineId?: unknown;
  productId?: unknown;
  action?: unknown;
}

export type ClassifyItemResult =
  | { ok: true; action: 'classified' | 'unclassified'; item: any; enquiry: any }
  | { ok: false; status: number; error: string };

export async function classifyEnquiryItem(
  env: Record<string, unknown>,
  store: EnquiryStore,
  id: string,
  args: ClassifyItemArgs,
): Promise<ClassifyItemResult> {
  const enquiry: any = await store.getEnquiry(id);
  if (!enquiry) return { ok: false, status: 404, error: 'not found' };
  const items: any[] = Array.isArray(enquiry.items) ? enquiry.items : [];
  const lineId = String(args?.lineId ?? '');
  const idx = lineId ? items.findIndex((it) => it?.lineId === lineId) : Number(args?.itemIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
    return { ok: false, status: 400, error: 'invalid itemIndex' };
  }
  const item = items[idx] ?? {};
  const now = new Date().toISOString();
  // The AI check takes seconds: change only this line, on the row as it is then.
  const save = async (change: (fresh: any) => any) => {
    let next: any = null;
    const updated: any = await mutateEnquiry(store, id, (row) => {
      const cur = (row.items ?? []).find((it: any) => it.lineId === item.lineId);
      next = cur && itemSnapshot(cur) === itemSnapshot(item) ? change(cur) : null;
      return next && { items: row.items.map((it: any) => (it.lineId === item.lineId ? next : it)) };
    });
    return updated && next ? { item: next, enquiry: updated } : null;
  };
  const moved = { ok: false as const, status: 409, error: 'This item was just changed by someone else — please check it and pick again.' };

  if (String(args?.action ?? '').trim().toLowerCase() === 'unclassified') {
    const saved = await save((cur) => {
      const nextItem: any = { ...cur, category: cur.category || 'Uncategorized', classificationMarked: 'unclassified' };
      delete nextItem.aiInferredProducts;
      delete nextItem.specValues;
      return nextItem;
    });
    return saved ? { ok: true, action: 'unclassified', ...saved } : moved;
  }

  const productId = String(args?.productId ?? '').trim();
  if (!productId) return { ok: false, status: 400, error: 'productId required' };
  const live: any = await getLiveCatalog().catch(() => null);
  const product = ((live?.products ?? []) as any[]).find((p) => p && p.active !== false && String(p.id) === productId);
  if (!product) return { ok: false, status: 400, error: 'unknown or inactive productId' };

  const questions = await listRequiredQuestions(product.id);
  const grounded: any = {
    ...item,
    productId: product.id,
    kypItem: product.label,
    category: product.category,
  };
  const ev = await evaluateItemSpec(env, grounded, questions, {}, product);

  const saved = await save((cur) => {
    let loops = (Array.isArray(cur.loops) ? cur.loops : []).filter(
      (l: any) => !(l?.kind === 'spec' && l?.origin === 'ai' && String(l.specProductId ?? '') !== String(product.id)),
    );
    if (ev.missing) loops = mergeAiSpecFlags(loops, ev.missing, now);
    const progress = aiSpecProgress(loops);
    const nextItem: any = {
      ...cur,
      productId: product.id,
      kypItem: product.label,
      category: product.category,
      loops,
      kypMissing: progress ? progress.kypMissing : ev.kypMissing,
      kypComplete: progress ? progress.kypComplete : ev.kypComplete,
      specValues: ev.specValues,
      aiSpecRemark: specCheckRemark({ missing: ev.missing, kypMissing: ev.kypMissing }, questions.length),
      aiSpecCheckedAt: now,
    };
    delete nextItem.aiInferredProducts;
    delete nextItem.classificationMarked;
    return nextItem;
  });
  return saved ? { ok: true, action: 'classified', ...saved } : moved;
}
