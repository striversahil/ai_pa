// core-quote/so-document.ts — the Sales Order document.
//
// It is the SAME template and renderer as the quote (QuoteDocumentView +
// printQuote): a locally-raised SO came from an accepted quote, so the client
// receives the same sheet, numbered SO-… and titled "Sales Order". No second
// layout, no second money model — buildQuoteDocument carries the math.
import type { CrmItem, CrmOrder } from "@/crm/types";
import { buildQuoteDocument, round2, type QuoteCoreLine, type QuoteDocument } from "./document";
import { amountInWords } from "./words";
import type { CoreQuote, QuoteTemplate } from "./types";

/** Effective line qty (a client-confirmed amendment wins). */
const lineQty = (it: CrmItem) => Number(it.amendedQty ?? it.qty) || 0;

/** The rate a sheet may print. `itemTotal` is what the client was billed for
 *  the line, and an outside book stored the LIST price in `rate` with a
 *  discount folded only into `itemTotal` (194 legacy orders carry a 5%+ line
 *  discount). A discount is management's, never the sales view's — the same
 *  rule the enquiry flow follows — so the sheet prints the net unit price and
 *  every row reconciles: rate × qty = itemTotal. Money never comes from here;
 *  `itemTotal` stays the base. */
export function printedRate(it: CrmItem): number {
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
export function effectiveGstPct(order: Pick<CrmOrder, "value"> & { packagingBase?: number }, items: CrmItem[]): number {
  const lines = (items ?? []).filter((it) => !it.removedAt);
  if (lines.some((it) => Number(it.gstPct) > 0)) return 0; // per-line values win
  const base = lines.reduce((sum, it) => sum + (Number(it.itemTotal) || 0), 0);
  // Source packaging charges are already inside `value` and print as their
  // own 0%-GST line, so reconcile GST against the goods value only.
  const value = (Number(order.value) || 0) - (Number(order.packagingBase) || 0);
  if (base <= 0 || value <= base) return 0;
  return round2((value / base - 1) * 100);
}

/** SO line → quote line. `itemTotal` is the BASE, so gst is added on top
 *  (exclusive) whatever the template's editor mode is. */
function soLine(it: CrmItem, i: number, impliedPct: number): QuoteCoreLine {
  const gstPct = Number(it.gstPct) || impliedPct;
  const base = round2(Number(it.itemTotal) || 0);
  const gstAmount = round2((base * gstPct) / 100);
  return {
    no: i + 1, itemIndex: -1, kind: "item", name: it.amendedName || it.name, description: it.description, media: it.media ?? [],
    qty: lineQty(it), unit: it.unit, rate: printedRate(it), discountPct: 0, gstPct, gstAmount,
    amount: round2(base + gstAmount), rateSource: "manual",
  };
}

export function buildSoDocument(order: CrmOrder, items: CrmItem[], template: QuoteTemplate): QuoteDocument {
  const open = (items ?? []).filter((it) => !it.removedAt);
  const impliedPct = effectiveGstPct(order, items);
  const lines = open.map((it, i) => soLine(it, i, impliedPct));
  // Packaging & Forwarding is a non-dispatchable custom charge: print it as
  // a GST-bearing charge row (base + GST split) marked with the 📦 icon.
  const pkg = round2(Number(order.packagingCharge) || 0);
  const pkgPct = Math.min(100, Math.max(0, round2(Number(order.packagingGstPct) || 0)));
  if (pkg > 0) {
    const base = pkgPct > 0 ? round2(pkg / (1 + pkgPct / 100)) : pkg;
    const gst = round2(pkg - base);
    lines.push({
      no: lines.length + 1,
      itemIndex: -1,
      kind: "item",
      charge: true,
      name: "Packaging & Forwarding",
      description: order.packagingNote || "",
      media: [],
      qty: 1,
      unit: "",
      rate: base,
      discountPct: 0,
      gstPct: pkgPct,
      gstAmount: gst,
      amount: pkg,
      rateSource: "manual",
    });
  }
  const payable = round2((Number(order.value) || 0) + pkg - (Number(order.packagingBase) || 0));
  // The order as a quote-shaped header: same parties, SO number + SO date.
  const header: CoreQuote = {
    id: order.id, quoteNo: order.soNumber, enquiryId: order.referenceNumber, org: order.org,
    customerId: order.customerId || "",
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
