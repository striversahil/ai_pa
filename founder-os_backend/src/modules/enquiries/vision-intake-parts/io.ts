// Extracted verbatim from vision-intake.ts by scripts/refactor/split-module.mjs.
// vision-intake.ts re-exports everything public here, so existing imports keep working.
//
// AI-first catalogue resolution: stored rows are resolved in ONE batched call
// through the shared `product-line/ai-resolve.ts` (exact canonical identity
// shortcut, else validated active productId from the live catalogue, 0.65
// confidence gate). No deterministic alias/substring/token/grade matcher.
import { mutateEnquiry } from '../fresh-write';
import { newLineId } from '../line-id';
import { getProductDetail } from "../../../automations/product-line/service";
import type { EnquiryStore } from "../store";
import { getGateway, buildVisionUserContent } from "../../../shared/ai-gateway";
import { resolveAiChain } from "../../../shared/intake-chain";
import { cacheSet } from "../../../shared/cache";
import { resolveCatalogue } from "../../../automations/product-line/ai-resolve";
import { mergeAiSpecFlags, aiSpecProgress } from "../ai-spec-flags";
import type { RequiredSpecQuestion } from "../ai-spec-flags";
import { ROUTER_SYSTEM, isRateLimited, composeSplitItem, itemSnapshot, MAX_INTAKE_ITEMS } from "./pure";
import { runSpecCheckRaw } from "../spec-check";

// Intake runs on free-tier models that routinely take 60-90 s for a real
// enquiry. The gateway owns the per-attempt cap and key failover; a second
// short AbortController here used to cancel the call at 20 s, which looks like
// a caller abort to the gateway, so it neither rotated keys nor recorded the
// failure. Let the gateway enforce the deadline instead.
//
// Measured 2026-11-27 on the free tier: the streamed leg times out at its 20 s
// first-token budget, the buffered fallback then answered 200 in 30.8 s for the
// same split — so the split DOES come back, just past the old 95 s leg budget
// (a run spent its whole allowance on one leg and returned nothing). The budget
// is therefore a ceiling for the whole leg, not a target: 300 s covers the
// streamed tries plus three buffered answers, and 150 s is the per-attempt cap.
const INTAKE_CALL_TIMEOUT_MS = 150_000;
const INTAKE_TOTAL_TIMEOUT_MS = 300_000;
// Phase-2 catalogue resolution/spec checks run in bounded batches. A single
// 30+ item call can sit on the verifying model for minutes (or time out and
// retry), leaving every new row stuck on "classifying…"; smaller batches run
// two at a time and land much sooner.
const PHASE2_BATCH = 12;
const PHASE2_CONCURRENCY = 2;

async function mapInBatches<T, R>(
  items: T[], size: number, fn: (batch: T[]) => Promise<R[]>,
): Promise<(R | null)[]> {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  const out: R[][] = new Array(batches.length);
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const at = next++;
      const batch = batches[at];
      try {
        const res = await fn(batch);
        out[at] = batch.map((_, i) => (Array.isArray(res) ? res[i] : undefined) as R);
      } catch {
        out[at] = batch.map(() => undefined as unknown as R);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PHASE2_CONCURRENCY, batches.length) }, () => worker()));
  const flat = out.flat();
  return items.map((_, i) => flat[i] ?? null);
}


// A failed run must stay retryable. The only marker a failure writes is an
// EXPIRED claim, which the 15-min intake-sweep reads as "not owned" and
// retries; the done marker is written by the success path alone. (Stamping
// done on failure meant a transient 503 storm finished every row off as
// "processed, no items" and the sweeper skipped it forever.)
async function releaseClaim(env: Record<string, unknown>, id: string): Promise<void> {
  try {
    const db: any = (env as any)?.DB;
    if (!db) return;
    const nowIso = new Date().toISOString();
    const expired = new Date(Date.now() - 10 * 60 * 1000 - 1000).toISOString();
    await db.prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`)
      .bind('enquiry:intake:claim:' + id, expired, nowIso).run();
  } catch { /* marker hygiene never fails intake */ }
}

export async function runVisionIntake(
  env: Record<string, unknown>,
  store: EnquiryStore,
  id: string,
  onStage?: (stage: 'split' | 'classified') => void | Promise<void>,
  /** Force a single provider leg (bulk backfills — skips the rest of the chain). */
  forceProvider?: string,
): Promise<{ lines: any[]; provider: string } | null> {
  let enquiry: any;
  try { enquiry = await store.getEnquiry(id); } catch (e: any) {
    // Never die silently here — a dropped initial read used to masquerade as
    // "kick never fired" with zero log output. Surface it for `wrangler tail`.
    console.error(`[vision-intake] ${id}: initial read failed (${String(e?.message ?? e).slice(0, 160)}) — intake aborted`);
    return null;
  }
  if (!enquiry) {
    console.error(`[vision-intake] ${id}: row not found — intake aborted`);
    return null;
  }

  const gateway = getGateway(env as any);
  // Single AI gateway chain (Setting `ai:providers` order). forceProvider
  // pins one leg (bulk backfills — no failover).
  const chain = await resolveAiChain(env as any, forceProvider);
  if (chain.length === 0) {
    console.warn(`[vision-intake] no AI provider configured${forceProvider ? ` (forced '${forceProvider}' has no key)` : ''} — skipping`);
    return null;
  }

  // Determine text to split: aiBulkText (Add via AI) takes precedence, otherwise description.
  const items: any[] = Array.isArray(enquiry.items) ? enquiry.items : [];
  const aiBulkText = items.filter((it: any) => it?.aiPending === true).map((it: any) => String(it?.spec ?? '').trim()).filter(Boolean).join('\n\n').slice(0, 3000);
  const text = aiBulkText
    ? `New items to split (ignore everything else):\n${aiBulkText.slice(0, 3000)}`
    : `Enquiry text:\n${String(enquiry.description || '').slice(0, 3000)}`;

  // Collect images: enquiry-level imageUrls (string[] data-URI/https) + per-item media (cap 4)
  const rawImageUrls: any = (enquiry as any).imageUrls ?? (enquiry as any).enquiryImages;
  const enquiryImages: string[] = Array.isArray(rawImageUrls)
    ? rawImageUrls.map((m: any) => typeof m === 'string' ? m : String(m?.url ?? '')).filter(Boolean)
    : [];
  const itemImages: string[] = [];
  for (const it of items) for (const m of (it.media || [])) if (m?.url) itemImages.push(String(m.url));
  // Add-via-AI / additional-requirement re-run: the prompt says "ignore
  // everything else", so old enquiry photos must not be re-described (their
  // lines would merge in as duplicates). Only media attached to the pending
  // items themselves is in scope; full photo context applies to the
  // description-based pass only.
  const pendingMedia: string[] = [];
  if (aiBulkText) {
    for (const it of items) {
      if (it?.aiPending !== true) continue;
      for (const m of (it.media || [])) if (m?.url) pendingMedia.push(String(m.url));
    }
  }
  const allImages = (aiBulkText ? pendingMedia : [...enquiryImages, ...itemImages]).slice(0, 4);
  const content = buildVisionUserContent(text, allImages, 4) as any;
  const attachedImgs = Array.isArray(content) ? content.filter((b: any) => b && b.type === 'image_url').length : 0;
  if (allImages.length > 0 && attachedImgs === 0) {
    console.log(`[vision-intake] ${id}: WARNING ${allImages.length} image(s) present but none attached to vision call`);
  }

  let routed: any = null;
  let lastErr: any = null;
  let successLeg = chain[0];
  // Content-drop gate (Oct 2026: ~half of runs across 3 days persisted
  // names-only lines — client-written sizes/quantities never reached any
  // dashboard). A weak provider sometimes "splits" names while dropping every
  // measurable field. Detected by LENGTH, not regex: a line whose verbatim is
  // substantially longer than name+qty+dims+spec lost content in transit.
  // Dropped runs retry on the next provider immediately (same as 1015/429);
  // if every provider drops, the best attempt still persists (never the
  // worst), and the drop is logged for `wrangler tail`.
  const countDroppedLines = (rawLines: any[]): { dropped: number; total: number } => {
    let dropped = 0, total = 0;
    for (const l of (Array.isArray(rawLines) ? rawLines : [])) {
      const name = String(l?.name ?? l?.verbatim ?? '').trim();
      if (!name) continue;
      total++;
      const kept = String(l?.name ?? '').length + String(l?.qty ?? '').length
        + String(l?.dims ?? '').length + String(l?.spec ?? '').length;
      const verbatim = String(l?.verbatim ?? '').length;
      // Numbering/separators account for ~a dozen chars; beyond that, content died.
      if (verbatim > kept + 12) dropped++;
    }
    return { dropped, total };
  };
  let bestRouted: any = null;
  let bestProvider = '';
  let bestDropped = Number.POSITIVE_INFINITY;
  let bestTotal = 0;
  let acceptedDropped = 0;
  // Try each provider in chain until one succeeds.
  outer: for (const leg of chain) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        routed = await gateway.completeJsonStream<any>({
          messages: [{ role: 'system', content: ROUTER_SYSTEM }, { role: 'user', content }],
          temperature: 0, json: true, provider: leg.provider, ...(leg.model ? { model: leg.model } : {}),
          timeoutMs: INTAKE_CALL_TIMEOUT_MS,
          ttftMs: 45_000,
          totalTimeoutMs: INTAKE_TOTAL_TIMEOUT_MS,
          maxAttempts: 2,
          // Splitting lines needs no chain-of-thought — thinking tokens are
          // billed output with zero UI use on this path.
          reasoningOff: true,
        });
        const gate = countDroppedLines((routed as any)?.lines);
        if (gate.total > 0 && gate.dropped > 0 && gate.dropped / gate.total >= 0.5) {
          console.log(`[vision-intake] ${id}: provider=${leg.provider} attempt ${attempt + 1}/2 dropped content (${gate.dropped}/${gate.total} lines names-only) — trying next provider`);
          if (!bestRouted || gate.dropped < bestDropped || (gate.dropped === bestDropped && gate.total > bestTotal)) {
            bestRouted = routed; bestProvider = leg.provider; bestDropped = gate.dropped; bestTotal = gate.total;
          }
          routed = null;
          lastErr = new Error('router-dropped-content');
          break; // next provider (don't hammer the same weak one)
        }
        acceptedDropped = gate.dropped;
        lastErr = null;
        successLeg = leg;
        break outer;
      } catch (e: any) {
        lastErr = e;
        const msg = String(e?.message ?? e);
        const is429 = isRateLimited(e);
        console.log(`[vision-intake] ${id}: provider=${leg.provider} attempt ${attempt + 1}/2 failed (${msg.slice(0, 120)})`);
        if (is429) {
          // For 429, try next provider immediately (don't hammer same provider)
          break;
        }
        if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
      }
    }
  }
  // Every provider dropped content: persist the best attempt, never the worst
  // (a partial split still beats names-only poison — and the next edit
  // re-runs intake cleanly). Logged so dropped runs stay visible in tail.
  if (!routed && bestRouted) {
    routed = bestRouted;
    const best = chain.find((l) => l.provider === bestProvider) ?? chain[0];
    if (best) successLeg = best;
    acceptedDropped = bestDropped;
    lastErr = null;
    console.warn(`[vision-intake] ${id}: all providers dropped content — persisting best attempt (${bestProvider}, ${bestDropped}/${bestTotal} lines names-only)`);
  }
  if (lastErr && !routed) {
    const is429 = isRateLimited(lastErr);
    if (is429) {
      console.warn(`[vision-intake] ${id}: all providers rate-limited (${chain.map((l) => l.provider).join('→')}) — writing empty intake so UI unsticks; NO done marker, so the 15-min intake-sweep retries`);
      try {
        await cacheSet(`enquiry:intake:${id}`, { at: new Date().toISOString(), suggestions: [], missing: [], candidates: [] }, 7 * 24 * 60 * 60 * 1000);
      } catch {}
      await releaseClaim(env, id);
    } else {
      console.error(`[vision-intake] ${id}: vision failed on all providers ${chain.join('→')}: ${String(lastErr?.message ?? lastErr).slice(0, 300)}`);
    }
    if (is429) return null;
    try { await cacheSet(`enquiry:intake:${id}`, { at: new Date().toISOString(), suggestions: [], missing: [], candidates: [] }, 7 * 24 * 60 * 60 * 1000); } catch {}
    // Terminal failure (non-429): NEVER leave aiPending set with no retry.
    // Clear the flags (raw items stay, same as the zero-lines path) and mark
    // done so the UI stops spinning. Re-read fresh first — the row may have
    // been edited during the vision call and a stale write must not clobber it.
    try {
      const { applyIntakeBulkResult } = await import('../update');
      await mutateEnquiry(store, id, (row) => {
        const cleared = (applyIntakeBulkResult as any)(row.items ?? [], []);
        return cleared && { items: cleared };
      });
    } catch (e: any) { console.error(`[vision-intake] ${id}: could not clear the pending rows: ${e?.message}`); }
    // No done marker on a failed run: "done" means "this row has been
    // processed". Stamping it here is what made a dead pool look finished —
    // a 503 storm marked every fresh enquiry done with zero items, and the
    // sweeper (done >= updatedAt ⇒ skip) then ignored it forever. Releasing
    // the claim instead lets the next tick retry, after the 10-min back-off.
    await releaseClaim(env, id);
    console.warn(`[vision-intake] ${id}: all providers failed (${chain.map((l) => l.provider).join('→')}) — left unmarked so the 15-min intake-sweep retries`);
    return null;
  }
  if (!routed || !Array.isArray(routed.lines) || routed.lines.length === 0) {
    console.log(`[vision-intake] ${id}: router returned 0 lines (lead: ${JSON.stringify(routed?.lead || {}).slice(0, 300)})`);
    // Still write empty intake so UI doesn't spin forever on this id
  }
  const lines = (Array.isArray(routed.lines) ? routed.lines : []).slice(0, MAX_INTAKE_ITEMS).map((l: any) => ({
    verbatim: String(l.verbatim || l.spec || l.name || '').slice(0, 500),
    name: String(l.name || l.verbatim || '').slice(0, 300),
    qty: String(l.qty || '').slice(0, 120),
    dims: String(l.dims || '').slice(0, 500),
    spec: String(l.spec || '').slice(0, 2000),
    category: String(l.category || 'Uncategorized').slice(0, 120),
  })).filter((l: any) => l.verbatim || l.qty || l.dims || l.spec || l.name);

  const leadRaw = (routed.lead && typeof routed.lead === 'object') ? routed.lead : {};
  const fields: Record<string, string> = {};
  for (const f of ['clientCompany', 'contactName', 'contactEmail', 'contactPhone', 'location', 'sourceLead']) {
    const v = String((leadRaw as any)[f] ?? '').trim().slice(0, 300);
    if (v) fields[f] = v;
  }

  // ── Phase 1: persist the SPLIT immediately so dashboards render the items
  // the moment the router succeeds — classification + spec-check (below)
  // stream afterwards via a second write + event, instead of holding the
  // whole save hostage. Split fields only (name/qty/spec/verbatim/lineId);
  // category/kyp*/productId merge in phase 2. Every split row carries a
  // stable `lineId` so phase 2 pairs stored rows to this run without any
  // name-based matching.
  const tSplit = Date.now();
  // Phase 1 keeps the client's product wording as `name`, the exact wording
  // as `verbatim`, and dims + spec together in `spec` — sizes/dimensions
  // belong in the specification detail, never in the item name.
  // `composeSplitItem` also recovers details (including grade prefixes) left
  // only in verbatim when the model omitted them from dims/spec.
  const splitItems = lines.map((l: any) => ({ ...composeSplitItem(l), lineId: newLineId() }));
  // RETIRED: Pinecone price-memory removed — pricing comes exclusively from
  // live product-line VendorRates via the sales chat tools. Suggestions and
  // candidates stay empty; the KV shape is unchanged for the sales UI.
  const suggestions: any[] = [];
  const candidates: any[] = [];
  const { applyIntakeBulkResult } = await import('../update');
  // Merged onto the row as it is NOW, not as it was before the AI read it:
  // the read-then-write used to erase lines and rates saved in between.
  const mergeSplit = (existing: any): Record<string, any> => {
    const updates: Record<string, any> = {};
    for (const f of ['title', 'clientCompany', 'contactName', 'contactEmail', 'contactPhone', 'location', 'sourceLead'] as const) {
      const v = String((fields as any)[f] ?? '').trim();
      if (!v || String(existing[f] ?? '').trim()) continue;
      if (f === 'sourceLead' && /sales|lead\s*of|agent/i.test(v)) continue;
      (updates as any)[f] = v.slice(0, 300);
    }
    const existingItems = Array.isArray(existing.items) ? existing.items : [];
    if (existingItems.length === 0 && splitItems.length > 0) {
      (updates as any).items = splitItems.slice(0, MAX_INTAKE_ITEMS).map((it: any) => ({
        name: it.name, qty: it.qty, spec: it.spec, media: [], verbatim: it.verbatim, lineId: it.lineId,
      }));
    } else if (existingItems.length > 0) {
      // NOTE: no `splitItems.length > 0` guard — on zero router lines the helper
      // clears the aiPending flags (raw items stay) so a spent job can never
      // wedge the row, per its contract. Null = no pending block, keep as-is.
      // Category/kyp keys are absent here by construction (phase-2 merges them),
      // so phase-1 rows read "unclassified" until the second write lands.
      const merged: any = (applyIntakeBulkResult as any)(existingItems, splitItems);
      if (merged) (updates as any).items = merged;
      else console.log(`[vision-intake] ${id}: ${splitItems.length} lines discarded, no aiPending item stored`);
    }
    if (String((existing as any)?.rateStatus ?? '') === 'finalized') {
      const mergedItems = Array.isArray((updates as any).items) ? (updates as any).items : existingItems;
      const loop = mergedItems.filter((it: any) => !it?.specIssue && !it?.rateAvailable && !it?.internalRates);
      const done = loop.filter((it: any) => it?.finalRate !== undefined && it?.finalRate !== null && Number.isFinite(Number(it?.finalRate)));
      const loopDone = loop.length === 0 ? mergedItems.length > 0 : done.length === loop.length;
      if (!loopDone) (updates as any).rateStatus = 'rates_received';
    }
    return updates;
  };
  try {
    await mutateEnquiry(store, id, mergeSplit);
  } catch (e: any) {
    // Not saved: never mark it done. The intake sweep retries.
    console.error(`[vision-intake] ${id}: split not saved, will retry: ${e?.message}`);
    await releaseClaim(env, id);
    return null;
  }
  try {
    await cacheSet(`enquiry:intake:${id}`, {
      at: new Date().toISOString(),
      suggestions: suggestions.slice(0, 25),
      missing: [],
      candidates: candidates.slice(0, 10),
    }, 7 * 24 * 60 * 60 * 1000);
  } catch {}
  try { await onStage?.('split'); } catch { /* stage signal never fails the run */ }
  console.log(`[vision-intake] ${id}: phase-1 split persisted (${splitItems.length} lines, ${Date.now() - tSplit}ms since router)`);

  // ── Phase 2: classify eligible stored rows (Uncategorized/unclassified).
  // Bounded batches through the shared AI resolver + spec checker so a large
  // enquiry never sits in one giant call; the stable `lineId` + snapshot
  // signature pair each row to its fresh copy and guard mid-flight user edits
  // before the merge. Only category/kyp*/productId/loops are written.
  const tClass = Date.now();
  try {
    const storedNow: any = await store.getEnquiry(id).catch(() => null);
    const storedItems: any[] = Array.isArray(storedNow?.items) ? storedNow.items : [];
    const isEligible = (it: any): boolean => {
      if (it?.classificationMarked === 'unclassified') return false;
      const cat = it?.category;
      return !((cat !== undefined && cat !== 'Uncategorized') || it?.kypComplete !== undefined);
    };
    const snapshot = storedItems.map((it) => itemSnapshot(it));
    const eligibleIdx: number[] = [];
    storedItems.forEach((it: any, i: number) => { if (isEligible(it)) eligibleIdx.push(i); });
    const resolveInputs = eligibleIdx.map((i) => ({
      productId: storedItems[i]?.productId,
      name: storedItems[i]?.name,
      spec: storedItems[i]?.spec,
      qty: storedItems[i]?.qty,
      verbatim: storedItems[i]?.verbatim,
    }));
    const resolutions = resolveInputs.length > 0
      ? await mapInBatches(resolveInputs, PHASE2_BATCH, (batch) =>
          resolveCatalogue(env, batch, { forceProvider }) as Promise<any[]>)
      : [];
    const cats: string[] = storedItems.map(() => 'Uncategorized');
    const kypItems: (string | undefined)[] = storedItems.map(() => undefined);
    const productIds: (string | undefined)[] = storedItems.map(() => undefined);
    const inferred: ({ id: string; name: string; category: string }[] | undefined)[] = storedItems.map(() => undefined);
    eligibleIdx.forEach((si, k) => {
      const r = resolutions[k];
      cats[si] = r?.product?.category ?? 'Uncategorized';
      kypItems[si] = r?.product?.name ?? undefined;
      productIds[si] = r?.product?.id ?? undefined;
      if (!r?.product && (r?.suggestions?.length ?? 0) > 0) {
        inferred[si] = (r.suggestions ?? []).slice(0, 5).map((s) => ({ id: s.id, name: s.name, category: s.category }));
      }
    });
    const nResolved = resolutions.filter((r) => !!r?.product).length;
    const nExact = resolutions.filter((r) => r?.source === 'exact').length;
    const nInferred = resolutions.filter((r) => !r?.product && (r?.suggestions?.length ?? 0) > 0).length;
    console.log(`[vision-intake] ${id}: resolve eligible=${eligibleIdx.length} exact=${nExact} ai=${nResolved - nExact} inferred=${nInferred} uncategorized=${eligibleIdx.length - nResolved}/${storedItems.length}`);
    // Phase 7b dual-write: nothing matchable = never worth quoting — record the
    // out-of-scope unqualified lead (insert-only, idempotent, never throws).
    if (lines.length > 0 && eligibleIdx.length > 0 && eligibleIdx.length === storedItems.length && nResolved === 0) {
      try {
        const { mirrorAiIntakeReject } = await import('../../core/leads');
        await mirrorAiIntakeReject(id, lines.map((l: any) => String(l?.verbatim ?? '')));
      } catch { /* non-fatal */ }
    }

    // Call-2.5 — spec completeness per resolved item (one batched LLM call).
    // Required checklist comes from the LIVE KypGuide rows for each resolved
    // product (same source the sales chat's stepped form uses); a failed check
    // marks all checkable as incomplete but never creates false AI flags.
    // Uncategorized / unresolved items get no checklist and no flags.
    const guideCache = new Map<string, RequiredSpecQuestion[]>();
    async function liveAttrs(productId: string): Promise<RequiredSpecQuestion[]> {
      if (guideCache.has(productId)) return guideCache.get(productId)!;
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
          .filter((g: RequiredSpecQuestion) => !!g.question);
      } catch { /* treat as no checklist */ }
      guideCache.set(productId, qs);
      return qs;
    }
    const perItemAttrs: RequiredSpecQuestion[][] = await Promise.all(storedItems.map(async (_it, i) => {
      const pid = productIds[i];
      if (!pid) return [];
      const raw = await liveAttrs(pid);
      // Conditional fallbacks like "If the client is unsure of the grade, request a picture..." are
      // not hard requirements when the primary spec is already given. Filter them from the
      // completeness gate so a fully-specified item can actually reach complete.
      return raw.filter((a) => {
        const low = a.question.toLowerCase();
        if (low.includes('if the client is unsure of the grade')) return false;
        if (low.includes('request a picture or a physical swatch')) return false;
        // Generic "request a picture" fallbacks that are conditional on not knowing the spec
        if (low.startsWith('if the client is unsure') && low.includes('request a picture')) return false;
        return true;
      });
    }));
    // kypMissing per row (subset of required_attributes that are still missing)
    let kypMissing: (string[] | undefined)[] = storedItems.map(() => undefined);
    let kypComplete: (boolean | undefined)[] = storedItems.map(() => undefined);
    // Only rows with a valid AI verdict become spec flags. A failed/malformed
    // check still marks completeness for the existing badges, but never raises
    // false "missing spec" flags.
    const missingSpecs: (RequiredSpecQuestion[] | undefined)[] = storedItems.map(() => undefined);
    const checkableIdx: number[] = [];
    storedItems.forEach((_it, i) => { if (productIds[i] && perItemAttrs[i].length > 0) checkableIdx.push(i); });
    if (checkableIdx.length > 0) {
      const checkBatch = async (batchIdxs: number[]): Promise<Array<{ ok: boolean; misses: number[] }>> => {
        const checksInput = batchIdxs.map((i, k) => {
          const specText = [storedItems[i]?.verbatim, storedItems[i]?.spec, storedItems[i]?.qty].filter(Boolean).join(' | ').slice(0, 800);
          const checklist = perItemAttrs[i].map((a, ai) => `${ai}. ${a.question}`).join('\n');
          return `Item ${k} spec: "${specText}"\nChecklist:\n${checklist}`;
        }).join('\n\n---\n\n');
        try {
          const raw = await runSpecCheckRaw(env, checksInput, {
            provider: successLeg.provider,
            ...(successLeg.model ? { model: successLeg.model } : {}),
            timeoutMs: INTAKE_CALL_TIMEOUT_MS,
            totalTimeoutMs: INTAKE_TOTAL_TIMEOUT_MS,
          });
          const checks = Array.isArray(raw?.checks) ? raw.checks : null;
          if (!checks) return batchIdxs.map(() => ({ ok: false, misses: [] }));
          return batchIdxs.map((_lineIdx, k) => {
            const c = checks[k];
            const hasVerdict = !!c && Array.isArray(c.missing);
            return { ok: hasVerdict, misses: hasVerdict ? c.missing : [] };
          });
        } catch {
          return batchIdxs.map(() => ({ ok: false, misses: [] }));
        }
      };
      const verdicts = await mapInBatches(checkableIdx, PHASE2_BATCH, checkBatch);
      checkableIdx.forEach((lineIdx, k) => {
        const verdict = verdicts[k];
        const c = verdict && verdict.ok ? { missing: verdict.misses } : null;
        if (!c || !Array.isArray(c.missing)) {
          kypMissing[lineIdx] = perItemAttrs[lineIdx].map((m) => m.question);
          kypComplete[lineIdx] = false;
          return;
        }
        const idxs: number[] = c.missing
          .map((n: any) => Number(n))
          .filter((n: number) => Number.isFinite(n) && n >= 0 && n < perItemAttrs[lineIdx].length);
        let missing = idxs.map((n) => perItemAttrs[lineIdx][n]).filter(Boolean);
        // Deterministic fix for the micron/flour alternative: the single checklist entry covers
        // "micron opening if known, else flour type". If spec already has "micron 80" or
        // "maida"/"suji"/"rava"/"bran"/"chokar", that entry is satisfied regardless of LLM.
        const hay = [storedItems[lineIdx]?.verbatim, storedItems[lineIdx]?.spec, storedItems[lineIdx]?.qty].join(' ').toLowerCase();
        missing = missing.filter((m) => {
          const low = m.question.toLowerCase();
          if (low.includes('micron opening') && low.includes('flour it is sifting')) {
            if (hay.includes('micron') || hay.includes('maida') || hay.includes('suji') || hay.includes('rava') || hay.includes('bran') || hay.includes('chokar')) return false;
          }
          return true;
        });
        kypMissing[lineIdx] = missing.map((m) => m.question);
        kypComplete[lineIdx] = missing.length === 0;
        if (Array.isArray(c.missing)) missingSpecs[lineIdx] = missing;
      });
    }
    // Resolved rows with empty checklist (should not happen) → complete;
    // unresolved rows stay undefined.
    storedItems.forEach((_it, i) => {
      if (!productIds[i]) { kypMissing[i] = undefined; kypComplete[i] = undefined; return; }
      if (kypMissing[i] === undefined) {
        kypMissing[i] = [];
        kypComplete[i] = true;
      }
    });
    const nComplete = kypComplete.filter((v) => v === true).length;
    const nIncomplete = kypComplete.filter((v) => v === false).length;
    if (checkableIdx.length > 0) console.log(`[vision-intake] ${id}: spec-check complete=${nComplete} incomplete=${nIncomplete}/${checkableIdx.length}`);

    // Merge onto a FRESH read: pair eligible rows by stable lineId (index
    // fallback only for legacy rows with no lineId at the same slot) and skip
    // any row whose snapshot signature changed or that was classified
    // concurrently — a mid-flight user edit is never clobbered.
    const flagNow = new Date().toISOString();
    let applied = 0;
    let flagged = 0;
    let freshItems: any[] = [];
    await mutateEnquiry(store, id, (freshNow) => {
      applied = 0;
      flagged = 0;
      freshItems = Array.isArray(freshNow?.items) ? freshNow.items : [];
      const freshMerge = new Map<number, number>();
      eligibleIdx.forEach((si) => {
        const orig = storedItems[si];
        const lid = String(orig?.lineId ?? '');
        let fi = -1;
        if (lid) fi = freshItems.findIndex((x: any) => String(x?.lineId ?? '') === lid);
        else {
          const cand = freshItems[si];
          if (cand && String(cand?.lineId ?? '') === '') fi = si;
        }
        if (fi < 0) return;
        const freshIt = freshItems[fi];
        if (itemSnapshot(freshIt) !== snapshot[si]) return;
        if (!isEligible(freshIt)) return;
        freshMerge.set(fi, si);
      });
      const mergedItems = freshItems.map((it: any, fi: number) => {
        const li = freshMerge.get(fi);
        if (li === undefined) return it;
        applied++;
        const beforeLoops = Array.isArray((it as any)?.loops) ? (it as any).loops : [];
        const loops = mergeAiSpecFlags(beforeLoops, missingSpecs[li] ?? [], flagNow);
        flagged += Math.max(0, loops.length - beforeLoops.length);
        // Re-intake completeness follows the open AI flags: an answered or
        // withdrawn flag must not be reopened or counted as missing again.
        const progress = aiSpecProgress(loops);
        return {
          ...(it as any),
          category: cats[li] || 'Uncategorized',
          kypItem: kypItems[li],
          productId: productIds[li],
          aiInferredProducts: productIds[li] ? undefined : inferred[li],
          classificationMarked: productIds[li] ? undefined : (it as any).classificationMarked,
          kypMissing: progress ? progress.kypMissing : kypMissing[li],
          kypComplete: progress ? progress.kypComplete : kypComplete[li],
          loops,
        };
      });
      return applied > 0 ? { items: mergedItems } : null;
    });
    if (applied > 0) {
      console.log(`[vision-intake] ${id}: phase-2 classification merged onto ${applied}/${freshItems.length} stored rows${flagged ? ` · ${flagged} AI spec flag(s)` : ''} (${Date.now() - tClass}ms)`);
    } else {
      console.log(`[vision-intake] ${id}: phase-2 classification matched 0 eligible stored rows (drifted?) — leaving split as-is`);
    }
  } catch (e: any) {
    console.error(`[vision-intake] ${id}: classification not saved: ${e?.message}`);
    // Never leave phase-1 rows on the "classifying…" chip forever: mark them
    // Uncategorized (editable, re-classifiable) as a terminal fallback.
    try {
      await mutateEnquiry(store, id, (freshNow) => {
        const items = Array.isArray(freshNow?.items) ? freshNow.items : [];
        let touched = 0;
        const next = items.map((it: any) => {
          if (it?.category !== undefined || it?.kypComplete !== undefined) return it;
          touched++;
          return { ...it, category: 'Uncategorized' };
        });
        return touched > 0 ? { items: next } : null;
      });
    } catch { /* fallback write is best-effort */ }
  }
  try {
    await cacheSet(`enquiry:intake:${id}`, {
      at: new Date().toISOString(),
      suggestions: suggestions.slice(0, 25),
      missing: [],
      candidates: candidates.slice(0, 10),
    }, 7 * 24 * 60 * 60 * 1000);
  } catch {}
  try { await onStage?.('classified'); } catch { /* stage signal never fails the run */ }
  // Mark done/claim markers so the old runner queue skips this id
  try {
    const db: any = (env as any)?.DB;
    if (db) {
      const nowIso = new Date().toISOString();
      // Phase-2 (classification) updates the row after phase-1, so a marker
      // copied from `updated` stays older than the row and the 15-min sweep
      // reads a finished intake as unprocessed. Stamp after the final write.
      const doneAt = nowIso;
      const expired = new Date(Date.now() - 10 * 60 * 1000 - 1000).toISOString();
      const INTAKE_DONE = 'enquiry:intake:done:';
      const INTAKE_CLAIM = 'enquiry:intake:claim:';
      await db.batch([
        db.prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`).bind(INTAKE_DONE + id, doneAt, nowIso),
        db.prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`).bind(INTAKE_CLAIM + id, expired, nowIso),
      ]);
    }
  } catch {}
  console.log(`[vision-intake] ${id}: provider=${successLeg.provider} items=${lines.length} dropped=${acceptedDropped} fields=${Object.keys(fields).join(',') || 'none'} fallbackChain=${chain.map((l) => l.provider).join('→')}`);
  // Returned for diagnostics (debug endpoint) — callers otherwise ignore it.
  return { lines, provider: successLeg.provider };
}
