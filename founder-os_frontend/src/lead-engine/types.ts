// lead-engine/types.ts — Lead Engine capture pipeline shapes.
// mirror: founder-os_backend/src/modules/core/leads.ts (capture section).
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
