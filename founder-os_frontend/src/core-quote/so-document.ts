// core-quote/so-document.ts — the Sales Order document.
//
// It is the SAME template and renderer as the quote (QuoteDocumentView +
// downloadQuotePdf): a locally-raised SO came from an accepted quote, so the client
// receives the same sheet, numbered SO-… and titled "Sales Order". No second
// layout, no second money model — buildQuoteDocument carries the math.
import type { CrmItem, CrmOrder } from "@/crm/types";
import { buildQuoteDocument, round2, type QuoteCoreLine, type QuoteDocument } from "./document";
import { amountInWords } from "./words";
import type { CoreQuote, QuoteTemplate } from "./types";

/** Effective line qty (a client-confirmed amendment wins). */
const lineQty = (it: CrmItem) => Number(it.amendedQty ?? it.qty) || 0;
/** Priced lines only — a section header is a print-only group row. */
const isSection = (it: CrmItem) => it.kind === "section";

/** The rate a sheet may print. `itemTotal` is what the client was billed for
 *  the line, and an outside book stored the LIST price in `rate` with a
 *  discount folded only into `itemTotal` (194 legacy orders carry a 5%+ line
 *  discount). A discount is management's, never the sales view's — the same
 *  rule the enquiry flow follows — so the sheet prints the net unit price and
 *  every row reconciles: rate × qty = itemTotal. Money never comes from here;
 *  `itemTotal` stays the base. */
export function printedRate(it: CrmItem): number {
  // A dispatch-floor Edit Details save stores the confirmed net rate directly.
  const over = it.amendedRate;
  if (over !== null && over !== undefined) return round2(Number(over));
  const qty = lineQty(it);
  const base = Number(it.itemTotal) || 0;
  if (qty > 0 && base > 0) return round2(base / qty);
  return round2(Number(it.rate) || 0);
}

/** GST rate to print when the order carries none per line.
 *
 *  Local orders copy each quote line's own `gstPct`, so nothing is derived.
 *  A legacy order mirrored from an outside book stored the line BASE only
 *  (`itemTotal`, no tax column), while `order.value` is what the client was
 *  billed — gross. One implied rate over the whole order makes the sheet
 *  reconcile with the order total instead of printing a short figure:
 *
 *      pct = round2((value / Σ base − 1) × 100)
 *
 *  It is a RECONCILIATION rate (a blend of the order's real tax slabs and any
 *  charge line the floor drops at the door), not a statutory one — which is
 *  exactly why it never overrides a line that knows its own rate. */
export function effectiveGstPct(order: Pick<CrmOrder, "value"> & { shippingCharge?: number; shippingGstPct?: number }, items: CrmItem[]): number {
  const lines = (items ?? []).filter((it) => !it.removedAt && !isSection(it));
  if (lines.some((it) => Number(it.gstPct) > 0 || Number(it.amendedGstPct) > 0)) return 0; // per-line values win
  const base = lines.reduce((sum, it) => sum + (Number(it.itemTotal) || 0), 0);
  // The unified Packaging & Forwarding charge sits inside `value` with its own
  // GST slab, so reconcile the implied goods rate against the goods value only.
  const shipGross = (Number(order.shippingCharge) || 0) * (1 + (Number(order.shippingGstPct) || 0) / 100);
  const value = (Number(order.value) || 0) - shipGross;
  if (base <= 0 || value <= base) return 0;
  return round2((value / base - 1) * 100);
}

/** SO line → quote line. `itemTotal` is the BASE, so gst is added on top
 *  (exclusive) whatever the template's editor mode is. */
function soLine(it: CrmItem, i: number, impliedPct: number): QuoteCoreLine {
  // Section header: prints full-width, carries no numbers and no money.
  if (isSection(it)) {
    return {
      no: 0, itemIndex: -1, kind: "section", name: it.amendedName || it.name,
      description: it.amendedDescription || it.description, media: [],
      qty: 0, unit: "", rate: 0, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 0, rateSource: "manual",
    };
  }
  const gstPct = Number(it.amendedGstPct ?? it.gstPct) || impliedPct;
  const base = round2(Number(it.itemTotal) || 0);
  const gstAmount = round2((base * gstPct) / 100);
  return {
    no: i + 1, itemIndex: -1, kind: "item", name: it.amendedName || it.name, description: it.amendedDescription || it.description, media: it.media ?? [],
    qty: lineQty(it), unit: it.amendedUnit || it.unit, rate: printedRate(it), discountPct: 0, gstPct, gstAmount,
    amount: round2(base + gstAmount), rateSource: "manual",
  };
}

export function buildSoDocument(order: CrmOrder, items: CrmItem[], template: QuoteTemplate): QuoteDocument {
  // Sections keep their place in the sheet; removed lines are gone for good.
  const open = (items ?? []).filter((it) => !it.removedAt);
  const impliedPct = effectiveGstPct(order, items);
  const lines = open.map((it, i) => soLine(it, i, impliedPct));
  // Packaging & Forwarding is the unified header charge (shippingCharge base +
  // shippingGstPct) — printed by the shared totals block as a labeled row, not
  // as a dispatchable item (2026-12-22).
  const payable = round2(Number(order.value) || 0);
  // The order as a quote-shaped header: same parties, SO number + SO date.
  const header: CoreQuote = {
    id: order.id, quoteNo: order.soNumber, enquiryId: order.referenceNumber, org: order.org,
    customerId: order.customerId || "",
    customerUnitId: order.customerUnitId || "", customerUnitName: order.customerUnitName || "",
    clientName: order.customerName, contactName: "", contactEmail: "", contactPhone: "",
    shipAddress: order.shippingAddress, billingAddress: order.billingAddress || "",
    notes: order.notes || "", terms: order.terms || "",
    txDiscountMode: order.txDiscountMode || "before_tax",
    txDiscountKind: order.txDiscountKind || "pct",
    txDiscountValue: Number(order.txDiscountValue) || 0,
    shippingCharge: Number(order.shippingCharge) || 0,
    shippingGstPct: Number(order.shippingGstPct) || 0,
    roundOff: Number(order.roundOff) || 0,
    currency: order.currency || "INR", status: "accepted", source: "app",
    gstPctDefault: template.defaultGstPct, subTotal: 0, gstTotal: 0, total: payable,
    issuedAt: order.createdDate, issuedBy: order.salesperson, sentAt: "", acceptedAt: order.createdDate,
    declinedAt: "", soId: order.id, soNumber: order.soNumber, region: order.region,
    createdBy: order.salesperson, createdAt: order.createdDate, updatedAt: order.createdDate,
  };
  const doc = buildQuoteDocument(header, lines, template);
  const validLabel = template.design?.meta?.labels?.validTill ?? "Valid till";
  let finalDoc: QuoteDocument = {
    ...doc,
    title: "Sales Order",
    validTill: "",
    gstMode: "exclusive",
    meta: doc.meta
      .filter((m) => m.label !== validLabel)
      .map((m) => (m.value === order.soNumber ? { label: "Sales Order No", value: m.value } : m)),
    fileName: `${order.soNumber || "Sales Order"} - ${order.customerName || "client"}.pdf`.replace(/[\\/:*?"<>|]+/g, "-"),
  };
  const diff = round2(payable - finalDoc.total);
  if (Math.abs(diff) > 0.009) {
    finalDoc = {
      ...finalDoc,
      roundOff: round2(finalDoc.roundOff + diff),
      total: payable,
      amountInWords: amountInWords(payable, finalDoc.currency),
    };
  }
  return finalDoc;
}
