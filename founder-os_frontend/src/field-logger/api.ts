// field-logger/api.ts — the only places that talk to the Field Logger server.
//
// Console endpoints need the dashboard session; the phone door
// (/api/field-logger/*) takes the paired `fl_` token instead.
import { api } from "@/api/client";
import type { FieldDeviceRow, FieldPairingCode, FieldPairingIssued, FieldPosting } from "./types";

export function fieldAuth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function fieldRequest<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...fieldAuth(token), ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" && body.error ? body.error : `Request failed (${res.status})`);
  return body as T;
}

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

// ── Phone door (paired `fl_` token, no session) ────────────────────────────

export interface FieldMe {
  device: { id: string; label: string | null };
  member: { id: string; name: string };
  posting: FieldPosting | null;
  clientTypes: string[];
  today: string;
}

export interface SchemaField {
  key: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
}

export interface SchemaSection {
  key: string;
  title: string;
  fields: SchemaField[];
}

export interface ClientChoice {
  id: string;
  name: string;
  company: string;
  city: string;
  region: string;
  typeBase: string;
}

export interface VisitPayload {
  visitId: string;
  day: string;
  millName: string;
  keyContact?: string;
  designation?: string;
  phone?: string;
  clientType: string;
  fields?: Record<string, string>;
  extra?: Record<string, string>;
  remarks?: string;
}

export interface FieldPairResult {
  token: string;
  device: { id: string; label: string | null };
  member: { id: string; name: string };
  posting: FieldPosting | null;
}

export function pairFieldDevice(code: string, label: string): Promise<FieldPairResult> {
  return fieldRequest("", "/api/field-logger/pair", {
    method: "POST",
    body: JSON.stringify({ code, label, platform: typeof navigator !== "undefined" ? navigator.platform : "web" }),
  });
}

export function fetchFieldMe(token: string): Promise<FieldMe> {
  return fieldRequest<FieldMe>(token, "/api/field-logger/me");
}

export function unpairFieldDevice(token: string): Promise<{ ok: true }> {
  return fieldRequest<{ ok: true }>(token, "/api/field-logger/unpair", { method: "POST" });
}

export function fetchFieldSchema(token: string, clientType: string): Promise<{ sections: SchemaSection[] }> {
  return fieldRequest(token, `/api/field-logger/schema?clientType=${encodeURIComponent(clientType)}`);
}

export function searchFieldClients(token: string, q: string): Promise<{ results: ClientChoice[] }> {
  return fieldRequest(token, `/api/field-logger/customers/search?q=${encodeURIComponent(q)}`);
}

export function submitFieldVisit(token: string, body: VisitPayload): Promise<{ draft: { id: string; status: string }; created: boolean }> {
  return fieldRequest(token, "/api/field-logger/visits", { method: "POST", body: JSON.stringify(body) });
}

export function fetchMyVisits(token: string): Promise<{ visits: Array<{ id: string; status: string; day: string }> }> {
  return fieldRequest(token, "/api/field-logger/visits");
}
