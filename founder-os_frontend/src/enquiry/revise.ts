// Pure sales-side revision rules (no fetch, no React). Backend twin:
// `founder-os_backend/src/modules/enquiries/update-parts/pure.ts`
// (`revisionIncomplete` + `applySentRevision`) — mirror: keep the same names
// and semantics; guard `scripts/guards/enquiry-revision-conclude.test.mjs`.
import { isOpenSpecFlag } from "@/enquiry/queue";

type RevisionEnquiry = { sentRevisionAt?: string; rateStatus?: string };

/** Open sent-revision: management (or sales, by appending a line) reopened a
 *  `sent` enquiry. While the marker is set the row loops procurement →
 *  management → sent again, and only Sales can close the loop with
 *  "Conclude revision" once every NEW item is decided. */
export function isUnderRevision(enq: RevisionEnquiry | null | undefined): boolean {
  return !!String(enq?.sentRevisionAt ?? "").trim();
}

/**
 * Lines this revision OPENED: in the decision loop (quote is correct, nothing
 * bypasses it) and still without a final rate. Items decided when the
 * enquiry was first sent are NOT revision work — counting them is what made
 * "Conclude revision" unreachable on a mostly-decided enquiry.
 * Mirrors `pure.ts#revisionIncomplete` (BE returns the first index, this one
 * the items themselves so the button can name them).
 */
export function revisionUndecidedItems(items: any[] | null | undefined): any[] {
  return (Array.isArray(items) ? items : []).filter((it) => !isOpenSpecFlag(it) && !it?.rateAvailable && !(it as any)?.notAvailable
    && ((it as any)?.finalRate === undefined || (it as any)?.finalRate === null
      || !Number.isFinite(Number((it as any)?.finalRate))));
}

export function revisionIncomplete(items: any[] | null | undefined): boolean {
  return revisionUndecidedItems(items).length > 0;
}
