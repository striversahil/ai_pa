// queues.ts — queue predicates: THE single backend source of truth for which
// enquiry sits in which dashboard queue.
//
// Mirrors `founder-os_frontend/src/enquiry/queue.ts` (frontend copy for
// instant client-side filtering). Keep them in sync: both files carry the
// same function names + semantics. If the rule changes, change it here AND
// there together.
//
// Pipeline recap:
//   Sales creates (rate_pending) → Procurement quotes (rates_received) →
//   Management decides (finalized) → Sales marks sent. `procurementSubmittedAt`
//   is the explicit "Enquiry Concluded" handoff; `rateAvailable` /
//   `internalRates` are per-item bypasses, open spec records are holds.
import type { Enquiry, EnquiryItem } from "./types";

type ItemRateShape = Pick<EnquiryItem, "rateAvailable" | "internalRates" | "rates"> & { notAvailable?: boolean };
type ItemDecisionShape = Pick<EnquiryItem, "rateAvailable" | "internalRates" | "rates" | "finalRate"> & { notAvailable?: boolean };
type EnquiryShape = Pick<Enquiry, "items"> & { procurementSubmittedAt?: string };

/** Loop-eligible for Procurement: unavailable, not internal, unquoted or re-requested. */
export function itemNeedsRates(it: ItemRateShape): boolean {
  return !it?.rateAvailable && !(it as any)?.notAvailable && openItemLoops(it, 'not_available').length === 0 && !it?.internalRates && (((it?.rates ?? []).length === 0) || openItemLoops(it, 'rates').length > 0);
}

/** Loop-eligible for Management: quoted/internal, undecided — rates-available
 *  normal flow not blocked. An OPEN spec ask keeps the line out of the
 *  decision bucket (it reads Fix spec / Rates awaiting) — a spec still being
 *  fixed can never be priced. Mirrors `frontend/src/enquiry/queue.ts`. */
export function itemNeedsDecision(it: ItemDecisionShape): boolean {
  return !it?.rateAvailable && !(it as any)?.notAvailable
    && openItemLoops(it, 'spec').length === 0
    && ((((it as any)?.rates ?? []).length > 0) || (it as any)?.internalRates === true)
    && ((it as any)?.finalRate === undefined || (it as any)?.finalRate === null);
}

/** Sent-revision marker: management reopened a `sent` enquiry for additional
 *  scope (revise flow). While set, the row loops procurement → management →
 *  sent again — Zoho non-draft does NOT hold it terminal. Cleared on the next
 *  mark-as-sent. Mirrors `frontend/src/enquiry/queue.ts` — keep in sync. */
export function isSentReopened(e: { sentRevisionAt?: string }): boolean {
  return !!String((e as any)?.sentRevisionAt ?? "").trim();
}

/** Sales Lead Engine work queue (founder ask 2026-12-17): every enquiry that
 *  has no quotation yet, plus any reopened for revision. Quoted, won and lost
 *  rows are found by search only. A quoted row with an OPEN query joins the
 *  sales view on the client (threads live in their own table).
 *  mirror: frontend `EnquiryList.tsx` "Lead stage" = !quotationCreated (guard
 *  `sales-lead-queue`). */
export function isSalesPendingEnquiry(e: { rateStatus?: string | null; status?: string | null; sentRevisionAt?: string; zohoStatus?: string | null }): boolean {
  const st = String((e as any)?.status ?? '').toLowerCase();
  if (st === 'won' || st === 'lost') return false;
  if (isSentReopened(e as any)) return true;
  if (String((e as any)?.rateStatus ?? '') === 'sent') return false;
  const zs = String((e as any)?.zohoStatus ?? '').trim().toLowerCase();
  return !zs || zs === 'draft';
}

/** Explicit procurement handoff ("Enquiry Concluded"). */
export function isSubmitted(e: { procurementSubmittedAt?: string }): boolean {
  return !!String(e?.procurementSubmittedAt ?? "").trim();
}

import { openLoops, migrateItemLoops } from './loops';
import type { LoopKind, LoopParty } from './types';

/** Loops on an item, migrating legacy rows on the fly (pure). */
function loopsOf(it: any): import('./types').LoopRecord[] {
  const loops = Array.isArray((it as any)?.loops) ? (it as any).loops : [];
  if (loops.length > 0) return loops;
  return migrateItemLoops(it);
}

/** Open records on an item, optionally filtered by kind and/or holder. */
export function openItemLoops(it: any, kind?: LoopKind, holder?: LoopParty): import('./types').LoopRecord[] {
  return openLoops({ loops: loopsOf(it) }, kind, holder);
}

/** Fresh unquoted work reopens procurement Active even on concluded rows. */
export function hasFreshUnquotedWork(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => !it?.rateAvailable && !(it as any)?.notAvailable && openItemLoops(it, 'not_available').length === 0 && !it?.internalRates && openItemLoops(it, 'spec').length === 0
    && ((it?.rates ?? []).length === 0) && (it?.finalRate === undefined || it?.finalRate === null));
}

/** Bypassed items run no quoting loop (rateAvailable / notAvailable /
 *  internalRates) — asks on them strand (seen live: an open query sitting
 *  with management on a rate-available item, Enquiry No 18 - 13 NOV TL;
 *  an open not-available ask stranded on a rate-available line, Enquiry
 *  No 4 - 19 DEC TL). New asks are already refused in applyLoopOps;
 *  queues must also ignore the stranded opens so toggle-off restores them
 *  (same pattern as the spec-hold finalize gate). Mirror: frontend
 *  `src/enquiry/queue.ts`. */
function isBypassedItem(it: any): boolean {
  return !!it?.rateAvailable || !!(it as any)?.notAvailable || !!(it as any)?.internalRates;
}

/** Pending sales query held by PROCUREMENT (forwarded by management) —
 *  reopens the procurement Active queue even on concluded rows. Fresh asks
 *  land with management first and do NOT reopen procurement until forwarded. */
export function hasPendingVariationWork(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => !isBypassedItem(it) && openItemLoops(it, 'query', 'procurement').length > 0);
}

/** Any open sales query (needs action — with management or procurement). */
export function hasOpenQuery(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => !isBypassedItem(it) && openItemLoops(it, 'query').length > 0);
}

/** Open query currently held by one desk (Query tab state chips). */
export function hasRoutedQuery(e: Pick<Enquiry, "items">, withDesk: 'management' | 'procurement'): boolean {
  return ((e as any).items ?? []).some((it: any) => !isBypassedItem(it) && openItemLoops(it, 'query', withDesk).length > 0);
}

/** Resolved-query window for the Query tab's Resolved filter (days). */
/** Mirror: `frontend/src/enquiry/queue.ts` — change both together. */
export const QUERY_RESOLVED_DAYS = 30;

/** Answered query with no open query left (Resolved filter adjacent to
 *  Needs action). Windowed so the filter stays a recent-answers list. */
export function hasResolvedQuery(e: Pick<Enquiry, "items">, nowMs = Date.now()): boolean {
  if (hasOpenQuery(e)) return false;
  return ((e as any).items ?? []).some((it: any) =>
    loopsOf(it).some((l) => l.kind === 'query' && l.status === 'answered'
      && Number.isFinite(Date.parse(String(l.closedAt ?? '')))
      && nowMs - Date.parse(String(l.closedAt ?? '')) < QUERY_RESOLVED_DAYS * 86400 * 1000));
}

/** Pending not-available ask: procurement says material not available, awaiting management approval. */
export function hasPendingNotAvailableWork(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => !isBypassedItem(it) && openItemLoops(it, 'not_available').length > 0);
}

/** One fresh line is quotable even on a concluded row (card stays editable). */
export function isFreshQuotableItem(it: ItemDecisionShape): boolean {
  return !(it as any)?.rateAvailable && !(it as any)?.notAvailable && openItemLoops(it, 'not_available').length === 0 && !(it as any)?.internalRates && openItemLoops(it, 'spec').length === 0
    && (((it as any)?.rates ?? []).length === 0) && ((it as any)?.finalRate === undefined || (it as any)?.finalRate === null);
}

/** Zoho-cancelled requirement (client side): declined / void / cancelled /
 *  rejected. Dead rows never sit in Active — they conclude automatically
 *  (see the auto-stamp in worker/routes/enquiries.ts). Mirrors
 *  `founder-os_frontend/src/enquiry/queue.ts` — keep in sync. */
export function isZohoCancelledStatus(s: unknown): boolean {
  const v = String(s ?? '').toLowerCase().trim();
  if (!v) return false;
  return v.includes('declin') || v.includes('cancel') || v === 'void' || v.includes('reject');
}

/** Zoho-closed requirement: cancelled-like OR client-accepted. Both are
 *  terminal client decisions — procurement quoting is over. `sent` is NOT
 *  closed (estimate awaiting decision; concludes only once quotable work is
 *  done — see the conditional stamp in worker/routes/enquiries.ts). */
export function isZohoClosedStatus(s: unknown): boolean {
  const v = String(s ?? '').toLowerCase().trim();
  if (!v) return false;
  return isZohoCancelledStatus(v) || v.includes('accept');
}

/**
 * Procurement Active queue — the Sourcing Queue.
 *
 * FOUNDER DECISION 2026-11-21 (supersedes 2026-09-23 "Zoho not draft →
 * procurement done"): procurement owns an enquiry until they CONCLUDE it
 * themselves (`procurementSubmittedAt`, the "Enquiry Concluded" stamp).
 * Estimate status and Zoho's draft/sent state are NOT locks — they may keep
 * adding vendor quotes (including several quotes from the same vendor, and
 * late quotes after management finalized; a late quote reopens the decision
 * through applyLateQuoteReopen). The seller sending the estimate does not end
 * procurement's work; only their own conclusion does.
 *
 * The two exceptions are not locks but facts about the row:
 *   • no items yet — there is nothing to quote (it needs sales first);
 *   • the requirement is dead in Zoho (declined/void/cancelled/rejected or
 *     client-accepted = order placed) — quoting it is pointless.
 *
 * History is the exact complement, so every row is in exactly one tab.
 * Mirror: `founder-os_frontend/src/enquiry/queue.ts` — change both together.
 */
export function isProcurementPendingEnquiry(e: EnquiryShape): boolean {
  const items = (e as any).items ?? [];
  if (items.length === 0) return false;
  // Dead requirement (client cancelled / already accepted): nothing to quote.
  if (isZohoClosedStatus((e as any).zohoStatus)) return false;
  // A live procurement-held ask reopens a row they already concluded.
  if (hasPendingProcurementLoop(e as any)) return true;
  // Concluded by procurement = the way out of the working queue, but only for
  // the item set they concluded. A line added afterwards (sales append, AI
  // split) is fresh work the stamp never covered: without this the new line
  // was invisible to every desk and could never get a rate.
  if (isSubmitted(e)) return hasFreshUnquotedWork(e as any);
  return true;
}

/** Procurement History: concluded by procurement, or a dead requirement.
 *  Read-only in the UI — everything else stays editable in Active. */
export function isProcurementHistoryEnquiry(e: EnquiryShape): boolean {
  const items = (e as any).items ?? [];
  if (items.length === 0) return false;
  if (isZohoClosedStatus((e as any).zohoStatus)) return true;
  if (hasPendingProcurementLoop(e as any)) return false;
  // Same fresh-work exception as Active: History is the exact complement.
  if (isSubmitted(e)) return !hasFreshUnquotedWork(e as any);
  return false;
}

/** Review STAGE of an enquiry — `quote` once every item can be priced,
 *  `lead` while prices are still being acquired. Same boundary as the
 *  quotation product uses to offer "Create Quotation". Mirrors
 *  `frontend/src/enquiry/stage.ts#enquiryStage` — change both together
 *  (guard management-stage-split). */
export function enquiryStage(e: { items?: any[] | null; rateStatus?: string | null } | null | undefined): 'lead' | 'quote' {
  // SENT means the quotation is prepared (founder rule 2026-12-17): finance
  // may have dropped the rate fields of an item that went out, so item
  // pricing alone would claim a completed quotation was never priced.
  // Quotes in hand: 961 of 995 sent rows carry a core_quote; the other 34
  // hold no open query, so this never resurrects a closed row.
  if (String((e as any)?.rateStatus ?? '') === 'sent') return 'quote';
  const items = Array.isArray((e as any)?.items) ? (e as any).items : [];
  const quotable = (it: any): boolean => !!it && !it.notAvailable && (Number(it.finalRate) > 0 || it.rateAvailable === true);
  if (!items.some(quotable)) return 'lead';
  return items.every((it: any) => quotable(it) || it?.notAvailable === true) ? 'quote' : 'lead';
}

export function isManagementPendingEnquiry(e: EnquiryShape): boolean {
  const items = (e as any).items ?? [];
  // Open sent-revision loops again — Zoho non-draft does NOT hold it terminal.
  const reopened = isSentReopened(e as any);
  if (!reopened && String((e as any).rateStatus ?? '') === 'sent') return false;
  const zs = String((e as any).zohoStatus ?? '').trim().toLowerCase();
  if (!reopened && zs && zs !== 'draft') return false;
  // Decided items stay decided: quotes arriving after finalization keep the
  // committed rate (applyLateQuoteReopen) and never reopen the queue — plus
  // open not-available asks awaiting approval on a non-bypassed item. A
  // bypassed item (rateAvailable / notAvailable / internalRates) runs no
  // quoting loop, so a stranded open ask must not hold the row pending.
  return items.some((it: any) => itemNeedsDecision(it) || (!isBypassedItem(it) && openItemLoops(it, 'not_available').length > 0));
}

/** Open spec ask: procurement opened it and sales hasn't answered yet.
 *  Answered text lingers on the row (audit trail in the record) but must
 *  never block the queue, the chip, or conclude. Mirrors
 *  `frontend/src/enquiry/queue.ts`. */
export function isOpenSpecFlag(it: any): boolean {
  return openItemLoops(it, 'spec').length > 0;
}

/** Submit readiness: every quotable loop item carries ≥1 vendor rate. */
export function procurementSubmittable(e: Pick<Enquiry, "items">): { ok: boolean; reason: string } {
  const items = ((e as any).items ?? []) as any[];
  // Bypassed items (rateAvailable / internalRates / notAvailable) run no
  // quoting loop, so an open spec stranded on one (the bypass landed after
  // the ask) is invisible here — exactly like ratesCoverage/queues. Counting
  // it blocked "Enquiry Concluded" with "needs rates" on a quoted row
  // (Enquiry No 5 - 01 DEC TL, 2026-12-01).
  const flagged = items.filter((it: any) => !it?.rateAvailable && !(it as any)?.internalRates && !(it as any)?.notAvailable && openItemLoops(it, 'not_available').length === 0 && isOpenSpecFlag(it)).length;
  if (flagged > 0) return { ok: false, reason: `${flagged} item${flagged === 1 ? "" : "s"} awaiting sales spec fix` };
  // A procurement-held ask (management rate request, forwarded sales query)
  // must be answered before concluding — otherwise the stamp says "concluded"
  // while the live ask keeps the row in Active, and both chips contradict.
  const openAsks = items.filter((it: any) => hasPendingProcurementLoop({ items: [it] } as any)).length;
  if (openAsks > 0) return { ok: false, reason: `${openAsks} open ask${openAsks === 1 ? "" : "s"} — answer before concluding` };
  const loop = items.filter((it: any) => !isOpenSpecFlag(it) && !it?.rateAvailable && !(it as any)?.notAvailable && openItemLoops(it, 'not_available').length === 0 && !it?.internalRates);
  if (loop.length === 0) {
    const hasBypass = items.some((it: any) => it?.rateAvailable || (it as any)?.notAvailable || openItemLoops(it, 'not_available').length > 0 || it?.internalRates);
    if (hasBypass) return { ok: true, reason: "" };
    return { ok: false, reason: "No quotable items yet" };
  }
  const unrated = loop.filter((it: any) => (it?.rates ?? []).length === 0).length;
  if (unrated > 0) return { ok: false, reason: `${unrated} item${unrated === 1 ? "" : "s"} still need${unrated === 1 ? "s" : ""} vendor rates (or mark rate available / not available)` };
  return { ok: true, reason: "" };
}

/** Rates coverage (Management row badge): every loop item carries ≥1 vendor
 *  rate. True bypasses are EXCLUDED — rateAvailable, internalRates,
 *  notAvailable(+Requested). Open spec-held items are NOT excluded: they
 *  still have no rates, so they block green and surface as `held`.
 *  Mirrors frontend. */
export function ratesCoverage(e: Pick<Enquiry, "items">): { total: number; rated: number; complete: boolean; pending: string[]; held: number; heldNames: string[] } {
  const items = (e as any).items ?? [];
  const nameOf = (it: any): string => String(it?.name || `Item ${items.indexOf(it) + 1}`);
  const bypassed = (it: any): boolean => !!it?.rateAvailable || !!(it as any)?.notAvailable || openItemLoops(it, 'not_available').length > 0 || !!it?.internalRates;
  const heldItems = items.filter((it: any) => !bypassed(it) && isOpenSpecFlag(it));
  const loop = items.filter((it: any) => !bypassed(it) && !isOpenSpecFlag(it));
  const pending = loop
    .filter((it: any) => ((it?.rates ?? []).length === 0))
    .map(nameOf);
  const rated = loop.length - pending.length;
  return {
    total: loop.length,
    rated,
    complete: loop.length > 0 && pending.length === 0 && heldItems.length === 0,
    pending,
    held: heldItems.length,
    heldNames: heldItems.map(nameOf),
  };
}

/** Needs action: the actionable subset of open loops — someone must move:
 *  spec ask (sales must fix), procurement-held ask (procurement must answer),
 *  or not-available ask (management must approve). Answered records are
 *  audit trail, never action — mirrors frontend queue.ts. */
export function needsActionThread(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => isOpenSpecFlag(it) || hasPendingProcurementLoop({ items: [it] } as any) || (!isBypassedItem(it) && openItemLoops(it, 'not_available').length > 0));
}

/** Any open loop record: survives concluded/zoho filters until answered.
 *  Answered records linger (audit) but are NOT open — mirrors frontend. */
export function hasOpenLoop(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => loopsOf(it).some((l) => l.status === 'open'));
}
/** Procurement needs to answer: any open record held by procurement
 *  (spec answers stay with sales; queries route via holder). */
export function hasPendingProcurementLoop(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => loopsOf(it).some((l) => l.status === 'open' && l.holder === 'procurement'));
}
/** Sales-originated open loops (asks sales opened and not yet answered). */
export function hasOpenSalesLoop(e: Pick<Enquiry, "items">): boolean {
  return ((e as any).items ?? []).some((it: any) => loopsOf(it).some((l) => l.status === 'open' && l.openedBy === 'sales'));
}

export function isManagementHistoryEnquiry(e: Pick<Enquiry, "items" | "rateStatus">): boolean {
  const items = (e as any).items ?? [];
  if (isManagementPendingEnquiry(e as any)) return false;
  // Terminal Zoho/sent rows are concluded even with undecided items — the
  // estimate already left draft (sent/accepted/declined…), so there is no
  // decision left to make. Mirrors the sales/procurement auto-conclude
  // (maybePromoteEnquiriesSent in worker/routes/enquiries.ts): flags and
  // unquoted items never block it. Open sent-revisions stay exempt.
  // Zero-item rows are included too: a non-draft estimate with nothing logged
  // has nothing to quote or decide — it belongs in History, not Empty.
  // Mirror: frontend/src/enquiry/queue.ts — change both together.
  if (!isSentReopened(e as any)) {
    const sent = String((e as any)?.rateStatus ?? '') === 'sent';
    const zs = String((e as any)?.zohoStatus ?? '').trim().toLowerCase();
    if (sent || (zs && zs !== 'draft')) return true;
  }
  if (items.length === 0) return false;
  // Open spec flags hold a draft row out of History: sales still owes fixes
  // (Pending from Sales), even when every non-held item is already decided.
  // Sent / Zoho-terminal rows returned above — concluded estimates never
  // reopen on stale flags.
  if (items.some((it: any) => openItemLoops(it, 'spec').length > 0)) return false;
  const relevant = items.filter((it: any) => openItemLoops(it, 'spec').length === 0
    && (isBypassedItem(it) || openItemLoops(it, 'not_available').length === 0));
  if (relevant.length === 0) return false;
  // Every non-held item must be accounted for — either rate-available /
  // not-available (bypass, nothing to decide) or decided (finalRate set).
  const allBypass = relevant.every((it: any) => it?.rateAvailable || (it as any)?.notAvailable);
  // A fully bypassed row is therefore concluded: nothing is left with
  // procurement (no rates to quote) and nothing is left with management (a
  // not-available mark IS its decision — decided means done). The retired
  // "wait for rateStatus finalized/sent" rule parked exactly those dead rows
  // in "Pending from Procurement" (founder report 2026-12-01: Enquiry No 13 -
  // 01 DEC TL, its sole not-available item listed as pending from
  // procurement), a tab that must mean procurement actually owes work.
  return relevant.every((it: any) => it?.rateAvailable || (it as any)?.notAvailable || (it.finalRate !== undefined && it.finalRate !== null));
}
