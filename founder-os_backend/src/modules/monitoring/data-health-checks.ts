// data-health-checks.ts — what "nothing is missing" means, as pure checks.
//
// Runs nightly over the live rows (data-health.ts) and in guards over made-up
// ones. Labels carry enquiry / quotation / order numbers only, never a customer
// name: they are posted to Slack.
import {
  isManagementHistoryEnquiry, isManagementPendingEnquiry, isProcurementHistoryEnquiry,
  isProcurementPendingEnquiry, isSalesPendingEnquiry, isSentReopened,
} from '../enquiries/queues';

export interface HealthInput {
  /** Every enquiry; `items` parsed, null when the stored JSON is unreadable. */
  enquiries: Array<{
    id: string; dailyNo: number | null; createdAt: string; rateStatus: string; status: string;
    sentRevisionAt: string; procurementSubmittedAt: string; unqualifiedAt: string; items: any[] | null;
  }>;
  /** The platform's own quotations (no imported history). */
  quotes: Array<{
    id: string; quoteNo: string; enquiryId: string; status: string; total: number;
    soId: string; soNumber: string; updatedAt: string; lines: number;
  }>;
  /** Orders those quotations point at. */
  orders: Array<{ id: string; soNumber: string; value: number }>;
  /** Orders whose contents or charges somebody changed on purpose. */
  editedOrderIds: string[];
  /** Enquiries the audit log saw created / deleted. */
  createdIds: Array<{ id: string; at: string }>;
  deletedIds: string[];
  openThreadEnquiryIds: string[];
}

export interface HealthProblem { key: string; label: string }

const day = (iso: string): string => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
const nameOf = (e: { id: string; dailyNo: number | null; createdAt: string }): string =>
  e.dailyNo ? `Enquiry No ${e.dailyNo} of ${day(e.createdAt)}` : `Enquiry ${e.id.slice(0, 8)} of ${day(e.createdAt)}`;

/** Desks that list this enquiry nowhere, or in two places at once. */
export function misplacedDesks(e: any): string[] {
  const items = (e.items ?? []) as any[];
  const out: string[] = [];
  const closed = ['won', 'lost'].includes(String(e.status ?? '').toLowerCase());
  const quoted = String(e.rateStatus ?? '') === 'sent' && !isSentReopened(e);
  if (!closed && isSalesPendingEnquiry(e) === quoted) out.push('Sales');
  if (items.length > 0 && isProcurementPendingEnquiry(e) === isProcurementHistoryEnquiry(e)) out.push('Procurement');
  // Management: History, or the working lists (unprocessed ⊇ pending, or "waiting on sales").
  if (isManagementHistoryEnquiry(e) && isManagementPendingEnquiry(e)) out.push('Management');
  return out;
}

export function findProblems(d: HealthInput): HealthProblem[] {
  const out: HealthProblem[] = [];
  const add = (kind: string, id: string, label: string) => out.push({ key: `${kind}:${id}`, label });
  const byId = new Map(d.enquiries.map((e) => [e.id, e]));
  const deleted = new Set(d.deletedIds);
  const live = d.enquiries.filter((e) => !e.unqualifiedAt);

  for (const c of d.createdIds) {
    if (!byId.has(c.id) && !deleted.has(c.id)) add('enquiry-missing', c.id, `Enquiry created on ${day(c.at)} is gone and nobody deleted it (id ${c.id})`);
  }
  const quotesByEnquiry = new Map<string, HealthInput['quotes']>();
  for (const q of d.quotes) {
    if (q.enquiryId) quotesByEnquiry.set(q.enquiryId, [...(quotesByEnquiry.get(q.enquiryId) ?? []), q]);
  }
  const numbers = new Map<string, string>();
  for (const e of live) {
    if (!e.items) { add('items-unreadable', e.id, `${nameOf(e)}: its items cannot be read`); continue; }
    const own = quotesByEnquiry.get(e.id) ?? [];
    const best = ['accepted', 'declined', 'sent', 'issued', 'draft'].find((s) => own.some((q) => q.status === s)) ?? null;
    for (const desk of misplacedDesks({ ...e, quoteStatus: best })) add(`list-${desk.toLowerCase()}`, e.id, `${nameOf(e)}: not in exactly one ${desk} list`);
    if (own.length && e.rateStatus !== 'sent' && !isSentReopened(e as any)) {
      add('quote-not-marked', e.id, `${nameOf(e)}: has quotation ${own[0].quoteNo} but still shows as not quoted`);
    }
    if (e.dailyNo) {
      const k = `${day(e.createdAt)}#${e.dailyNo}`;
      if (numbers.has(k)) add('number-twice', e.id, `${nameOf(e)}: two enquiries share this number`);
      else numbers.set(k, e.id);
    }
  }

  const orders = new Map(d.orders.map((o) => [o.id, o]));
  const edited = new Set(d.editedOrderIds);
  for (const q of d.quotes) {
    if (q.enquiryId && !byId.has(q.enquiryId)) add('quote-orphan', q.id, `Quotation ${q.quoteNo}: its enquiry no longer exists`);
    if (q.lines === 0) add('quote-empty', q.id, `Quotation ${q.quoteNo}: has no items`);
    const order = q.soId ? orders.get(q.soId) : undefined;
    if (q.soId && !order) add('order-missing', q.id, `Quotation ${q.quoteNo}: its order ${q.soNumber || q.soId} no longer exists`);
    else if (q.status === 'accepted' && !q.soId) add('order-not-made', q.id, `Quotation ${q.quoteNo}: accepted but has no order`);
    else if (order && q.status !== 'accepted') add('order-early', q.id, `Order ${order.soNumber}: quotation ${q.quoteNo} is not marked accepted`);
    // ₹1 covers rounding. An order somebody edited is meant to differ.
    else if (order && !edited.has(order.id) && Math.abs(order.value - q.total) > 1) {
      add('total-differs', q.id, `Order ${order.soNumber} is ₹${order.value} but quotation ${q.quoteNo} is ₹${q.total}, and nobody edited the order`);
    }
  }
  for (const id of new Set(d.openThreadEnquiryIds)) {
    if (!byId.has(id)) add('query-orphan', id, `An open query belongs to an enquiry that no longer exists (id ${id})`);
  }
  return out;
}
