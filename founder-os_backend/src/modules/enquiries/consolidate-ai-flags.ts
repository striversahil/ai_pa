// consolidate-ai-flags.ts — one-off/idempotent backfill: collapse legacy
// multiple open AI spec flags per item+product into ONE consolidated flag
// (specItems line by line). Closed flags stay as history.
import { mutateEnquiry } from './fresh-write';
import { aiSpecProgress, mergeAiSpecFlags } from './ai-spec-flags';
import type { EnquiryStore } from './store';

export interface ConsolidateResult {
  apply: boolean;
  changedEnquiries: number;
  changedItems: number;
  samples: Array<{ enquiryId: string; itemIndex: number; itemName: string; before: number; after: number }>;
}

export async function consolidateAiSpecFlagsInStore(
  env: Record<string, unknown> | null | undefined,
  store: EnquiryStore,
  opts: { apply?: boolean } = {},
): Promise<ConsolidateResult> {
  const apply = opts?.apply === true;
  const db: any = (env as any)?.DB;
  let ids: string[] = [];
  if (db && typeof db.prepare === 'function') {
    try {
      const res = await db.prepare("SELECT id FROM Enquiry WHERE items LIKE ?").bind('%"origin":"ai"%').all();
      ids = (((res as any)?.results || []) as any[]).map((r) => String(r.id)).filter(Boolean);
    } catch { ids = []; }
  }
  if (ids.length === 0) {
    try {
      const all = await store.listEnquiries();
      ids = (all || [])
        .filter((e: any) => (Array.isArray(e?.items) ? e.items : []).some((it: any) =>
          (Array.isArray(it?.loops) ? it.loops : []).some((l: any) => l?.kind === 'spec' && l?.origin === 'ai')))
        .map((e: any) => String(e.id));
    } catch { ids = []; }
  }
  const now = new Date().toISOString();
  const samples: ConsolidateResult['samples'] = [];
  let changedEnquiries = 0;
  let changedItems = 0;
  for (const id of ids) {
    let found: ConsolidateResult['samples'] = [];
    let changedHere = 0;
    await mutateEnquiry(store, id, (enquiry) => {
      found = [];
      changedHere = 0;
      const items: any[] = Array.isArray(enquiry.items) ? enquiry.items : [];
      let docChanged = false;
      const nextItems = items.map((it: any, idx: number) => {
        const loops = Array.isArray(it?.loops) ? it.loops : [];
        if (!loops.some((l: any) => l?.kind === 'spec' && l?.origin === 'ai')) return it;
        const merged = mergeAiSpecFlags(loops, [], now);
        if (JSON.stringify(merged) === JSON.stringify(loops)) return it;
        docChanged = true;
        changedHere += 1;
        if (samples.length + found.length < 20) {
          found.push({
            enquiryId: id, itemIndex: idx + 1, itemName: String(it?.name ?? ''),
            before: loops.filter((l: any) => l?.kind === 'spec' && l?.origin === 'ai').length,
            after: merged.filter((l: any) => l?.kind === 'spec' && l?.origin === 'ai' && l?.status === 'open').length,
          });
        }
        const progress = aiSpecProgress(merged);
        return {
          ...it,
          loops: merged,
          ...(progress ? {
            kypMissing: progress.kypMissing.slice(0, 25).map((s) => String(s).slice(0, 500)),
            kypComplete: progress.kypComplete,
          } : {}),
        };
      });
      return docChanged && apply ? { items: nextItems } : null;
    });
    if (changedHere > 0) changedEnquiries += 1;
    changedItems += changedHere;
    samples.push(...found);
  }
  return { apply, changedEnquiries, changedItems, samples };
}
