// Sales region catalog client (Sales Controller).
// Backend mirror: founder-os_backend/src/worker/routes/sales-regions.ts.
import { api } from "@/api/client";

export interface SalesRegion {
  id: string;
  code: string;
  name: string;
  tlLevel: "TL1" | "TL2";
  states: string[];
  districts: string[];
  order: number;
  active: boolean;
  /** Active people holding this region (0..N regions each). */
  seats: number;
  /** Who holds it — the Team Leads and the staff they can manage. */
  staff: RegionStaff;
}

export interface RegionStaff {
  teamLeads: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string; type: string }>;
}

export interface SalesRegionsData {
  regions: SalesRegion[];
  districtPool?: string[];
  /** Region codes allowed for each district by the India geography map. */
  districtRegions?: Record<string, string[]>;
}

export const REGION_CODES = ["R1", "R2", "R3", "R4"] as const;

export function fetchSalesRegions(): Promise<SalesRegionsData> {
  return api.get<SalesRegionsData>("/api/sales/regions");
}

export function updateSalesRegion(code: string, body: Record<string, unknown>): Promise<SalesRegion> {
  return api.patch<SalesRegion>(`/api/sales/regions/${encodeURIComponent(code)}`, body);
}


export interface DistrictSequenceSaveResult {
  ok: true;
  regions: Record<string, string[]>;
  changedRegions: string[];
  moved: Array<{ district: string; from: string; to: string }>;
  customers: number;
  estimates: number;
  quotes: number;
  orders: number;
}

export function saveDistrictSequence(regions: Record<string, string[]>, confirmed: boolean): Promise<DistrictSequenceSaveResult> {
  return api.put<DistrictSequenceSaveResult>("/api/sales/regions/districts", { regions, confirmed });
}


export interface GeographySharedState {
  state: string;
  regions: string[];
  zones: string[];
}

export interface GeographyReport {
  stateCount: number;
  cityCount: number;
  pincodeCount: number;
  uniqueStates: number;
  sharedStates: GeographySharedState[];
  flagMismatches: Array<{ state: string; provided: boolean; computed: boolean }>;
}

export interface GeographyStateSummary {
  stateKey: string;
  state: string;
  isUniqueAmongRegion: boolean;
  regions: string[];
  cityCount: number;
  pincodeCount: number;
}

export interface SalesGeographyData {
  states: GeographyStateSummary[];
  report: GeographyReport;
  updatedAt: string;
  updatedBy: string;
}

export interface GeographySaveResult extends SalesGeographyData {
  ok: true;
  recomputed?: { customers: number; estimates: number; quotes: number; orders: number } | null;
}

export function fetchSalesGeography(): Promise<SalesGeographyData> {
  return api.get<SalesGeographyData>("/api/sales/regions/geography");
}

export function saveSalesGeography(json: string, confirmed: boolean): Promise<GeographySaveResult> {
  return api.put<GeographySaveResult>("/api/sales/regions/geography", { json, confirmed });
}
