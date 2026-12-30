// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/estimate-mirror.ts — local quotations → `Estimate` rows.
//
// WHY (founder ask 2026-12-17, "leaderboard is not getting updated"): the
// Sales leaderboard (wins / ₹ / open pipeline / risk / call tags) still reads
// the legacy `Estimate` table, which nothing has fed since the Zoho sync was
// retired on 2026-12-16. A quotation made, accepted or declined in the app
// therefore never reached the board. Every quotation write now projects
// itself onto ONE Estimate row, so every Estimate consumer keeps working
// unchanged until it is repointed at `core_quote` directly.
//
//   row id   Zoho-backfilled quote → its original estimate (`zq-<id>` → `<id>`)
//            app quote             → `cq:<quote id>` (never collides with Zoho)
//   status   draft|issued → draft · sent · accepted · declined
//            Status moves go through `applyStatusUpdates` — the ONE writer of
//            Estimate.status — so acceptedAt / declinedAt are stamped and the
//            close ledger is credited exactly as a Zoho flip used to.
//   owner    createdBy = the enquiry's assigned agent, region = the quote's.
//
// `healQuoteEstimates` (15-min cron) re-projects any quotation whose row is
// missing or whose status drifted — the backfill and the safety net in one.
// Never throws to the caller: a failed mirror must not fail the quote write.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { istDayKey } from '../enquiries/types';
import { isLeadOwnerId } from '../enquiries/lead-owners';
import type { CoreQuote, QuoteStatus } from './types';

/** The Estimate row a quotation projects onto. */
export function mirrorEstimateId(q: Pick<CoreQuote, 'id' | 'zohoEstimateId'>): string {
  const z = String(q.zohoEstimateId ?? '').trim();
  return z ? z.replace(/^zq-/, '') : `cq:${q.id}`;
}

/** SQL counterpart of mirrorEstimateId for bulk reads (core_quote AS cq). */
export const MIRROR_ESTIMATE_ID_SQL = `CASE
  WHEN COALESCE(TRIM(cq.zohoEstimateId), '') = '' THEN 'cq:' || cq.id
  WHEN TRIM(cq.zohoEstimateId) GLOB 'zq-*' THEN substr(TRIM(cq.zohoEstimateId), 4)
  ELSE TRIM(cq.zohoEstimateId) END`;

/** Estimate status for a quotation status (Zoho's vocabulary). */
export function estimateStatusFor(s: QuoteStatus | string): string {
  return s === 'draft' || s === 'issued' ? 'draft' : String(s || 'draft');
}

/** Same close bucket on both sides (Zoho also wrote confirmed/invoiced). */
function sameStatus(estimate: string, quote: string): boolean {
  const e = String(estimate ?? '').toLowerCase();
  const q = estimateStatusFor(quote);
  if (q === 'accepted') return e === 'accepted' || e === 'confirmed' || e === 'invoiced';
  return e === q;
}

async function ownerOf(enquiryId: string): Promise<string> {
  if (!enquiryId) return '';
  const e: any = await (prisma as any).enquiry.findUnique({ where: { id: enquiryId }, select: { assignedAgentId: true } }).catch(() => null);
  const agent = String(e?.assignedAgentId ?? '').trim();
  if (!agent) return '';
  return (await isLeadOwnerId(prisma as any, agent).catch(() => false)) ? agent : '';
}

function headerOf(q: CoreQuote) {
  return {
    estimateNumber: String(q.quoteNo ?? ''),
    customerName: String(q.clientName || q.contactName || ''),
    total: Number(q.total ?? 0) || 0,
    contactName: String(q.contactName ?? '') || null,
    contactPhone: String(q.contactPhone ?? '') || null,
    contactEmail: String(q.contactEmail ?? '') || null,
    location: String(q.shipAddress ?? '').slice(0, 200) || null,
  };
}

/** Project one quotation onto its Estimate row. Returns true when it wrote. */
export async function mirrorQuoteToEstimate(q: CoreQuote | null | undefined): Promise<boolean> {
  if (!q?.id) return false;
  try {
    const estimateId = mirrorEstimateId(q);
    const fromZoho = !!String(q.zohoEstimateId ?? '').trim();
    const model: any = (prisma as any).estimate;
    const prev: any = await model.findUnique({ where: { estimateId }, select: { estimateId: true, status: true, createdBy: true, region: true } }).catch(() => null);
    let wrote = false;
    if (!prev) {
      // Created on the open status; a close status follows through the status
      // writer below so its won/lost day and ledger credit are stamped.
      const createdBy = await ownerOf(String(q.enquiryId ?? ''));
      await model.create({
        data: {
          estimateId, ...headerOf(q),
          date: istDayKey(new Date(q.createdAt || Date.now())),
          status: estimateStatusFor(q.status) === 'draft' ? 'draft' : 'sent',
          lastSyncTime: new Date(), organizationId: '', region: String(q.region ?? ''),
          createdBy: createdBy || null, detailsCaptured: true,
        },
      });
      wrote = true;
    } else if (!fromZoho) {
      // App quotes keep their header in step (items edited → total moves).
      // Region follows the quote (itself customer-derived) — customer always wins.
      const data: Record<string, unknown> = { ...headerOf(q), lastSyncTime: new Date(), region: String(q.region ?? '') };
      if (!prev.createdBy) { const by = await ownerOf(String(q.enquiryId ?? '')); if (by) data.createdBy = by; }
      await model.update({ where: { estimateId }, data });
      wrote = true;
    }
    const current = prev ? String(prev.status ?? '') : (estimateStatusFor(q.status) === 'draft' ? 'draft' : 'sent');
    if (!sameStatus(current, q.status)) {
      const { applyStatusUpdates } = await import('../estimates/status-sync');
      await applyStatusUpdates([{ estimateId, status: estimateStatusFor(q.status) }]);
      // The status writer stamps TODAY; a heal that runs later must keep the
      // quotation's real won/lost day (the board's period filters read it).
      const day = (iso: string) => (iso ? istDayKey(new Date(iso)) : '');
      const fix: Record<string, unknown> = {};
      if (q.status === 'accepted' && day(q.acceptedAt)) fix.acceptedAt = day(q.acceptedAt);
      if (q.status === 'declined' && day(q.declinedAt)) fix.declinedAt = day(q.declinedAt);
      if (Object.keys(fix).length) await model.update({ where: { estimateId }, data: fix }).catch(() => null);
      wrote = true;
    }
    if (wrote) {
      const { invalidateDerivedEstimateCaches } = await import('../../shared/estimates-cache');
      await invalidateDerivedEstimateCaches().catch(() => {});
    }
    return wrote;
  } catch (e: any) {
    console.warn('[core-quote] estimate mirror failed', q?.quoteNo, e?.message ?? e);
    return false;
  }
}

/** Quotations whose Estimate row is missing or whose status drifted —
 *  app quotes plus any Zoho-backfilled quote touched in the app since the
 *  sync was retired. One read; ≤`cap` mirrors per tick. */
export async function healQuoteEstimates(d1: any, cap = 40): Promise<{ scanned: number; mirrored: number }> {
  const sql = `SELECT cq.id, cq.status, e.status AS estStatus, e.estimateId AS estId FROM core_quote cq
    LEFT JOIN "Estimate" e ON e.estimateId = ${MIRROR_ESTIMATE_ID_SQL}
    WHERE cq.zohoEstimateId = '' OR cq.updatedAt >= '2026-12-16'`;
  const rows: any[] = ((await d1.prepare(sql).all().catch(() => ({ results: [] })))?.results ?? []) as any[];
  const drift = rows.filter((r) => !r.estId || !sameStatus(String(r.estStatus ?? ''), String(r.status ?? ''))).slice(0, cap);
  let mirrored = 0;
  if (drift.length) {
    const { getQuote } = await import('./store');
    for (const r of drift) {
      const q = await getQuote(d1, String(r.id)).catch(() => null);
      if (await mirrorQuoteToEstimate(q)) mirrored++;
    }
  }
  return { scanned: rows.length, mirrored };
}
