// reclassify.ts — dry-run / apply AI catalogue reclassification for stored
// enquiry rows. Uses the ONE shared AI-first resolver (product-line/
// ai-resolve.ts) plus the live required-spec check; no heuristic matcher.
// Dry-run computes the diff only; apply rewrites changed items, replaces AI
// spec flags that belonged to a wrong product and recomputes completeness.
import { mutateEnquiry } from './fresh-write';
import { resolveCatalogue, type ResolveResult } from '../../automations/product-line/ai-resolve';
import { mergeAiSpecFlags, aiSpecProgress, type RequiredSpecQuestion } from './ai-spec-flags';
import { evaluateSpecCheck, listRequiredQuestions, specCheckRemark } from './spec-check';
import type { EnquiryStore } from './store';

export interface ReclassifyChange {
  index: number;
  name: string;
  verbatim?: string;
  from: { productId?: string; kypItem?: string; category?: string };
  to: { productId?: string; kypItem?: string; category?: string };
  confidence: number;
  source: 'exact' | 'ai' | null;
  missing?: string[];
  aiVerdict?: boolean;
  inferred?: { id: string; name: string; category: string }[];
}

export interface ReclassifyEnquiryResult {
  id: string;
  title?: string;
  updatedAt?: string;
  error?: string;
  changed: ReclassifyChange[];
  applied: boolean;
}

export interface ReclassifyResult {
  apply: boolean;
  enquiries: ReclassifyEnquiryResult[];
  totalChanged: number;
}

export interface ReclassifyOptions {
  apply?: boolean;
  withMissing?: boolean;
}

const BATCH = 40;

interface EvalResult {
  missing: RequiredSpecQuestion[] | null;
  kypMissing?: string[];
  kypComplete?: boolean;
}

const emptyEval = (): EvalResult => ({ missing: null });

async function evaluateMissing(
  env: Record<string, unknown>,
  entries: Array<{ item: any; questions: RequiredSpecQuestion[] }>,
): Promise<EvalResult[]> {
  const results = await evaluateSpecCheck(env, entries);
  return results.map((r) => ({ missing: r.missing, kypMissing: r.kypMissing, kypComplete: r.kypComplete }));
}

interface PlannedItem {
  docIdx: number;
  itemIdx: number;
  item: any;
  res: ResolveResult;
  oldPid?: string;
  oldKyp?: string;
  oldCat?: string;
  newPid?: string;
  newKyp?: string;
  newCat: string;
  newInferred?: { id: string; name: string; category: string }[];
  changed: boolean;
}

const emptyResolution = (): ResolveResult => ({ product: null, confidence: 0, source: null, suggestions: [] });

export async function reclassifyEnquiries(
  env: Record<string, unknown>,
  store: EnquiryStore,
  ids: string[],
  opts: ReclassifyOptions = {},
): Promise<ReclassifyResult> {
  const apply = opts?.apply === true;
  const needMissing = apply || opts?.withMissing === true;
  const results: ReclassifyEnquiryResult[] = [];
  const docs: Array<{ id: string; enquiry: any; items: any[] }> = [];
  for (const id of ids) {
    const enquiry: any = await store.getEnquiry(id).catch(() => null);
    if (!enquiry) {
      results.push({ id, error: 'not found', changed: [], applied: false });
      continue;
    }
    docs.push({ id, enquiry, items: Array.isArray(enquiry.items) ? enquiry.items : [] });
  }
  if (docs.length === 0) return { apply, enquiries: results, totalChanged: 0 };

  const flat: Array<{ docIdx: number; itemIdx: number; item: any }> = [];
  docs.forEach((d, docIdx) => d.items.forEach((item, itemIdx) => flat.push({ docIdx, itemIdx, item })));

  const resolutions: ResolveResult[] = flat.map(() => emptyResolution());
  for (let off = 0; off < flat.length; off += BATCH) {
    const slice = flat.slice(off, off + BATCH);
    const inputs = slice.map(({ item }) => ({
      productId: item?.productId || undefined,
      name: item?.name || '',
      spec: item?.spec || '',
      qty: item?.qty || '',
      verbatim: item?.verbatim || '',
    }));
    const batch = await resolveCatalogue(env, inputs).catch(() => []);
    batch.forEach((r, k) => { resolutions[off + k] = r ?? emptyResolution(); });
  }

  const planned: PlannedItem[] = flat.map((f, fi) => {
    const item = f.item ?? {};
    const res = resolutions[fi] ?? emptyResolution();
    const oldPid = item.productId ? String(item.productId) : undefined;
    const oldKyp = item.kypItem ? String(item.kypItem) : undefined;
    const oldCat = item.category ? String(item.category) : undefined;
    const newPid = res.product?.id;
    const newKyp = res.product?.name;
    const newCat = res.product?.category ?? 'Uncategorized';
    const newInferred = !newPid ? (res.suggestions ?? []).slice(0, 5).map((s) => ({ id: s.id, name: s.name, category: s.category })) : undefined;
    const oldNormCat = oldCat || 'Uncategorized';
    const wasUnclassified = !oldPid && !oldKyp && oldNormCat === 'Uncategorized';
    const stillUnclassified = !newPid && newCat === 'Uncategorized';
    const oldInferredIds = (Array.isArray(item.aiInferredProducts) ? item.aiInferredProducts : []).map((x: any) => String(x?.id ?? '')).join(',');
    const newInferredIds = (newInferred ?? []).map((x) => x.id).join(',');
    const candidateChanged = wasUnclassified && stillUnclassified && oldInferredIds !== newInferredIds;
    const differs = oldPid !== newPid
      || (oldKyp ?? '') !== (newKyp ?? '')
      || oldNormCat !== newCat
      || (oldKyp !== undefined && newKyp === undefined)
      || (oldPid !== undefined && newPid === undefined)
      || candidateChanged;
    const marked = item.classificationMarked === 'unclassified';
    const changed = !marked && ((differs && !(wasUnclassified && stillUnclassified)) || candidateChanged);
    return {
      ...f, item, res, oldPid, oldKyp, oldCat, newPid, newKyp, newCat, newInferred, changed,
    };
  });

  // Live required-spec check for changed rows with a resolved product (apply
  // needs it for flags/completeness; dry-run only when withMissing is asked).
  const evalByFlat = new Map<number, EvalResult>();
  const qCache = new Map<string, RequiredSpecQuestion[]>();
  if (needMissing) {
    const needEval = planned.map((p, fi) => ({ p, fi })).filter(({ p }) => p.changed && !!p.newPid);
    if (needEval.length > 0) {
      for (const { p } of needEval) await listRequiredQuestions(p.newPid!, qCache);
      for (let off = 0; off < needEval.length; off += BATCH) {
        const slice = needEval.slice(off, off + BATCH);
        const entries = slice.map(({ p }) => ({ item: p.item, questions: qCache.get(p.newPid!) ?? [] }));
        const evals = await evaluateMissing(env, entries);
        slice.forEach(({ p, fi }, k) => evalByFlat.set(fi, evals[k] ?? emptyEval()));
      }
    }
  }

  // Group planned items per document and build the reported diffs.
  const byDoc = new Map<number, Array<{ p: PlannedItem; fi: number }>>();
  planned.forEach((p, fi) => {
    const list = byDoc.get(p.docIdx) ?? [];
    list.push({ p, fi });
    byDoc.set(p.docIdx, list);
  });

  let totalChanged = 0;
  const now = new Date().toISOString();
  for (let di = 0; di < docs.length; di += 1) {
    const d = docs[di];
    const entries = byDoc.get(di) ?? [];
    const changedEntries = entries.filter(({ p }) => p.changed);
    const changes: ReclassifyChange[] = changedEntries.map(({ p, fi }) => {
      const ev = evalByFlat.get(fi);
      return {
        index: p.itemIdx + 1,
        name: String(p.item?.name ?? ''),
        ...(p.item?.verbatim ? { verbatim: String(p.item.verbatim) } : {}),
        from: {
          ...(p.oldPid ? { productId: p.oldPid } : {}),
          ...(p.oldKyp ? { kypItem: p.oldKyp } : {}),
          ...(p.oldCat ? { category: p.oldCat } : {}),
        },
        to: {
          ...(p.newPid ? { productId: p.newPid } : {}),
          ...(p.newKyp ? { kypItem: p.newKyp } : {}),
          category: p.newCat,
          ...(p.newInferred?.length ? { inferred: p.newInferred } : {}),
        },
        confidence: p.res.confidence,
        source: p.res.source,
        ...(ev ? { missing: ev.kypMissing ?? [], aiVerdict: !!ev.missing } : {}),
      };
    });
    totalChanged += changes.length;
    let applied = false;
    if (apply && changedEntries.length > 0) {
      const changedByItemIdx = new Map(changedEntries.map(({ p, fi }) => [p.itemIdx, { p, fi }]));
      // Onto the row as it is now: only lines nobody has edited since the AI read them.
      const readAt = new Map<string, number>(d.items.map((it: any, i: number) => [String(it.lineId), i]));
      const remap = (item: any) => {
        const itemIdx = readAt.get(String(item.lineId)) ?? -1;
        const hit = changedByItemIdx.get(itemIdx);
        const read = d.items[itemIdx];
        if (!hit || read.name !== item.name || read.spec !== item.spec || read.productId !== item.productId) return item;
        const { p, fi } = hit;
        const ev = evalByFlat.get(fi) ?? emptyEval();
        let loops = Array.isArray(item?.loops) ? [...item.loops] : [];
        // Drop AI spec flags that belonged to a different (wrong/removed)
        // product; flags for the same product stay idempotent.
        loops = loops.filter((l: any) => !(l?.kind === 'spec' && l?.origin === 'ai'
          && (!p.newPid || String(l.specProductId ?? '') !== String(p.newPid))));
        const missing = ev.missing ?? [];
        loops = mergeAiSpecFlags(loops, missing, now);
        const progress = aiSpecProgress(loops);
        const next: any = {
          ...item,
          specValues: undefined,
          category: p.newCat,
          loops,
        };
        if (p.newKyp) next.kypItem = p.newKyp; else delete next.kypItem;
        if (p.newPid) next.productId = p.newPid; else delete next.productId;
        if (p.newPid) {
          delete next.aiInferredProducts;
          delete next.classificationMarked;
        } else if (p.newInferred?.length) {
          next.aiInferredProducts = p.newInferred;
        } else {
          delete next.aiInferredProducts;
        }
        if (progress) {
          next.kypMissing = progress.kypMissing;
          next.kypComplete = progress.kypComplete;
        } else if (ev.kypMissing !== undefined) {
          next.kypMissing = ev.kypMissing;
          next.kypComplete = ev.kypComplete;
        } else if (p.newPid) {
          next.kypMissing = [];
          next.kypComplete = true;
        } else {
          delete next.kypMissing;
          delete next.kypComplete;
        }
        if (p.newPid) {
          const qs = qCache.get(p.newPid) ?? [];
          next.aiSpecRemark = specCheckRemark({ missing: ev.missing, kypMissing: ev.kypMissing ?? [] }, qs.length);
          next.aiSpecCheckedAt = now;
        } else {
          delete next.aiSpecRemark;
          delete next.aiSpecCheckedAt;
        }
        return next;
      };
      applied = !!(await mutateEnquiry(store, d.id, (row) => ({ items: (row.items ?? []).map(remap) })));
    }
    results.push({
      id: d.id,
      title: String(d.enquiry?.title ?? ''),
      updatedAt: String(d.enquiry?.updatedAt ?? ''),
      changed: changes,
      applied,
    });
  }
  return { apply, enquiries: results, totalChanged };
}
