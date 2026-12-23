// enquiry/item-base.ts — "what I started from", sent beside every item save.
//
// mirror: founder-os_backend/src/modules/enquiries/item-merge.ts — with the
// rows an edit started from, the server can tell what THIS user changed from
// what somebody else saved meanwhile, keep both, and refuse only a real clash.
import type { EnquiryItem } from "../types";

/** The rows as the edit started, without what the merge never reads. */
export function itemBase(items: EnquiryItem[] | undefined): Partial<EnquiryItem>[] {
  return (items ?? []).map((it) => {
    const { loops, kypMissing, aiInferredProducts, ...rest } = it as any;
    void loops; void kypMissing; void aiInferredProducts;
    return rest;
  });
}

/** An edit box opened a while ago carries what it opened with (`editedFrom`);
 *  that, not the since-refreshed row, is what the edit started from. */
export function splitEditedFrom(items: EnquiryItem[], base: EnquiryItem[]): { items: EnquiryItem[]; base: EnquiryItem[] } {
  const from = new Map<string, Partial<EnquiryItem>>();
  const clean = items.map((it) => {
    const { editedFrom, ...rest } = it as any;
    if (editedFrom && rest.lineId) from.set(String(rest.lineId), editedFrom);
    return editedFrom ? (rest as EnquiryItem) : it;
  });
  return { items: clean, base: base.map((it) => ({ ...it, ...from.get(String((it as any).lineId ?? "")) })) };
}

/** A refused save (409 stale_item): which lines and fields clashed. */
export class SaveConflict extends Error {
  constructor(message: string, readonly lineIds: string[]) { super(message); }
}

export function saveError(data: any, fallback: string): Error {
  const message = (data && (data.error || data.message)) || fallback;
  return data?.code === "stale_item"
    ? new SaveConflict(message, (data.conflicts ?? []).map((c: any) => String(c?.lineId ?? "")))
    : new Error(message);
}
