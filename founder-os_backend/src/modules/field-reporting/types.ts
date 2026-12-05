// types.ts — field-reporting contracts shared by ingestion, review and UI.
//
// A configured form is identified by (provider, account, formId). The mapping
// is deliberately data, not code: a new Tally form or a future form provider
// is connected from Sales Controller without a deploy.

export const DRAFT_FIELDS = [
  "day", "region", "city", "millName", "keyContact", "designation", "phone",
  "rollerPlantNos", "attaChakkiNos", "chakkiSize", "runningTime", "products",
  "millAgeYrs", "machineBrand", "requirement", "remarks",
] as const;

export type DraftField = (typeof DRAFT_FIELDS)[number];

export const DRAFT_FIELD_LABELS: Record<DraftField, string> = {
  day: "Visit date", region: "Region", city: "City", millName: "Mill name",
  keyContact: "Key contact", designation: "Designation", phone: "Phone",
  rollerPlantNos: "Roller plants", attaChakkiNos: "Atta chakkis",
  chakkiSize: "Chakki size", runningTime: "Running hours",
  products: "Products", millAgeYrs: "Mill age (years)",
  machineBrand: "Machine brand", requirement: "Requirement", remarks: "Remarks",
};

export const STANDARD_CUSTOMER_TARGETS = [
  "companyName", "contactPerson", "designation", "phones", "emails",
  "cityZoho", "state", "pincode", "gstin", "addresses", "notes",
] as const;

export const STANDARD_TARGET_LABELS: Record<string, string> = {
  companyName: "Company name", contactPerson: "Contact person",
  designation: "Designation", phones: "Phone numbers", emails: "E-mail addresses",
  cityZoho: "City", state: "State", pincode: "Pincode", gstin: "GSTIN",
  addresses: "Address", notes: "Notes",
};

export type MappingTransform = "text" | "number" | "integer" | "date" | "phone" | "email";
export const MAPPING_TRANSFORMS: MappingTransform[] = [
  "text", "number", "integer", "date", "phone", "email",
];

export interface FieldMapping {
  sourceKey: string;
  sourceLabel: string;
  sourceType: string;
  /** Empty when the answer is reference-only (customer target or extra). */
  draftField: DraftField | "";
  /** Empty, a STANDARD_CUSTOMER_TARGETS member, or `extra.<schema key>`. */
  customerTarget: string;
  transform: MappingTransform;
  required: boolean;
}

export interface FieldReportSource {
  id: string;
  label: string;
  provider: string;
  instanceKey: string;
  formId: string;
  formName: string;
  clientType: string;
  active: boolean;
  mapping: FieldMapping[];
  regionOwners: Record<string, string>;
  mappingVersion: number;
  lastDeliveryAt: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
  draftCounts?: Record<string, number>;
}

export interface SubmissionField {
  key: string;
  label: string;
  type: string;
  value: string;
  /** Raw option ids/objects are kept only for display, never as a target. */
  options?: Array<{ id: string; text: string }>;
}

export interface FieldSubmission {
  provider: string;
  formId: string;
  formName: string;
  externalSubmissionId: string;
  submittedAt: string;
  fields: SubmissionField[];
}

export interface ExtraAnswer { key: string; label: string; value: string; type: string; }
export interface MatchCandidate { id: string; name: string; region: string; state: string; typeBase: string; }

export interface MatchInfo {
  kind: "exact" | "fuzzy-unique" | "fuzzy-best" | "ambiguous" | "none" | "manual" | "";
  source: "auto" | "manual" | "none" | "";
  masterId: string;
  masterName: string;
  candidates: MatchCandidate[];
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
}

export interface PromotionPreview {
  customerId: string; customerName: string; createNew: boolean;
  changes: PromotionChange[]; errors: string[]; selectedTargets: string[];
  nextExtra: Record<string, unknown>;
}

export interface FieldReportOptions {
  accounts: Array<{ provider: string; providerLabel: string; instanceKey: string; label: string; enabled: boolean }>;
  forms: Array<{ provider: string; instanceKey: string; formId: string; formName: string; lastSeenAt: string; fields: SubmissionField[] }>;
  clientTypes: Array<{ base: string; segment: string; count: number }>;
  staff: Array<{ id: string; name: string; region: string }>;
  extraFields: Array<{ key: string; label: string; type: string; typeKey: string }>;
}

export const REGION_CODES = ["R1", "R2", "R3", "R4"] as const;

export function isDraftField(value: unknown): value is DraftField {
  return typeof value === "string" && (DRAFT_FIELDS as readonly string[]).includes(value);
}

export function isStandardTarget(value: unknown): boolean {
  return typeof value === "string" && (STANDARD_CUSTOMER_TARGETS as readonly string[]).includes(value);
}
