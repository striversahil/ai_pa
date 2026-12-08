// customer-records/changes.ts — telecaller edits waiting for a team lead /
// sales head (mig 0220). Mirrors founder-os_backend/src/modules/master-data/
// change-requests.ts (ChangeRequest) and worker/routes/customer-changes.ts.
import type { CustomerPatch } from "@/master-data/types";

export interface ChangeRequest {
  id: string;
  customerId: string;
  customerName: string;
  region: string;
  changes: { fields: string[]; before: Record<string, unknown>; after: Record<string, unknown> };
  note: string;
  status: "pending" | "approved" | "rejected" | "superseded";
  requestedBy: string;
  requestedByName: string;
  createdAt: string;
  decidedByName: string;
  decisionNote: string;
  decidedAt: string;
  needsSalesHead: boolean;
  canDecide?: boolean;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.error || `Request failed (${res.status})`);
  return body as T;
}

export async function proposeCustomerChange(id: string, patch: CustomerPatch, note: string): Promise<ChangeRequest> {
  const r = await call<{ request: ChangeRequest }>(`/api/master-data/customers/${encodeURIComponent(id)}/change-requests`, {
    method: "POST", body: JSON.stringify({ patch, note }),
  });
  return r.request;
}

export async function fetchCustomerChanges(id: string): Promise<ChangeRequest[]> {
  return (await call<{ requests: ChangeRequest[] }>(`/api/master-data/customers/${encodeURIComponent(id)}/change-requests`)).requests ?? [];
}

export async function fetchChangeQueue(): Promise<ChangeRequest[]> {
  return (await call<{ requests: ChangeRequest[] }>("/api/master-data/change-requests?status=pending")).requests ?? [];
}

export async function approveCustomerChange(id: string, note = ""): Promise<ChangeRequest> {
  return (await call<{ request: ChangeRequest }>(`/api/master-data/change-requests/${encodeURIComponent(id)}/approve`, {
    method: "POST", body: JSON.stringify({ note }),
  })).request;
}

export async function rejectCustomerChange(id: string, note: string): Promise<ChangeRequest> {
  return (await call<{ request: ChangeRequest }>(`/api/master-data/change-requests/${encodeURIComponent(id)}/reject`, {
    method: "POST", body: JSON.stringify({ note }),
  })).request;
}
