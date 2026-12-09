// core-quote/render-html.ts — escaping, money and the small shared markup bits
// the fragments in render-blocks/render-parts build on.
import type { QuoteTemplate } from "./types";
import type { QuoteDocument } from "./document";
import { formatMoney, money as groupMoney } from "./currency";

export const escapeHtml = (v: unknown): string => String(v ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const money = groupMoney;
/** An amount in the document's currency, symbol on the requested side. */
export const curOf = (n: number, doc: { currency?: string }, before: boolean): string =>
  formatMoney(n, doc.currency || "INR", before);

/** Letterhead content: sanitized rich HTML whose `{token}` values are filled
 *  (values escaped, allowed tags survive). */
export function fillTokens(raw: string, doc: QuoteDocument, tpl: QuoteTemplate): string {
  const b = tpl.design.brand;
  const values: Record<string, string> = {
    company_name: b.companyName, gstin: b.gstin, address: b.address.replace(/\n/g, " "), phone: b.phone,
    email: b.email, website: b.website, quote_no: doc.quoteNo, quote_date: doc.quoteDate || "",
    valid_till: doc.validTill || "", client_name: doc.billTo[0] || "", total: curOf(doc.total, doc, true),
    salesperson: doc.salesperson || "",
  };
  const safe = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, escapeHtml(v)]));
  return raw.replace(/\{([a-z_]+)\}/g, (m, k: string) => safe[k] ?? m);
}

export const cur = curOf;
