// digital-marketing/types.ts — live DM lead dashboard payload (mirror of
// founder-os_backend/src/modules/dm-leads/service.ts#getDigitalMarketingLeadDashboard).
import type { LeadAttribution } from "@/lead-attribution/types";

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
  attribution?: LeadAttribution | null;
}

/** Product Database tab — read-only catalogue + type choices + media counts. */
export interface DmProductDatabaseProduct {
  id: string;
  key: string;
  label: string;
  category: string;
  aliases: string[];
  active: boolean;
  concluded: boolean;
  typeSpecKey: string;
  typeSpecLabel: string;
  typeChoices: string[];
  orderSheetEnabled: boolean;
  attachmentCount: number;
}

export interface DmProductDatabasePayload {
  categories: string[];
  products: DmProductDatabaseProduct[];
  total: number;
  generatedAt: string;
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

export interface OrderSheetTemplatePayload {
  template: string;
  defaultTemplate: string;
  isDefault: boolean;
  updatedAt: string | null;
  updatedBy: string;
}

export interface OrderSheetTemplatePreview {
  html: string;
  selectedType: string;
  typeSpecKey: string;
  typeSpecLabel: string;
  typeChoices: string[];
  productId: string;
}
