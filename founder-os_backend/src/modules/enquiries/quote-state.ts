// quote-state.ts — attach the platform's OWN quotation state to enquiry rows.
//
// Shared by every enquiry read (list, detail, management/sales queues) so the
// Review stage, status chip and quote affordance all read the same fields:
// `quoteStatus` = draft|issued|sent|accepted|declined, `quoteNo`, `quoteId`.
// Fail-open: no quote fields simply means "no local quote" (stage = lead).
import { quoteStateByEnquiry } from '../core-quote/store';

export async function attachLocalQuoteState(rows: any[]): Promise<void> {
  try {
    const map = await quoteStateByEnquiry((rows ?? []).map((r) => String(r?.id ?? '')));
    for (const r of rows ?? []) {
      const q = map.get(String(r?.id ?? ''));
      r.quoteStatus = q?.status ?? null;
      r.quoteNo = q?.quoteNo ?? null;
      r.quoteId = q?.id ?? null;
    }
  } catch {
    for (const r of rows ?? []) {
      if (r.quoteStatus === undefined) r.quoteStatus = null;
      if (r.quoteNo === undefined) r.quoteNo = null;
      if (r.quoteId === undefined) r.quoteId = null;
    }
  }
}
