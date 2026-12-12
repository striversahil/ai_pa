// field-logger/api.ts — the console side of the Field Logger server.
//
// Console endpoints need the dashboard session. The phone lives in its own
// website now (web/field-logger) and talks to /api/field-logger/* with its
// paired `fl_` token — nothing in this dashboard touches the phone door.
import { api } from "@/api/client";
import type { FieldDeviceRow, FieldPairingCode, FieldPairingIssued, FieldPosting } from "./types";

export function fetchFieldPostings(): Promise<{ postings: FieldPosting[] }> {
  return api.get<{ postings: FieldPosting[] }>("/api/sales/field/postings");
}

export function saveFieldPosting(memberId: string, region: string, city: string): Promise<{ posting: FieldPosting }> {
  return api.put<{ posting: FieldPosting }>("/api/sales/field/postings", { memberId, region, city });
}

export function fetchFieldRoute(region: string): Promise<{ region: string; zone: string; districts: string[] }> {
  return api.get(`/api/sales/field/route?region=${encodeURIComponent(region)}`);
}

export function fetchFieldCodes(): Promise<{ codes: FieldPairingCode[] }> {
  return api.get<{ codes: FieldPairingCode[] }>("/api/sales/field/pairing-codes");
}

export function issueFieldCode(memberId: string): Promise<FieldPairingIssued> {
  return api.post<FieldPairingIssued>("/api/sales/field/pairing-codes", { memberId });
}

export function cancelFieldCode(id: string): Promise<{ ok: true }> {
  return api.del<{ ok: true }>(`/api/sales/field/pairing-codes/${encodeURIComponent(id)}`);
}

export function fetchFieldDevices(): Promise<{ devices: FieldDeviceRow[] }> {
  return api.get<{ devices: FieldDeviceRow[] }>("/api/sales/field/devices");
}

export function revokeFieldDevice(id: string): Promise<{ ok: true }> {
  return api.del<{ ok: true }>(`/api/sales/field/devices/${encodeURIComponent(id)}`);
}

// ── Console review (session-gated) ────────────────────────────────────────

export interface ExpenseReceipt {
  id: string;
  name: string;
  mime: string;
  bytes: number;
}

export interface FieldExpense {
  id: string;
  memberId: string;
  day: string;
  region: string;
  city: string;
  fromPlace: string;
  toPlace: string;
  dealerName: string;
  localFares: number;
  stationFares: number;
  hotelStay: number;
  outstationMeal: number;
  total: number;
  status: "pending" | "approved" | "rejected";
  submittedAt: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  receipts: ExpenseReceipt[];
}

export function fetchConsoleExpenses(params: {
  region?: string; status?: string; from?: string; to?: string; page?: number; staffId?: string;
}): Promise<{ rows: FieldExpense[]; total: number; page: number; limit: number }> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, String(v));
  const suffix = q.toString();
  return api.get(`/api/sales/field/expenses${suffix ? `?${suffix}` : ""}`);
}

export function reviewConsoleExpense(id: string, action: "approve" | "reject", note?: string): Promise<{ expense: FieldExpense }> {
  return api.post<{ expense: FieldExpense }>(`/api/sales/field/expenses/${encodeURIComponent(id)}/review`, { action, note });
}
