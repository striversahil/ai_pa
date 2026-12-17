// sales-queue.ts — the Sales Lead Engine work queue (founder ask 2026-12-17).
// Served off the SAME cached scan as the management/procurement queues
// (`queues-cache.ts`), so it is COMPLETE (every pending enquiry, however old)
// at the cost of one KV read per render. Rows carry the platform quotation
// state + sales-side margin stripping, exactly like the list endpoint, and no
// media bytes (the opened row backfills its full media by id).
// Plus the newest-touched quoted rows (capped) for the "Quotation created"
// stage. Everything else (older quoted, won, lost) is found by search.
import type { EnquiryStore } from "../types";
import type { MeResponse } from "../../auth/types";
import { canManageRates, canSeeProcurementRequests, stripMarginFields } from "../scopes";
import { stripQueueMediaUrls } from "../redaction";
import { attachLocalQuoteState } from "./io";
import type { EnquiryResult } from "./types";
import { json } from "./pure";

export async function salesQueueList(store: EnquiryStore, me: MeResponse): Promise<EnquiryResult> {
  const { getManagementQueues } = await import("../queues-cache");
  const all = await getManagementQueues(store);
  // Fresh objects: the cached rows are shared across requests.
  const rows = [...(all.salesPending as any[]), ...(all.salesQuoted as any[])].map((e) => ({ ...e }));
  await attachLocalQuoteState(rows);
  const comments = await store.listCommentsFor(rows.map((e: any) => String(e.id)));
  const out = canManageRates(me)
    ? rows
    : rows.map((e) => stripMarginFields(e, { hideRequests: !canSeeProcurementRequests(me) }));
  return json(200, { enquiries: stripQueueMediaUrls(out), comments, total: out.length, computedAt: all.computedAt });
}
