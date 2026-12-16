// Sales business-unit (BU) catalog client (Sales Controller + enquiry form).
// Backend mirror: founder-os_backend/src/worker/routes/sales-organizations.ts.
import { api } from "@/api/client";

export interface SalesOrganization {
  id: string;
  /** Stable key stored on the rows this BU segments (enquiry / quote / SO). */
  code: string;
  name: string;
  shortName: string;
  active: boolean;
  sortOrder: number;
  /** Pre-selects the enquiry form. Exactly one active default. */
  isDefault: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrganizationsData {
  organizations: SalesOrganization[];
}

/** The catalog is announced on the quotation event (quote views) and the
 *  telecalling event (the enquiry form), so both stay live. */
export const ORG_EVENTS = ["core-quotes", "telecalling"];

export function fetchOrganizations(): Promise<SalesOrganizationsData> {
  return api.get<SalesOrganizationsData>("/api/sales/organizations");
}

export function createOrganization(body: Record<string, unknown>): Promise<SalesOrganization> {
  return api.post<SalesOrganization>("/api/sales/organizations", body);
}

export function updateOrganization(code: string, body: Record<string, unknown>): Promise<SalesOrganization> {
  return api.patch<SalesOrganization>(`/api/sales/organizations/${encodeURIComponent(code)}`, body);
}

/** The code a new enquiry pre-selects: the marked default, else the first
 *  active unit, else '' (mirror of modules/sales-organizations/admin.ts). */
export function defaultOrganizationCode(list: SalesOrganization[]): string {
  return (list.find((o) => o.isDefault && o.active) ?? list.find((o) => o.active) ?? list[0])?.code ?? "";
}

/** Display label for a code that may no longer be in the catalog. */
export function organizationLabel(list: SalesOrganization[], code: string): string {
  const hit = list.find((o) => o.code === code);
  if (hit) return hit.shortName || hit.name || hit.code;
  return code ? code : "Unmapped";
}
