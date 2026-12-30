// modules/core-quote/scopes.ts — who may use Sales → Quotation.
// Quote viewers/writers = root/admin or the `telecalling` scope (the Sales
// audience, same as the Analyzer + Follow up). Template + numbering writes are
// sales-head/root (worker/routes/sales-access.ts#requireSalesManager), enforced
// server-side — never only hidden in the UI (plan §9).
export function canUseQuotes(viewer: { isAdmin?: boolean; has: (scope: string) => boolean } | null | undefined): boolean {
  return !!viewer && (!!viewer.isAdmin || viewer.has('telecalling'));
}

/** Read + delegated follow-up (history, notes, re-delegation) also opens to
 *  the Management Panel audience. Sales-only mutations stay on canUseQuotes. */
export function canReadQuotes(viewer: { isAdmin?: boolean; has: (scope: string) => boolean } | null | undefined): boolean {
  return canUseQuotes(viewer) || !!viewer?.has('enquiry-management');
}

/** Live event every quotation write broadcasts (FE subscribes to it). */
export const QUOTE_LIVE_EVENT = 'core-quotes';
