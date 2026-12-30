// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/accept.ts — Accept → ONE local unscheduled Sales Order on
// the CRM dispatch floor (founder decision #4, Qutation_Plan.md §5).
//
//  1 replay: a quotation that already owns a link returns that SO (idempotent)
//  2 context: a dispatch note + reference number are MANDATORY (the hand-off
//            to the floor) and ride on the order's `dispatchNote`/`dispatchRefNo`
//  3 guard:  status draft|issued|sent, ≥1 line, qty > 0, rate ≥ 0
//  4 claim:  core_quote_so_link (PK quoteId) is written FIRST, so a concurrent
//            second Accept loses here and replays the winner's SO
//  5 batch:  CrmSalesOrder + CrmSoItem×n + CrmOrderAction in one D1 batch
//            (released link on failure, so a retry starts clean)
//            core_quote accepted + soId/soNumber + its note ride in the SAME
//            batch: never an order whose quotation still reads "sent"
//  6 mirror: the core mirror + floor cache bust (mirrorOrderTouch)
//
// The order is `localCreatedAt`-stamped and its lines carry `local:` keys, so
// a legacy source sync never tombstones it nor touches its lines. Lifecycle
// starts `unscheduled`: the floor's Unscheduled bucket lists it immediately.
// ─────────────────────────────────────────────────────────────────────────────
import { allocateCounter } from '../../shared/setting-counter';
import { istDayKey } from '../enquiries/types';
import { canTransition, formatSoNumber, httpError } from './pure';
import { claimSoLink, dropSoLink, getSoLink, listAttachments, listItems } from './store';
import { asConflict, insertComment, stillCurrent, updateHeader } from './commit';
import { nextStamp } from '../enquiries/fresh-write';
import { assertAcceptable, assertDispatchContext, buildOrderRows, insertSql } from './accept-rows';
import { buildQuoteEntry } from './audit';
import { logStatement } from '../../shared/core-log';
import { customerIdForQuote, customerRegionInfo } from '../sales-regions/region-sync';
import { quoteClientDefaults } from './client-defaults';
import type { CoreQuote } from './types';

export { assertAcceptable, buildOrderRows } from './accept-rows';

export const SO_COUNTER_KEY = 'so:local:next';

export interface AcceptResult { soId: string; soNumber: string; replay: boolean }

/** The org a local SO is filed under: the quotation's, else the floor's main org. */
async function orderOrg(d1: any, q: CoreQuote): Promise<string> {
  if (q.org) return q.org;
  const r: any = await d1.prepare(`SELECT org FROM "CrmSalesOrder" GROUP BY org ORDER BY COUNT(*) DESC LIMIT 1`).first().catch(() => null);
  return String(r?.org ?? '');
}

/** Billing + shipping inherited from the linked Client Master row (core_customer).
 *  Best-effort: an unlinked quote simply falls back to its own ship address. */
async function clientAddresses(d1: any, q: CoreQuote, resolvedCustomerId?: string): Promise<{ billingAddress: string; shippingAddress: string }> {
  try {
    const customerId = String(resolvedCustomerId ?? '').trim() || (await customerIdForQuote(d1, q)).customerId;
    if (!customerId) return { billingAddress: '', shippingAddress: '' };
    const defaults = await quoteClientDefaults(d1, customerId, q.customerUnitId || '');
    return {
      billingAddress: String(defaults?.billingAddress ?? '').trim().slice(0, 600),
      shippingAddress: String(defaults?.shippingAddress ?? '').trim().slice(0, 600),
    };
  } catch {
    return { billingAddress: '', shippingAddress: '' };
  }
}

/** A claim this old with no order behind it belongs to an Accept that died. */
const STUCK_CLAIM_MS = 60_000;

const orderExists = async (d1: any, soId: string): Promise<boolean> =>
  !!(await d1.prepare('SELECT 1 AS n FROM "CrmSalesOrder" WHERE id = ? LIMIT 1').bind(soId).first());

const acceptedWrites = (
  d1: any, q: CoreQuote, actor: string, so: { soId: string; soNumber: string; now: string },
  headerPatch: Record<string, unknown> = {},
) => [
  updateHeader(d1, q.id, { status: 'accepted', acceptedAt: so.now, soId: so.soId, soNumber: so.soNumber, updatedAt: so.now, ...headerPatch }),
  insertComment(d1, {
    id: crypto.randomUUID(), quoteId: q.id, author: actor,
    text: `Accepted — Sales Order ${so.soNumber} created (unscheduled)`,
    kind: 'status', at: so.now,
  }),
];

/** The order an earlier Accept made, or null when that one never finished. */
async function replayAccept(d1: any, q: CoreQuote, actor: string, prior: { soId: string; soNumber: string; createdAt: string }): Promise<AcceptResult | null> {
  const { soId, soNumber } = prior;
  if (await orderExists(d1, soId)) {
    // Before 2026-12-23 the quotation was stamped separately and could be missed: heal it.
    if (canTransition(q.status, 'accept')) await d1.batch(acceptedWrites(d1, q, actor, { soId, soNumber, now: nextStamp(q.updatedAt) }));
    return { soId, soNumber, replay: true };
  }
  // A link without its order: another Accept is running, or one died half way.
  if (Date.now() - (Date.parse(prior.createdAt) || 0) < STUCK_CLAIM_MS) throw httpError('Accept is already in progress — try again', 409);
  await dropSoLink(q.id);
  return null;
}

export async function acceptQuote(d1: any, q: CoreQuote, actor: string, dispatch?: { note?: unknown; refNo?: unknown; category?: unknown; method?: unknown; remarks?: unknown }): Promise<AcceptResult> {
  const prior = await getSoLink(q.id);
  const replayed = prior && await replayAccept(d1, q, actor, prior);
  if (replayed) return replayed;
  const items = await listItems(q.id);
  assertAcceptable(q, items);
  // Accept hands the order to dispatch: the note + reference are MANDATORY and
  // travel onto the order so the floor sees the sales context in the UI.
  const context = assertDispatchContext(
    dispatch?.note, dispatch?.refNo, dispatch?.category, dispatch?.method, dispatch?.remarks,
  );
  const now = nextStamp(q.updatedAt);
  const day = istDayKey(new Date());
  const soNumber = formatSoNumber(day, await allocateCounter(SO_COUNTER_KEY));
  const soId = crypto.randomUUID();
  if (!(await claimSoLink(q.id, soId, soNumber, now))) {
    const won = await getSoLink(q.id);
    if (won && await orderExists(d1, won.soId)) return { soId: won.soId, soNumber: won.soNumber, replay: true };
    throw httpError('Accept is already in progress — try again', 409);
  }
  // Heal the client link + customer-derived region on accept when an older
  // quote was created unlinked (safe match only; never guess).
  const matched = await customerIdForQuote(d1, q).catch(() => ({ customerId: '', via: '' }));
  const customerId = String(q.customerId || matched.customerId || '').trim();
  let region = String(q.region ?? '').trim();
  if (customerId) {
    const info = await customerRegionInfo(d1, customerId, q.customerUnitId || '').catch(() => null);
    if (info?.region) region = String(info.region).trim();
  }
  const orderQuote: CoreQuote = { ...q, customerId, region };
  const headerPatch: Record<string, unknown> = {};
  if (customerId && customerId !== String(q.customerId ?? '')) headerPatch.customerId = customerId;
  if (region && region !== String(q.region ?? '')) headerPatch.region = region;
  const addresses = await clientAddresses(d1, orderQuote, customerId);
  const rows = buildOrderRows(orderQuote, items, {
    id: soId, soNumber, org: await orderOrg(d1, q), day, now, actor,
    dispatchNote: context.note, dispatchRefNo: context.refNo,
    dispatchCategory: context.dispatchCategory, dispatchMethod: context.dispatchMethod,
    dispatchRemarks: context.dispatchRemarks,
    billingAddress: q.billingAddress || addresses.billingAddress,
    shippingAddress: q.shipAddress || addresses.shippingAddress,
  });
  const attachments = await listAttachments(q.id);
  const attachmentRows = attachments.filter((a) => a.kvKey).map((a) => ({
    id: crypto.randomUUID(), soNumber, kind: a.kind || 'other', fileName: a.name,
    mime: a.mime || 'application/octet-stream', size: a.size || 0, kvKey: a.kvKey,
    uploadedBy: a.createdBy || actor, createdAt: now,
  }));
  try {
    const stmts = [
      insertSql('CrmSalesOrder', rows.order),
      ...rows.lines.map((l) => insertSql('CrmSoItem', l)),
      insertSql('CrmOrderAction', rows.action),
      ...attachmentRows.map((r) => insertSql('SoAttachment', r)),
    ];
    // The SO creation and its audit rows commit together (D1 batch = one
    // transaction). LOG-FIRST (OPERATIONS_PLATFORM_PLAN.md §2.1): the two entry
    // rows are the record — the floor trail gets `order.created`, the quote trail
    // gets `quote.accepted` naming the SO — and the derived order rows follow.
    await d1.batch([
      stillCurrent(d1, q),
      logStatement(d1, {
        domain: 'crm-dispatch', entityType: 'sales_order', entityId: soId, refLabel: soNumber,
        action: 'create', eventType: 'order.created', actorName: actor, source: 'UI', correlationId: soId,
      }),
      logStatement(d1, buildQuoteEntry({
        quoteId: q.id, quoteNo: q.quoteNo, eventType: 'quote.accepted',
        actorName: actor, source: 'UI', to: soNumber,
      })),
      ...stmts.map((s) => d1.prepare(s.sql).bind(...s.binds)),
      ...acceptedWrites(d1, q, actor, { soId, soNumber, now }, headerPatch),
    ]);
  } catch (e) {
    await dropSoLink(q.id);
    throw asConflict(e);
  }
  try {
    const { mirrorOrderTouch } = await import('../crm/store-parts/io');
    await mirrorOrderTouch(soId);
  } catch { /* the floor read heals on the next sync tick */ }
  return { soId, soNumber, replay: false };
}
