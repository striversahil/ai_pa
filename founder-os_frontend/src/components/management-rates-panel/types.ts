// Extracted verbatim from ManagementRatesPanel.tsx by scripts/refactor/split-module.mjs.
// ManagementRatesPanel.tsx re-exports everything public here, so existing imports keep working.
import type { Enquiry, EnquiryItem } from "@/types";

export type MarkupMode = "percent" | "final";

export interface ManagementRatesPanelProps {
  enquiry: Enquiry;
  /** `from` = the items the edit started from (default: the ones shown). */
  onSave: (items: EnquiryItem[], finalize: boolean, from?: EnquiryItem[]) => Promise<void> | void;
  /** Item split inside the enquiry (ItemDeskTabs): render only these item
   *  cards. Omitted = every item. Saves still build from ALL items. */
  itemFilter?: (index: number) => boolean;
  /** Show the "Closed — decision made" summary (default true). */
  closedSummary?: boolean;
  /** Lead Engine capture id: raw aiPending specs collapse behind it. */
  captureLeadNo?: string;
}
