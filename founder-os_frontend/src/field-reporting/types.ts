// types.ts — mirror of backend/src/modules/field-reporting/types.ts.
// Keep the field/target vocabulary byte-identical; the controller writes it
// as data and the worker validates it again.

export const DRAFT_FIELDS = [
  "day", "region", "city", "millName", "keyContact", "designation", "phone", "email",
  "rollerPlantNos", "attaChakkiNos", "chakkiSize", "runningTime", "products",
  "millAgeYrs", "machineBrand", "requirement", "nextFollowUpAt", "remarks",
] as const;

export type DraftField = (typeof DRAFT_FIELDS)[number];

export const DRAFT_FIELD_LABELS: Record<DraftField, string> = {
  day: "Visit date", region: "Region", city: "City", millName: "Mill name",
  keyContact: "Key contact", designation: "Designation", phone: "Phone",
  email: "E-mail", rollerPlantNos: "Roller plants", attaChakkiNos: "Atta chakkis",
  chakkiSize: "Chakki size", runningTime: "Running hours",
  products: "Products", millAgeYrs: "Mill age (years)",
  machineBrand: "Machine brand", requirement: "Requirement",
  nextFollowUpAt: "Next follow-up date", remarks: "Remarks",
};

export const STANDARD_TARGET_LABELS: Record<string, string> = {
  companyName: "Company name", contactPerson: "Contact person",
  designation: "Designation", phones: "Phone numbers", emails: "E-mail addresses",
  district: "District", state: "State", pincode: "Pincode", gstin: "GSTIN",
  addresses: "Address", notes: "Notes", secondaryContacts: "Additional contacts",
};

export const MAPPING_TRANSFORMS = ["text", "number", "integer", "date", "phone", "email"] as const;
export type MappingTransform = (typeof MAPPING_TRANSFORMS)[number];

export interface FieldMapping {
  sourceKey: string; sourceLabel: string; sourceType: string;
  draftField: DraftField | ""; customerTarget: string;
  transform: MappingTransform; required: boolean;
}

export interface SubmissionField {
  key: string; label: string; type: string; value: string;
  options?: Array<{ id: string; text: string }>;
}

export interface ExtraAnswer { key: string; label: string; value: string; type: string; }
export interface ReportContact {
  name: string; designation: string; phones: string[]; emails: string[];
  primary?: boolean;
}
export interface FieldVisitAttachment {
  id: string; draftId: string; sessionId: string; memberId: string;
  visitId: string; name: string; mime: string; bytes: number;
  kind: string; createdAt: string;
}
export interface ChangeSummaryItem {
  target: string; label: string; before: unknown; after: unknown;
  policy: string; kind: "new" | "update"; remark: string;
}
export interface MatchCandidate { id: string; name: string; region: string; state: string; typeBase: string; }
export interface MatchInfo {
  kind: "exact" | "fuzzy-unique" | "fuzzy-best" | "ambiguous" | "none" | "manual" | "";
  source: "auto" | "manual" | "none" | "";
  masterId: string; masterName: string; candidates: MatchCandidate[];
}

export interface FieldReportDraft {
  id: string; sourceId: string; sourceLabel: string; provider: string;
  instanceKey: string; formId: string; formName: string; clientType: string;
  externalSubmissionId: string; submittedAt: string; receivedAt: string;
  day: string; raw: Record<string, unknown>; mapped: Record<string, string>;
  extra: ExtraAnswer[]; mapping: FieldMapping[]; mappingVersion: number;
  regionRaw: string; region: string; staffId: string; staffName: string;
  match: MatchInfo; reviewReasons: string[];
  status: "draft" | "needs_review" | "confirmed" | "discarded";
  customerAction: "" | "update" | "create";
  confirmedCustomerId: string; appliedPatch: Record<string, unknown>;
  contacts: ReportContact[]; changeSummary: ChangeSummaryItem[];
  discardReason: string; confirmedBy: string; confirmedByName: string;
  confirmedAt: string; updatedBy: string; updatedByName: string;
  createdAt: string; updatedAt: string;
}

export interface FieldReportCapabilities {
  canEdit: boolean; canConfirm: boolean; canCreate: boolean; canManage: boolean;
}

export interface PromotionChange {
  target: string; label: string; before: unknown; after: unknown;
  policy: "fill" | "merge" | "append" | "overwrite";
  selected: boolean; blocked: boolean; reason: string;
  kind: "new" | "update"; remark: string;
}

export interface PromotionPreview {
  customerId: string; customerName: string; createNew: boolean;
  action?: "update" | "create";
  changes: PromotionChange[]; errors: string[]; selectedTargets: string[];
  nextExtra: Record<string, unknown>;
}

export interface CustomerChoice {
  id: string; name: string; company: string; city: string; region: string; typeBase: string;
  contacts?: ReportContact[];
}

export const REGION_CODES = ["R1", "R2", "R3", "R4"] as const;

export function draftFieldLabel(field: string): string {
  return DRAFT_FIELD_LABELS[field as DraftField] || field;
}

export function targetLabel(target: string): string {
  if (target.startsWith("extra.")) return target.slice(6).replace(/[_-]+/g, " ");
  return STANDARD_TARGET_LABELS[target] || target;
}
