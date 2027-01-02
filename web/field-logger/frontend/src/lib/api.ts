// api.ts — the only place this app talks to the server.
//
// Same-origin `/api/field-logger/*` (proxied to the Founder OS worker in dev
// and prod). Every call carries the paired `fl_` token; there is no session.
import type {
  CheckInPayload, CheckOutPayload, ClientChoice, ExpenseInput, ExpenseReceipt, FieldBootstrap,
  FieldExpense, FieldLocation, FieldLocationInput, FieldMe, FieldPairResult, PhoneVisit, SchemaSection,
  VisitAttachment, VisitContact, VisitPayload, VisitSession,
} from "./types";

export type {
  CheckInPayload, CheckOutPayload, ClientChoice, ExpenseInput, ExpenseReceipt, FieldBootstrap,
  FieldExpense, FieldLocation, FieldLocationInput, FieldMe, FieldPairResult, PhoneVisit, SchemaSection,
  VisitAttachment, VisitContact, VisitPayload, VisitSession,
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function request<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...auth(token), ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(typeof body?.error === "string" && body.error ? body.error : `Request failed (${res.status})`, res.status);
  return body as T;
}

export function pairDevice(code: string, label: string): Promise<FieldPairResult> {
  return request("", "/api/field-logger/pair", {
    method: "POST",
    body: JSON.stringify({ code, label, platform: navigator.platform ?? "web" }),
  });
}

export function fetchMe(token: string): Promise<FieldMe> {
  return request<FieldMe>(token, "/api/field-logger/me");
}

export function fetchBootstrap(token: string): Promise<FieldBootstrap> {
  return request<FieldBootstrap>(token, "/api/field-logger/bootstrap");
}

export function checkInVisit(token: string, body: CheckInPayload): Promise<{ session: VisitSession; created: boolean }> {
  return request(token, "/api/field-logger/checkin", { method: "POST", body: JSON.stringify(body) });
}

export function checkOutVisit(token: string, body: CheckOutPayload): Promise<{ session: VisitSession; created: boolean }> {
  return request(token, "/api/field-logger/checkout", { method: "POST", body: JSON.stringify(body) });
}

export function cancelVisitSession(token: string, sessionId: string): Promise<{ session: VisitSession; created: boolean }> {
  return request(token, "/api/field-logger/visit-session/cancel", { method: "POST", body: JSON.stringify({ sessionId }) });
}

export function fetchVisitSessions(token: string): Promise<{ sessions: VisitSession[] }> {
  return request(token, "/api/field-logger/visit-sessions");
}

export function unpairDevice(token: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(token, "/api/field-logger/unpair", { method: "POST" });
}

export function fetchSchema(token: string, clientType: string): Promise<{ sections: SchemaSection[] }> {
  return request(token, `/api/field-logger/schema?clientType=${encodeURIComponent(clientType)}`);
}

export function searchClients(token: string, q: string): Promise<{ results: ClientChoice[] }> {
  return request(token, `/api/field-logger/customers/search?q=${encodeURIComponent(q)}`);
}

export function submitVisit(token: string, body: VisitPayload): Promise<{ draft: PhoneVisit | { id?: string; status?: string }; created: boolean }> {
  return request(token, "/api/field-logger/visits", { method: "POST", body: JSON.stringify(body) });
}

export function updateVisit(token: string, visitId: string, body: Partial<VisitPayload>): Promise<{ draft: PhoneVisit }> {
  return request(token, `/api/field-logger/visits/${encodeURIComponent(visitId)}`, {
    method: "PATCH", body: JSON.stringify(body),
  });
}

export function fetchVisit(token: string, visitId: string): Promise<{ visit: PhoneVisit; attachments: VisitAttachment[] }> {
  return request(token, `/api/field-logger/visits/${encodeURIComponent(visitId)}`);
}

export function fetchSessionVisit(token: string, sessionId: string): Promise<{
  session: VisitSession; visit: PhoneVisit | null; attachments: VisitAttachment[];
}> {
  return request(token, `/api/field-logger/visit-sessions/${encodeURIComponent(sessionId)}/visit`);
}

export function fetchVisitAttachments(token: string, visitId: string): Promise<{ attachments: VisitAttachment[] }> {
  return request(token, `/api/field-logger/visits/${encodeURIComponent(visitId)}/attachments`);
}

export async function uploadVisitAttachment(
  token: string, visitId: string, kind: string, file: Blob, name: string, mime = "",
): Promise<{ attachment: VisitAttachment }> {
  const res = await fetch(`/api/field-logger/visits/${encodeURIComponent(visitId)}/attachments`, {
    method: "PUT",
    headers: {
      ...auth(token),
      "content-type": mime || file.type || "application/octet-stream",
      "x-file-name": name,
      "x-attachment-kind": kind,
    },
    body: file,
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(typeof body?.error === "string" && body.error ? body.error : `Upload failed (${res.status})`, res.status);
  return body as { attachment: VisitAttachment };
}

export function deleteVisitAttachment(token: string, visitId: string, attachmentId: string): Promise<{ ok: true }> {
  return request(token, `/api/field-logger/visits/${encodeURIComponent(visitId)}/attachments/${encodeURIComponent(attachmentId)}`, {
    method: "DELETE",
  });
}

export function fetchMyVisits(token: string): Promise<{ visits: Array<{ id: string; status: string; day: string }> }> {
  return request(token, "/api/field-logger/visits");
}

export function sendFieldLocation(token: string, body: FieldLocationInput): Promise<{ ok: true; location: FieldLocation }> {
  return request(token, "/api/field-logger/location", { method: "POST", body: JSON.stringify(body) });
}

export function fetchStateClients(token: string, state: string): Promise<{
  state: string; district: string; region: string; clients: ClientChoice[];
}> {
  return request(token, `/api/field-logger/clients?state=${encodeURIComponent(state)}`);
}

/** Older Worker fallback: state endpoint not deployed yet; use its district list. */
export function fetchLegacyDistrictClients(token: string, district: string): Promise<{
  district: string; region: string; state: string; clients: ClientChoice[];
}> {
  return request(token, `/api/field-logger/clients?district=${encodeURIComponent(district)}`);
}

export function submitExpense(token: string, body: ExpenseInput): Promise<{ expense: FieldExpense; created: boolean }> {
  return request(token, "/api/field-logger/expenses", { method: "POST", body: JSON.stringify(body) });
}

export async function uploadReceipt(token: string, expenseId: string, head: string, file: File): Promise<ExpenseReceipt> {
  const res = await fetch(`/api/field-logger/expenses/${encodeURIComponent(expenseId)}/receipts`, {
    method: "PUT",
    headers: {
      ...auth(token), "content-type": file.type || "application/octet-stream",
      "x-file-name": file.name, "x-expense-head": head,
    },
    body: file,
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" && body.error ? body.error : `Upload failed (${res.status})`);
  return body as ExpenseReceipt;
}

export function finalizeExpense(token: string, expenseId: string): Promise<{ expense: FieldExpense }> {
  return request(token, `/api/field-logger/expenses/${encodeURIComponent(expenseId)}/submit`, {
    method: "POST", body: JSON.stringify({}),
  });
}
