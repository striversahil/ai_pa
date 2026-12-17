// Per-enquiry query status for compact list rows (Sales Lead Engine,
// 2026-12-17): how many of the enquiry's open queries Sales raised are still
// waiting on Management, and how many Management has answered (now Sales'
// turn). Pure — the caller passes the desk inbox's open threads.
import { isMyTurn, type EnquiryThread, type ThreadDesk } from "./types";

export interface EnquiryQueryStatus {
  /** Open queries on this enquiry visible to the desk. */
  open: number;
  /** Of those, the ones answered and now waiting on this desk. */
  answered: number;
}

export function queryStatusByEnquiry(open: EnquiryThread[], desk: ThreadDesk): Map<string, EnquiryQueryStatus> {
  const out = new Map<string, EnquiryQueryStatus>();
  for (const t of open) {
    if (t.status !== "open" || !t.enquiryId) continue;
    const s = out.get(t.enquiryId) ?? { open: 0, answered: 0 };
    s.open += 1;
    if (isMyTurn(t, desk)) s.answered += 1;
    out.set(t.enquiryId, s);
  }
  return out;
}
