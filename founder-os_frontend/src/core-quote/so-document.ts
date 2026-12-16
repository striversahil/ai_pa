// core-quote/so-document.ts — the Sales Order document.
//
// It is the SAME template and renderer as the quote (QuoteDocumentView +
// printQuote): a locally-raised SO came from an accepted quote, so the client
// receives the same sheet, numbered SO-… and titled "Sales Order". No second
// layout, no second money model — buildQuoteDocument carries the math.
import type { CrmItem, CrmOrder } from "@/crm/types";
import { buildQuoteDocument, round2, type QuoteCoreLine, type QuoteDocument } from "./document";
import type { CoreQuote, QuoteTemplate } from "./types";

/** Effective line qty (a client-confirmed amendment wins). */
const lineQty = (it: CrmItem) => Number(it.amendedQty ?? it.qty) || 0;

/** SO line → quote line. `itemTotal` is the BASE, so gst is added on top
 *  (exclusive) whatever the template's editor mode is. */
function soLine(it: CrmItem, i: number): QuoteCoreLine {
  const gstPct = Number(it.gstPct) || 0;
  const base = round2(Number(it.itemTotal) || 0);
  const gstAmount = round2((base * gstPct) / 100);
  return {
    no: i + 1, itemIndex: -1, name: it.amendedName || it.name, description: it.description,
    qty: lineQty(it), unit: it.unit, rate: Number(it.rate) || 0, gstPct, gstAmount,
    amount: round2(base + gstAmount), rateSource: "manual",
  };
}

export function buildSoDocument(order: CrmOrder, items: CrmItem[], template: QuoteTemplate): QuoteDocument {
  const lines = (items ?? []).filter((it) => !it.removedAt).map(soLine);
  // The order as a quote-shaped header: same parties, SO number + SO date.
  const header: CoreQuote = {
    id: order.id, quoteNo: order.soNumber, enquiryId: order.referenceNumber, org: order.org,
    clientName: order.customerName, contactName: "", contactEmail: "", contactPhone: "",
    shipAddress: order.shippingAddress, currency: order.currency || "INR", status: "accepted", source: "app",
    gstPctDefault: template.defaultGstPct, subTotal: 0, gstTotal: 0, total: order.value,
    issuedAt: order.createdDate, issuedBy: order.salesperson, sentAt: "", acceptedAt: order.createdDate,
    declinedAt: "", soId: order.id, soNumber: order.soNumber, region: order.region,
    createdBy: order.salesperson, createdAt: order.createdDate, updatedAt: order.createdDate,
  };
  const doc = buildQuoteDocument(header, lines, template);
  const validLabel = template.design?.meta?.labels?.validTill ?? "Valid till";
  return {
    ...doc,
    title: "Sales Order",
    validTill: "",
    gstMode: "exclusive",
    meta: doc.meta
      .filter((m) => m.label !== validLabel)
      .map((m) => (m.value === order.soNumber ? { label: "Sales Order No", value: m.value } : m)),
    fileName: `${order.soNumber || "Sales Order"} - ${order.customerName || "client"}.pdf`.replace(/[\\/:*?"<>|]+/g, "-"),
  };
}
