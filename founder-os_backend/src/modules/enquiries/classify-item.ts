// classify-item.ts — sales picks an AI-inferred product (or marks an item
// unclassified). The selection is validated against the live catalogue, the
// item is grounded to that product, and the live required-spec check is
// re-run immediately so completeness + AI spec flags + a verification remark
// reflect the agent's chosen product. No heuristic matching.
import { getLiveCatalog } from '../../automations/product-line/catalog-live';
import { mergeAiSpecFlags, aiSpecProgress } from './ai-spec-flags';
import { evaluateItemSpec, listRequiredQuestions, specCheckRemark } from './spec-check';
import type { EnquiryStore } from './store';

export interface ClassifyItemArgs {
  itemIndex?: unknown;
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
  const enquiry: any = await store.getEnquiry(id).catch(() => null);
  if (!enquiry) return { ok: false, status: 404, error: 'not found' };
  const items: any[] = Array.isArray(enquiry.items) ? enquiry.items : [];
  const idx = Number(args?.itemIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
    return { ok: false, status: 400, error: 'invalid itemIndex' };
  }
  const item = items[idx] ?? {};
  const now = new Date().toISOString();

  if (String(args?.action ?? '').trim().toLowerCase() === 'unclassified') {
    const nextItem: any = { ...item, category: item.category || 'Uncategorized', classificationMarked: 'unclassified' };
    delete nextItem.aiInferredProducts;
    const nextItems = items.map((it, i) => (i === idx ? nextItem : it));
    const updated: any = await store.updateEnquiry(id, { items: nextItems }).catch(() => null);
    return { ok: true, action: 'unclassified', item: nextItem, enquiry: updated ?? { ...enquiry, items: nextItems } };
  }

  const productId = String(args?.productId ?? '').trim();
  if (!productId) return { ok: false, status: 400, error: 'productId required' };
  const live: any = await getLiveCatalog().catch(() => null);
  const product = ((live?.products ?? []) as any[]).find((p) => p && p.active !== false && String(p.id) === productId);
  if (!product) return { ok: false, status: 400, error: 'unknown or inactive productId' };

  let loops = (Array.isArray(item.loops) ? item.loops : []).filter(
    (l: any) => !(l?.kind === 'spec' && l?.origin === 'ai' && String(l.specProductId ?? '') !== String(product.id)),
  );
  const questions = await listRequiredQuestions(product.id);
  const grounded: any = {
    ...item,
    productId: product.id,
    kypItem: product.label,
    category: product.category,
  };
  const ev = questions.length > 0
    ? await evaluateItemSpec(env, grounded, questions)
    : { missing: [] as any[], kypMissing: [] as string[], kypComplete: true };
  if (ev.missing) loops = mergeAiSpecFlags(loops, ev.missing, now);
  const progress = aiSpecProgress(loops);

  const nextItem: any = {
    ...item,
    productId: product.id,
    kypItem: product.label,
    category: product.category,
    loops,
    kypMissing: progress ? progress.kypMissing : ev.kypMissing,
    kypComplete: progress ? progress.kypComplete : ev.kypComplete,
    aiSpecRemark: specCheckRemark({ missing: ev.missing, kypMissing: ev.kypMissing }, questions.length),
    aiSpecCheckedAt: now,
  };
  delete nextItem.aiInferredProducts;
  delete nextItem.classificationMarked;
  const nextItems = items.map((it, i) => (i === idx ? nextItem : it));
  const updated: any = await store.updateEnquiry(id, { items: nextItems }).catch(() => null);
  return { ok: true, action: 'classified', item: nextItem, enquiry: updated ?? { ...enquiry, items: nextItems } };
}
