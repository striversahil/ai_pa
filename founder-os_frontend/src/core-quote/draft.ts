// core-quote/draft.ts — the editable quotation draft shared by Create,
// Return-to-Quote-Stage review and Edit Details. Mirrors the server's quote
// header/charge normalization; money still comes from document.ts.
import type { ClientSearchHit } from "@/client-link/api";
import type { ChargesDraft } from "./charges";
import { chargesFrom, chargesPatch } from "./charges";
import type { CoreQuote, CoreQuoteItem, QuoteTemplate } from "./types";

export interface QuoteDraftHeader {
  customerId: string;
  customerUnitId: string;
  customerUnitName: string;
  clientName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingAddress: string;
  shipAddress: string;
  notes: string;
  terms: string;
}

export interface QuoteDraft {
  header: QuoteDraftHeader;
  charges: ChargesDraft;
  items: CoreQuoteItem[];
}

export function clientHitFromQuote(q: CoreQuote): ClientSearchHit | null {
  if (!q.customerId) return null;
  return {
    id: q.customerId, name: q.clientName || "Linked client", district: "", state: "", country: "",
    zone: "", type: "", region: q.region || "", phoneTail: "",
  };
}

export function headerFromQuote(q: CoreQuote): QuoteDraftHeader {
  return {
    customerId: q.customerId || "",
    customerUnitId: q.customerUnitId || "",
    customerUnitName: q.customerUnitName || "",
    clientName: q.clientName || "",
    contactName: q.contactName || "",
    contactEmail: q.contactEmail || "",
    contactPhone: q.contactPhone || "",
    billingAddress: q.billingAddress || "",
    shipAddress: q.shipAddress || "",
    notes: q.notes || "",
    terms: q.terms || "",
  };
}

export function draftFromQuote(q: CoreQuote, items: CoreQuoteItem[], template: QuoteTemplate): QuoteDraft {
  return {
    header: headerFromQuote(q),
    charges: chargesFrom(q, template.defaultGstPct),
    items,
  };
}

export interface QuotePrefillDraft {
  customerId: string;
  customerUnitId?: string;
  customerUnitName?: string;
  region: string;
  clientName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingAddress: string;
  shipAddress: string;
  notes: string;
  terms: string;
}

export function draftFromPrefill(prefill: { draft: QuotePrefillDraft; items: CoreQuoteItem[]; template: QuoteTemplate }): QuoteDraft {
  const d = prefill.draft;
  return {
    header: {
      customerId: d.customerId || "",
      customerUnitId: d.customerUnitId || "", customerUnitName: d.customerUnitName || "",
      clientName: d.clientName || "", contactName: d.contactName || "",
      contactEmail: d.contactEmail || "", contactPhone: d.contactPhone || "",
      billingAddress: d.billingAddress || "", shipAddress: d.shipAddress || "",
      notes: d.notes || "", terms: d.terms || "",
    },
    charges: chargesFrom(null, prefill.template.defaultGstPct),
    items: prefill.items,
  };
}

export function draftPayload(draft: QuoteDraft) {
  return { ...draft.header, ...chargesPatch(draft.charges), items: draft.items };
}
