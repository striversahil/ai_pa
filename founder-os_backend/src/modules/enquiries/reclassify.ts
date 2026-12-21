// reclassify.ts — dry-run / apply AI catalogue reclassification for stored
// enquiry rows. Uses the ONE shared AI-first resolver (product-line/
// ai-resolve.ts) plus the live required-spec check; no heuristic matcher.
// Dry-run computes the diff only; apply rewrites changed items, replaces AI
// spec flags that belonged to a wrong product and recomputes completeness.
import { resolveCatalogue, type ResolveResult } from '../../automations/product-line/ai-resolve';
import { getProductDetail } from '../../automations/product-line/service';
import { getGateway } from '../../shared/ai-gateway';
import { resolveAiChain } from '../../shared/intake-chain';
import { mergeAiSpecFlags, aiSpecProgress, type RequiredSpecQuestion } from './ai-spec-flags';
import { SPEC_CHECK_SYSTEM } from './vision-intake-parts/pure';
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

function keepQuestion(a: RequiredSpecQuestion): boolean {
  const low = a.question.toLowerCase();
  if (low.includes('if the client is unsure of the grade')) return false;
  if (low.includes('request a picture or a physical swatch')) return false;
  if (low.startsWith('if the client is unsure') && low.includes('request a picture')) return false;
  return true;
}

async function requiredFor(productId: string, cache: Map<string, RequiredSpecQuestion[]>): Promise<RequiredSpecQuestion[]> {
  if (cache.has(productId)) return cache.get(productId)!;
  let qs: RequiredSpecQuestion[] = [];
  try {
    const detail = await getProductDetail(productId).catch(() => null);
    qs = (((detail as any)?.guide ?? []) as any[])
      .filter((g: any) => g && g.active !== false && g.active !== 0 && (g.isRequired === true || g.isRequired === 1))
      .sort((a: any, b: any) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
      .map((g: any) => ({
        key: String(g.attrKey ?? '').trim().slice(0, 120),
        question: String(g.question ?? '').trim().slice(0, 2000),
        productId,
      }))
      .filter((g: RequiredSpecQuestion) => !!g.question)
      .filter(keepQuestion);
  } catch { /* product without a guide — no checklist */ }
  cache.set(productId, qs);
  return qs;
}

async function evaluateMissing(
  env: Record<string, unknown>,
  entries: Array<{ item: any; questions: RequiredSpecQuestion[] }>,
): Promise<EvalResult[]> {
  const out: EvalResult[] = entries.map(() => ({ missing: [] }));
  const checkable = entries.map((e, i) => (e.questions.length > 0 ? i : -1)).filter((i) => i >= 0);
  if (checkable.length === 0) return out;
  const checksInput = checkable.map((ei, k) => {
    const { item, questions } = entries[ei];
    const specText = [item?.verbatim, item?.spec, item?.qty].filter(Boolean).join(' | ').slice(0, 800);
    const checklist = questions.map((q, qi) => `${qi}. ${q.question}`).join('\n');
    return `Item ${k} spec: "${specText}"\nChecklist:\n${checklist}`;
  }).join('\n\n---\n\n');
  const chain = await resolveAiChain(env as any).catch(() => []);
  let raw: any = null;
  if (chain.length > 0) {
    const gateway = getGateway(env as any);
    for (const leg of chain) {
      try {
        raw = await gateway.completeJsonStream<any>({
          messages: [{ role: 'system', content: SPEC_CHECK_SYSTEM }, { role: 'user', content: checksInput }],
          temperature: 0, json: true, provider: leg.provider, ...(leg.model ? { model: leg.model } : {}),
          timeoutMs: 60_000, ttftMs: 30_000, totalTimeoutMs: 120_000, maxAttempts: 2, reasoningOff: true,
        });
        if (raw && Array.isArray(raw.checks)) break;
        raw = null;
      } catch { raw = null; }
    }
  }
  if (!raw || !Array.isArray(raw.checks)) {
    for (const ei of checkable) {
      const questions = entries[ei].questions;
      out[ei] = { missing: null, kypMissing: questions.map((q) => q.question), kypComplete: false };
    }
    return out;
  }
  const checks = raw.checks;
  checkable.forEach((ei, k) => {
    const c = checks[k] || {};
    const { item, questions } = entries[ei];
    if (!Array.isArray(c.missing)) {
      out[ei] = { missing: null, kypMissing: questions.map((q) => q.question), kypComplete: false };
      return;
    }
    const idxs = c.missing.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n >= 0 && n < questions.length);
    let missing = idxs.map((n: number) => questions[n]).filter(Boolean) as RequiredSpecQuestion[];
    const hay = [item?.verbatim, item?.spec, item?.qty].join(' ').toLowerCase();
    missing = missing.filter((m) => {
      const low = m.question.toLowerCase();
      if (low.includes('micron opening') && low.includes('flour it is sifting')) {
        if (hay.includes('micron') || hay.includes('maida') || hay.includes('suji') || hay.includes('rava') || hay.includes('bran') || hay.includes('chokar')) return false;
      }
      return true;
    });
    out[ei] = { missing, kypMissing: missing.map((m) => m.question), kypComplete: missing.length === 0 };
  });
  return out;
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
    const oldNormCat = oldCat || 'Uncategorized';
    const wasUnclassified = !oldPid && !oldKyp && oldNormCat === 'Uncategorized';
    const stillUnclassified = !newPid && newCat === 'Uncategorized';
    const differs = oldPid !== newPid
      || (oldKyp ?? '') !== (newKyp ?? '')
      || oldNormCat !== newCat
      || (oldKyp !== undefined && newKyp === undefined)
      || (oldPid !== undefined && newPid === undefined);
    const changed = differs && !(wasUnclassified && stillUnclassified);
    return {
      ...f, item, res, oldPid, oldKyp, oldCat, newPid, newKyp, newCat, changed,
    };
  });

  // Live required-spec check for changed rows with a resolved product (apply
  // needs it for flags/completeness; dry-run only when withMissing is asked).
  const evalByFlat = new Map<number, EvalResult>();
  if (needMissing) {
    const needEval = planned.map((p, fi) => ({ p, fi })).filter(({ p }) => p.changed && !!p.newPid);
    if (needEval.length > 0) {
      const qCache = new Map<string, RequiredSpecQuestion[]>();
      for (const { p } of needEval) await requiredFor(p.newPid!, qCache);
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
      const mergedItems = d.items.map((item: any, itemIdx: number) => {
        const hit = changedByItemIdx.get(itemIdx);
        if (!hit) return item;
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
          category: p.newCat,
          loops,
        };
        if (p.newKyp) next.kypItem = p.newKyp; else delete next.kypItem;
        if (p.newPid) next.productId = p.newPid; else delete next.productId;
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
        return next;
      });
      await store.updateEnquiry(d.id, { items: mergedItems }).catch(() => null);
      applied = true;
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
