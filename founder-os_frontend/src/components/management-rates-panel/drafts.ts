// management-rates-panel/drafts.ts — what Management has typed, per item slot.
import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { EnquiryItem } from "../../types";

type Setter = Dispatch<SetStateAction<Record<number, any>>>;

/** Drafts are keyed by slot. When a line is added, removed or moved by someone
 *  else while the panel is open, move each draft along with its line, so a
 *  typed price can never land on the neighbouring item. */
export function useDraftsFollowLines(enquiryId: string, items: EnquiryItem[], setters: Setter[], onMoved: () => void): void {
  const ids = items.map((it) => String((it as any).lineId ?? ""));
  const key = ids.join(",");
  const seen = useRef({ enquiryId, ids, key });
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { enquiryId, ids, key };
    if (was.enquiryId !== enquiryId || was.key === key) return;
    const to = was.ids.map((id) => (id ? ids.indexOf(id) : -1));
    for (const set of setters) {
      set((prev) => Object.fromEntries(
        Object.entries(prev).flatMap(([slot, v]) => (to[Number(slot)] >= 0 ? [[to[Number(slot)], v]] : [])),
      ));
    }
    onMoved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enquiryId, key]);
}

const DECISION = [
  "selectedVendor", "selectedRateIdx", "markup", "finalRate",
  "finalDiscountPercent", "finalVendorDiscountPercent", "rateUnit",
] as const;

export type DecisionSeed = Record<string, EnquiryItem>;

export const decisionSeed = (items: EnquiryItem[]): DecisionSeed =>
  Object.fromEntries(items.map((it) => [String((it as any).lineId ?? ""), it]));

/** The typed prices started from the decision as it was when they were filled
 *  in, not from the latest refresh: otherwise a price another manager set in
 *  between would be put back to the old one without anyone noticing. */
export function withSeedDecision(items: EnquiryItem[], seed: DecisionSeed): EnquiryItem[] {
  return items.map((it) => {
    const from: any = seed[String((it as any).lineId ?? "")];
    if (!from) return it;
    const out: any = { ...it };
    for (const f of DECISION) out[f] = from[f];
    return out;
  });
}
