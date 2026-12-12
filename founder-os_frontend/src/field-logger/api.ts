// field-logger/api.ts — the only place the pairing console talks to the server.
//
// Backend mirror: founder-os_backend/src/worker/routes/field-logger.ts.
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
