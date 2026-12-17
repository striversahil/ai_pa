// enquiry-threads/types.ts — mirror: founder-os_backend/src/modules/enquiry-threads/types.ts
// (guard scripts/guards/enquiry-threads.test.mjs). The server decides
// visibility per desk; the UI only renders what it is served.

export type ThreadDesk = 'sales' | 'procurement' | 'management';
/** 'sales' = sales <-> management. 'internal' = management <-> procurement
 *  (never served to the sales desk). */
export type ThreadChannel = 'sales' | 'internal';
export type ThreadStatus = 'open' | 'resolved';

/** What the query is about (founder decision 2026-11-21). Product queries are
 *  shared with Procurement (which answers as Management); rate negotiations
 *  stay Management-only. null = legacy thread created before categories. */
export type ThreadCategory = 'product_query' | 'rate_negotiation';
export const THREAD_CATEGORIES: readonly ThreadCategory[] = ['product_query', 'rate_negotiation'];

/** Which Review stage this query came from (founder ask 2026-12-17). Stamped
 *  by the server when the thread opens, from the enquiry's stage at that
 *  moment — a query on a SENT enquiry is a Quote Stage query. NULL = row
 *  created before stages existed; the panel derives its stage instead. */
export type ThreadStage = 'lead' | 'quote';
export const THREAD_STAGES: readonly ThreadStage[] = ['lead', 'quote'];

/** Enquiry-locker URL only (uploaded first via lib/imageFiles uploadMediaFile). */
export interface ThreadAttachment {
  url: string;
  name: string;
  type: 'image' | 'video' | 'pdf';
}
export const MAX_THREAD_ATTACHMENTS = 6;

export interface ThreadMessage {
  id: string;
  by: ThreadDesk;
  authorName: string;
  text: string;
  at: string;
  system?: boolean;
  attachments?: ThreadAttachment[];
  /** Management/procurement only: this reply is shown to Sales as Management.
   *  Never served to the sales desk. */
  masked?: boolean;
}

export interface EnquiryThread {
  id: string;
  enquiryId: string;
  itemIndex: number;
  itemName: string;
  channel: ThreadChannel;
  category: ThreadCategory | null;
  /** Review stage the query was raised from; null on legacy rows. */
  stage: ThreadStage | null;
  status: ThreadStatus;
  openedBy: ThreadDesk;
  waitingOn: ThreadDesk;
  /** Every desk that owes the next move (product queries wait on management
   *  and procurement). Server-masked: sales never sees 'procurement' here. */
  waitingOnAll?: ThreadDesk[];
  parentThreadId: string | null;
  messages: ThreadMessage[];
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  resolvedBy: ThreadDesk | null;
  enquiryLabel?: string;
}

export const DESK_LABEL: Record<ThreadDesk, string> = { sales: 'Sales', procurement: 'Procurement', management: 'Management' };

export const CATEGORY_LABEL: Record<ThreadCategory, string> = {
  product_query: 'Product query',
  rate_negotiation: 'Rate negotiation',
};

/** Desks this desk may start a thread with (mirror of backend channelBetween). */
export function startTargets(desk: ThreadDesk): ThreadDesk[] {
  if (desk === 'management') return ['sales', 'procurement'];
  return ['management'];
}

/** A category is chosen only when SALES raises a thread: it decides whether
 *  Procurement joins that conversation. A question Management asks Sales is
 *  private to those two desks (founder rule 2026-11-23), and the internal
 *  management↔procurement thread has none either. */
export function needsCategory(desk: ThreadDesk, to: ThreadDesk): boolean {
  return desk === 'sales' && to === 'management';
}

/** The other side of a thread from `desk`'s point of view. Procurement is
 *  never named to Sales — its reply reads as Management. */
export function counterpart(t: Pick<EnquiryThread, 'channel'>, desk: ThreadDesk): ThreadDesk {
  if (t.channel === 'internal') return desk === 'procurement' ? 'management' : 'procurement';
  return desk === 'sales' ? 'management' : 'sales';
}

/** Does this thread owe `desk` a reply? (Falls back to `waitingOn` for rows
 *  served before waitingOnAll existed.) */
export function isMyTurn(t: Pick<EnquiryThread, 'status' | 'waitingOn' | 'waitingOnAll'>, desk: ThreadDesk): boolean {
  if (t.status === 'resolved') return false;
  return (t.waitingOnAll ?? [t.waitingOn]).includes(desk);
}

/** The desk that raised the query. Only the raiser may mark it resolved or
 *  explicitly reopen it (founder rule 2026-12-15); the other side answers by
 *  replying. Mirror: backend/src/modules/enquiry-threads/pure.ts `isRaiser`. */
export function isRaiser(t: Pick<EnquiryThread, 'openedBy'>, desk: ThreadDesk): boolean {
  return t.openedBy === desk;
}
