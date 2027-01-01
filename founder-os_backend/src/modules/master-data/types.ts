// types.ts — Customer master data shapes (D1 rows ↔ dashboard payload).
//
// The master table is the Zoho customer book: one row per Zoho customer, keyed
// by `zohoCustomerId` so re-imports upsert instead of duplicating. Region/zone
// come from the master extract (R1–R4) and match the live sales roster; the
// telecalling board's region copy is a separate concern.
//
// Layout mirrors src/modules/enquiries/: pure shapes here, parsers in parse.ts,
// persistence in store.ts, read/write lifecycles in service.ts. The per-type
// additional-information shapes live in customer-schema.ts (re-exported here).

import type { BusinessHistory } from './business-history';

export type {
  BusinessHistory, BusinessHistoryAccepted, BusinessHistoryDeclined,
  BusinessHistoryYear, DisplayCategory,
} from './business-history';
export type {
  CustomerFieldType, CustomerFieldDef, CustomerSectionDef, CustomerTypeSchema,
} from './customer-schema';

/** One R1–R4 row from the master extract's `summary`. */
export interface MasterRegion {
  region: string;
  zone: string;
  coverage: string;
  salesPerson: string;
  allottedName: string;
}

/** One additional contact carried by the transformed extract
 * (secondary_contact[]): a name, a designation and their own phone numbers. */
export interface MasterContact {
  name: string;
  designation: string;
  phones: string[];
  emails: string[];
}

/** A customer row as served to the dashboard (compact — table + search). */
export interface MasterCustomer {
  id: string;
  zohoCustomerId: string;
  name: string;
  company: string;
  customerType: string;
  /** Every client type the row falls in (multi-type clients record the union
   * of those schemas). customerTypeBase below is the PRIMARY one. */
  customerTypes: string[];
  /** Normalized family ("Flour Mill") — the value the type filter uses. */
  typeBase: string;
  /** State/country qualifier carried by the raw type ("MP", "Nepal"). */
  typeTag: string;
  status: string;
  contact: string;
  designation: string;
  region: string;
  /** Distinct regions of this client's units (multi-region clients). */
  unitRegions?: string[];
  zone: string;
  subArea: string;
  state: string;
  /** Resolved country (backfill + import); never guessed — 'Unknown' when the
   *  source row has no geography evidence. */
  country: string;
  /** The legacy manager-only district (India Post mapping, 2026-11-14).
   *  '' = unplaced. Imports never write it; the drawer shows City instead. */
  district: string;
  city: string;
  pincode: string;
  phones: string[];
  emails: string[];
  gstin: string;
  /** Every address the transformed extract carries. '' = not in the file. */
  shippingAddress: string;
  billingAddress: string;
  officeAddress: string;
  factoryAddress: string;
  /** location.lattitude / location.longitute — text (decimals/blanks). */
  latitude: string;
  longitude: string;
  /** secondary_contact[] — the extra people on the account. */
  secondaryContacts: MasterContact[];
  /** Count for list rows without shipping the whole array twice. */
  secondaryContactCount: number;
  owner: string;
  pipeline: string;
  estCount: number;
  lastEstimateDate: string;
  soCount: number;
  lastSalesOrderDate: string;
  duplicateGroup: string;
  duplicateConfidence: string;
  duplicateAction: string;
  duplicateReview: DuplicateReview;
  hasNote: boolean;
}

/** Fields a unit may override (NULL = inherit company default; explicit
 *  ''/[]/{} = blank override). Client types stay company-level. */
export interface CustomerUnitOverrides {
  contactPerson: string | null;
  designation: string | null;
  phones: string[] | null;
  emails: string[] | null;
  secondaryContacts: MasterContact[] | null;
  gstin: string | null;
  notes: string | null;
  shippingAddress: string | null;
  billingAddress: string | null;
  officeAddress: string | null;
  factoryAddress: string | null;
  extra: Record<string, unknown> | null;
}

/** One physical unit/location of a customer (mig 0295). Geography + region
 *  are unit-owned and required; no company fallback region. */
export interface CustomerUnit {
  id: string;
  customerId: string;
  name: string;
  country: string;
  state: string;
  district: string;
  pincode: string;
  latitude: string;
  longitude: string;
  region: string;
  zone: string;
  overrides: CustomerUnitOverrides;
  createdAt: string;
  updatedAt: string;
}

/** Unit create/update payload. Absent key = keep existing override; null =
 *  clear override (inherit); value (including '') = set explicit override. */
export interface CustomerUnitInput {
  id?: string;
  name?: string;
  country?: string;
  state?: string;
  district?: string;
  pincode?: string;
  latitude?: string;
  longitude?: string;
  contactPerson?: string | null;
  designation?: string | null;
  phones?: string[] | null;
  emails?: string[] | null;
  secondaryContacts?: MasterContact[] | null;
  gstin?: string | null;
  notes?: string | null;
  shippingAddress?: string | null;
  billingAddress?: string | null;
  officeAddress?: string | null;
  factoryAddress?: string | null;
  extra?: Record<string, unknown> | null;
}

/** Full record for the drawer (list rows stay lean; addresses are heavy). */
export interface MasterCustomerDetail extends MasterCustomer {
  /** Typed answers to the Controller-owned additional-information schema
   * (keyed by field key; validated server-side on every write). */
  extra: Record<string, unknown>;
  cityZoho: string;
  cityVerified: string;
  citySource: string;
  locationBasis: string;
  notes: string;
  reviewedBy: string;
  reviewedAt: string;
  updatedAt: string;
  /** Per-year accepted/declined history (read-only; mig 0211/0212). */
  businessHistory: BusinessHistory;
  /** Physical units/locations (empty = company-only client). */
  units: CustomerUnit[];
}

export type DuplicateReview = 'open' | 'keep-master' | 'ignored';

export const DUPLICATE_REVIEWS: DuplicateReview[] = ['open', 'keep-master', 'ignored'];

export function isDuplicateReview(v: unknown): v is DuplicateReview {
  return typeof v === 'string' && (DUPLICATE_REVIEWS as string[]).includes(v);
}

/** Region-scoped KPI tiles (COUNT/SUM over the whole region, never a page). */
export interface MasterRowSummary {
  total: number;
  active: number;
  inactive: number;
  /** 0 estimates and 0 sales orders — never quoted. */
  neverTouched: number;
  withOrders: number;
  duplicateGroups: number;
  duplicateOpenGroups: number;
  noPhone: number;
  noEmail: number;
  noGstin: number;
  noPincode: number;
}

export interface MasterFilterOptions {
  types: string[];
  /** Every country present in the live book. */
  countries: string[];
  /** States/provinces for the selected country (empty until one is picked). */
  states: string[];
  /** Route-synced districts for the selected state. */
  districts: string[];
  subAreas: string[];
  owners: string[];
  pipelines: string[];
}

/** GET /api/master-data/summary (+ the workspace data payload, region ''):
 *  header + region tabs over the whole book, tiles/options for one region.
 *  Customer rows page separately via GET /api/master-data/customers. */
export interface MasterSummary {
  /** Last audited write (import / edit / review) — the header stamp. */
  updatedAt: string;
  regions: MasterRegion[];
  /** Whole live book. */
  total: number;
  byRegion: Record<string, number>;
  /** Region ids present in the data, in R1..R4 order. */
  regionIds: string[];
  summary: MasterRowSummary;
  options: MasterFilterOptions;
}

/** Fields an appointed editor may change. Region ownership stays with
 *  sales-head (see EDITOR_FIELDS vs MANAGER_FIELDS in service.ts).
 *  Client type is editor-assignable but value-constrained: the base must be
 *  one of the sales-head's allowed bases (ClientTypeRule); the tag is a free
 *  qualifier. The server normalizes both into customerType/base/tag. */
export interface CustomerPatch {
  displayName?: string;
  companyName?: string;
  contactPerson?: string;
  designation?: string;
  phones?: string[];
  emails?: string[];
  gstin?: string;
  pincode?: string;
  zone?: string;
  /** Legacy Zoho city columns (not a district source). */
  cityZoho?: string;
  cityVerified?: string;
  shippingAddress?: string;
  billingAddress?: string;
  officeAddress?: string;
  factoryAddress?: string;
  latitude?: string;
  longitude?: string;
  /** Repeatable additional contacts — validated + normalised server-side. */
  secondaryContacts?: MasterContact[];
  status?: string;
  notes?: string;
  region?: string;
  subArea?: string;
  state?: string;
  /** Resolved country, manager-only geography like state/subArea. */
  country?: string;
  /** Manager-only geography, like state/subArea. */
  district?: string;
  customerType?: string;
  /** Multi-type selection (the union of their schemas is required). The server
   * derives customerTypeBase/typeTag and validates every key against the
   * sales-head's allowed bases. */
  customerTypes?: string[];
  /** Additional information — merged with the stored values, then typechecked
   * against the union schema before it lands. */
  extra?: Record<string, unknown>;
  typeTag?: string;
}

/** Manual new-client form (POST /api/master-data/customers). The server owns
 *  the synthetic MANUAL-<uuid> identity and validates the type vocabulary. */
export interface CreateCustomerInput {
  companyName?: string;
  customerTypes?: string[];
  status?: string;
  contactPerson?: string;
  designation?: string;
  phones?: string[];
  emails?: string[];
  gstin?: string;
  country?: string;
  state?: string;
  /** Route-synced district / geography city hub — required unless the state is unique. */
  district?: string;
  pincode?: string;
  latitude?: string;
  longitude?: string;
  shippingAddress?: string;
  billingAddress?: string;
  officeAddress?: string;
  factoryAddress?: string;
  notes?: string;
  /** Optional units/locations created in the same request. */
  units?: CustomerUnitInput[];
}

/** Audit log row (insert-only) — who changed what, when. */
export interface MasterDataAuditEntry {
  actorId: string;
  actorName: string;
  action: 'editor-grant' | 'editor-revoke' | 'customer-create' | 'customer-edit' | 'customer-delete' | 'duplicate-review' | 'customer-schema' | 'import' | 'field-report-update' | 'field-report-create'
    | 'change-requested' | 'change-approved' | 'change-rejected' | 'history-append'
    | 'unit-create' | 'unit-edit' | 'unit-delete';
  entityId: string;
  /** Client name (or other label) carried on the core_log row. */
  label?: string;
  note?: string | null;
  detail?: Record<string, unknown>;
}

/** Incremental result of a JSON import. */
export interface MasterImportResult {
  received: number;
  inserted: number;
  updated: number;
  skipped: number;
  regions: number;
  /** Rows that actually carried each contact column — a 0 means the FILE was
   *  empty there, not that the parser dropped it. */
  fields?: {
    contactPerson: number; phones: number; emails: number; gstin: number; city: number;
    secondaryContacts: number; shippingAddress: number; billingAddress: number;
    officeAddress: number; factoryAddress: number; latitude: number; longitude: number;
    units?: number;
  };
  errors: string[];
}

/** Canonical row produced by parse.toImportCustomer() — the only shape the
 *  store's upsert accepts. Mirrors the master extract with normalized values
 *  (phones/emails arrays, YYYY-MM-DD dates, derived type family/tag). */
export interface ImportCustomer {
  id: string;
  zohoCustomerId: string;
  region: string;
  zone: string;
  subArea: string;
  state: string;
  country: string;
  pincode: string;
  displayName: string;
  companyName: string;
  customerType: string;
  customerTypes: string[];
  typeBase: string;
  typeTag: string;
  status: 'Active' | 'Inactive';
  contactPerson: string;
  designation: string;
  phones: string[];
  emails: string[];
  secondaryContacts: MasterContact[];
  shippingAddress: string;
  billingAddress: string;
  officeAddress: string;
  factoryAddress: string;
  latitude: string;
  longitude: string;
  gstin: string;
  owner: string;
  pipelineStage: string;
  estimateCount: number;
  lastEstimateDate: string;
  salesOrderCount: number;
  lastSalesOrderDate: string;
  cityZoho: string;
  cityVerified: string;
  citySource: string;
  locationBasis: string;
  duplicateGroup: string;
  duplicateConfidence: string;
  suggestedAction: string;
  /** Manager-owned district; written only when the file carries the key. */
  district?: string;
  /** Typed additional-information answers (only when the file carried them). */
  extra?: Record<string, unknown>;
  /** Canonical keys the source row actually CARRIED (key present, even empty).
   *  The upsert overwrites only these; absent keys keep stored values
   *  (founder decision 2026-12-10). */
  present?: string[];
  /** Lead requirement text (conveyor/trader imports). Seeded on insert; on update
   *  it overwrites only when the file carries a notes key. */
  notes: string;
  /** Units carried by the file (only when the file carries a Units key). */
  units?: CustomerUnitInput[];
}
