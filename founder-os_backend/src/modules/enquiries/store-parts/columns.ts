// store-parts/columns.ts — which Enquiry columns a save writes. Only the ones it
// changes: writing the whole row put back whatever another save had just changed.
import type { Enquiry } from "../types";

const JSON_COLUMNS = new Set(["imageUrls", "activities", "additionalRequirements", "items"]);
const COLUMNS = [
  "estNumber", "organizationId", "dailyNo", "source", "enquiryNumber", "sourceLead", "location",
  "clientCompany", "contactName", "contactEmail", "contactPhone", "title", "description", "priority",
  "status", "rateStatus", "procurementSubmittedAt", "sentRevisionAt", "assignedAgentId", "fieldStaffId",
  "loggedByAgentId", "imageUrls", "activities", "additionalRequirements", "items",
];

export function changedColumns(row: Enquiry, updates: Record<string, any>): { cols: string[]; binds: any[] } {
  const cols = COLUMNS.filter((c) => updates[c] !== undefined);
  const value = (c: string) => {
    const v = (row as any)[c];
    if (JSON_COLUMNS.has(c)) return JSON.stringify(v ?? []);
    return c === "dailyNo" ? (v ?? null) : String(v ?? "");
  };
  return {
    cols: [...cols, "searchText", "updatedAt"],
    binds: [...cols.map(value), String((row as any).searchText ?? ""), row.updatedAt],
  };
}
