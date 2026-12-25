// digital-marketing/types.ts — live DM lead dashboard payload (mirror of
// founder-os_backend/src/modules/dm-leads/service.ts#getDigitalMarketingLeadDashboard).
export type DmLeadStage = "new" | "qualified" | "unqualified";

export interface DmLeadRow {
  id: string;
  leadNo: string;
  stage: DmLeadStage | "";
  sourceName: string;
  contactName: string;
  clientCompany: string;
  contactPhone: string;
  rawText: string;
  occurredAt: string;
  createdAt: string;
  qualifiedAt: string;
  enquiryId: string;
  enquiryNumber: string;
  estNumber: string;
  reason: string;
  unqualifiedBy: string;
}

export interface DmLeadDashboard {
  meta: {
    from: string;
    to: string;
    label: string;
    kind: "preset" | "custom";
    clamped?: boolean;
    today: string;
    generatedAt: string;
  };
  counts: {
    total: number;
    new: number;
    qualified: number;
    unqualified: number;
  };
  rows: DmLeadRow[];
}
