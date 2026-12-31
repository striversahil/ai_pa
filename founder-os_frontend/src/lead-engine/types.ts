// lead-engine/types.ts — Lead Engine capture pipeline shapes.
// mirror: founder-os_backend/src/modules/core/leads.ts (capture section).
import type { LeadAttribution } from "@/lead-attribution/types";

export type CaptureStage = "new" | "qualified" | "unqualified";

export interface CaptureLead {
  id: string;
  leadNo: string;
  stage: CaptureStage | "";
  clientCompany: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  location: string;
  productText: string;
  qtyText: string;
  specText: string;
  sourceName: string;
  sourceRaw: string;
  /** The exact unstructured language the lead came in. */
  rawText: string;
  expectedRateAmount: number | null;
  disqualifyReason: string;
  reasonDetail: string;
  /** Who deleted the linked enquiry; '' when marked unqualified in Quick Capture. */
  unqualifiedBy: string;
  qualifiedBy: string;
  qualifiedAt: string;
  enquiryId: string;
  estimateId: string;
  estNumber: string;
  occurredAt: string;
  /** Exact capture time (ISO) — drives the pending stopwatch on New rows. */
  createdAt: string;
  /** List summary: follow-up thread count + latest / next follow-up instant. */
  followupCount?: number;
  lastFollowupAt?: string;
  nextFollowUpAt?: string;
  /** Campaign attribution snapshot (ap_flow WhatsApp/Meta/email campaigns). */
  attribution?: LeadAttribution | null;
}

export type FollowupAttachmentType = "image" | "video" | "pdf";

export interface CaptureFollowupAttachment {
  name: string;
  type: FollowupAttachmentType;
  url: string;
}

export interface CaptureFollowup {
  id: string;
  leadId: string;
  authorId: string;
  authorName: string;
  text: string;
  /** ISO instant for the next follow-up ("" = none). */
  nextFollowUpAt: string;
  attachments: CaptureFollowupAttachment[];
  enquiryCommentId?: string;
  createdAt: string;
}

/** Summary carried on the live `leads` event by ap_flow / DM Lead Capture. */
export interface DigitalLeadSummary {
  id: string;
  leadNo: string;
  sourceName: string;
  contactName: string;
  clientCompany: string;
  rawText: string;
  createdAt: string;
}

export interface CaptureCounts {
  all: number;
  new: number;
  qualified: number;
  unqualified: number;
}

export const STAGE_LABEL: Record<CaptureStage, string> = {
  new: "New",
  qualified: "Qualified",
  unqualified: "Unqualified",
};
