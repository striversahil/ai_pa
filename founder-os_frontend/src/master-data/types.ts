// types.ts — Customer master shapes served by the worker.
//
// MIRROR: founder-os_backend/src/modules/master-data/types.ts (same field names;
// the backend is the source of truth — change both together).

import type { BusinessHistory } from './business-history';

export type {
  BusinessHistory, BusinessHistoryAccepted, BusinessHistoryDeclined,
  BusinessHistoryYear, DisplayCategory,
} from './business-history';
export type {
  CustomerFieldType, CustomerFieldDef, CustomerSectionDef, CustomerTypeSchema,
} from './extra';

import type { CustomerAgeingRow } from "@/debtors-tracker/types";

/** One master record's live receivables link (null = not in the debtors book). */
export interface MasterOutstanding {
  matched: boolean;
  customerKey: string;
  customer: CustomerAgeingRow | null;
}

export interface MasterRegion {
  region: string;
  zone: string;
  coverage: string;
  salesPerson: string;
  allottedName: string;
}

export type DuplicateReview = "open" | "keep-master" | "ignored";

/** One additional contact from the transformed extract's secondary_contact[]. */
export interface MasterContact {
  name: string;
  designation: string;
  phones: string[];
  emails: string[];
}

export interface MasterCustomer {
  id: string;
  zohoCustomerId: string;
  name: string;
  company: string;
  customerType: string;
  /** Every client type this client falls in (a customer may be Flour Mill AND
   * Conveyor Belt); the drawer asks the union of those schemas. */
  customerTypes: string[];
  typeBase: string;
  typeTag: string;
  status: string;
  contact: string;
  designation: string;
  region: string;
  unitRegions?: string[];
  zone: string;
  subArea: string;
  state: string;
  /** Resolved country from the backfill/import (never guessed: 'Unknown'). */
  country: string;
  /** District within the state (founder file 2026-11-14). '' = unplaced. */
  district: string;
  city: string;
  pincode: string;
  phones: string[];
  emails: string[];
  gstin: string;
  shippingAddress: string;
  billingAddress: string;
  officeAddress: string;
  factoryAddress: string;
  latitude: string;
  longitude: string;
  secondaryContacts: MasterContact[];
  secondaryContactCount: number;
  hasNote: boolean;
}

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

/** One physical unit/location of a customer (mig 0295) — mirror of backend. */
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

export interface MasterCustomerDetail extends MasterCustomer {
  /** Typed answers to the Controller-owned additional-information schema. */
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

/** Region-scoped KPI tiles — COUNT/SUM over the whole region, never a page.
 *  mirror: founder-os_backend/src/modules/master-data/types.ts MasterRowSummary */
export interface RowSummary {
  total: number;
  active: number;
  inactive: number;
  neverTouched: number;
  withOrders: number;
  duplicateGroups: number;
  duplicateOpenGroups: number;
  noPhone: number;
  noEmail: number;
  noGstin: number;
  noPincode: number;
}

export interface FilterOptions {
  types: string[];
  /** Countries present in the book. */
  countries: string[];
  /** States/provinces for the selected country (empty until one is picked). */
  states: string[];
  /** Route-synced districts for the selected state. */
  districts: string[];
  subAreas: string[];
  owners: string[];
  pipelines: string[];
}

/** GET /api/master-data/summary — header + region tabs (whole book), tiles +
 *  filter options (one region). Customers page via /api/master-data/customers.
 *  mirror: backend MasterSummary */
export interface MasterSummary {
  updatedAt: string;
  regions: MasterRegion[];
  total: number;
  byRegion: Record<string, number>;
  regionIds: string[];
  summary: RowSummary;
  options: FilterOptions;
}

export interface CustomerPatch {
  companyName?: string;
  contactPerson?: string;
  designation?: string;
  phones?: string[];
  emails?: string[];
  gstin?: string;
  pincode?: string;
  zone?: string;
  /** Legacy Zoho city columns — not a district source. */
  cityZoho?: string;
  cityVerified?: string;
  shippingAddress?: string;
  billingAddress?: string;
  officeAddress?: string;
  factoryAddress?: string;
  latitude?: string;
  longitude?: string;
  secondaryContacts?: MasterContact[];
  status?: string;
  notes?: string;
  region?: string;
  subArea?: string;
  state?: string;
  /** Manager-only geography, like state/subArea. */
  country?: string;
  /** Manager-only geography, like state/subArea. */
  district?: string;
  customerType?: string;
  customerTypes?: string[];
  /** Additional information — the server merges + typechecks it against the
   * union of the selected types' schemas. */
  extra?: Record<string, unknown>;
  typeTag?: string;
}

/** GET /api/master-data/customer-schema?types=a,b — the drawer's union. */
export interface CustomerExtraSchema {
  types: string[];
  sections: import('./extra').CustomerSectionDef[];
}

/** GET /api/master-data/customer-schema — the Controller's full config. */
export interface CustomerSchemaConfig {
  types: import('./extra').CustomerTypeSchema[];
}

/** One sales-head-allowed client-type base with its segment + book count. */
export interface TypeBaseEntry {
  base: string;
  segment: string;
  count: number;
}

export interface EditorEntry {
  userId: string;
  name: string;
  email: string;
  picture: string | null;
  isRoot: boolean;
  canEdit: boolean;
  implicit: boolean;
  appointedBy: string;
  appointedAt: string;
}

export interface MasterImportResult {
  received: number;
  inserted: number;
  updated: number;
  skipped: number;
  regions: number;
  /** mirror: backend types.ts MasterImportResult.fields — rows carrying each
   *  contact column (0 = the file itself was empty there). */
  fields?: {
    contactPerson: number; phones: number; emails: number; gstin: number; city: number;
    secondaryContacts: number; shippingAddress: number; billingAddress: number;
    officeAddress: number; factoryAddress: number; latitude: number; longitude: number;
    units?: number;
  };
  errors: string[];
}

export interface MasterCapabilities {
  canEdit: boolean;
  canEditAddresses?: boolean;
  canAppoint: boolean;
  canCreate: boolean;
  /** Root only — data transfer (2026-12-10). */
  canImport: boolean;
  canExport: boolean;
  canDelete: boolean;
}

/** One export field the picker can toggle (served by /export/fields). */
export interface ExportFieldOption {
  key: string;
  label: string;
  defaults: boolean;
}

export interface ExportFieldGroup {
  key: string;
  label: string;
  hint: string;
  fields: ExportFieldOption[];
}

export interface ExportFieldOptions {
  groups: ExportFieldGroup[];
  defaultKeys: string[];
}

/** Manual new-client form — mirrors backend CreateCustomerInput. The server
 *  assigns the synthetic MANUAL-<uuid> identity. */
export interface CreateCustomerInput {
  companyName?: string;
  customerTypes?: string[];
  status?: string;
  contactPerson?: string;
  designation?: string;
  phones?: string[];
  emails?: string[];
  gstin?: string;
  zone?: string;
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
  /** Optional units/locations created with the client. */
  units?: CustomerUnitInput[];
}
