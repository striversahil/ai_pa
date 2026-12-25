// api.ts — the only place this app talks to the server.
//
// Same-origin `/api/field-logger/*` (proxied to the Founder OS worker in dev
// and prod). Every call carries the paired `fl_` token; there is no session.
import type {
  CheckInPayload, CheckOutPayload, ClientChoice, ExpenseInput, ExpenseReceipt, FieldBootstrap,
  FieldExpense, FieldLocation, FieldLocationInput, FieldMe, FieldPairResult, SchemaSection,
  VisitPayload, VisitSession,
} from "./types";

export type {
  CheckInPayload, CheckOutPayload, ClientChoice, ExpenseInput, ExpenseReceipt, FieldBootstrap,
  FieldExpense, FieldLocation, FieldLocationInput, FieldMe, FieldPairResult, SchemaSection,
  VisitPayload, VisitSession,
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

export function submitVisit(token: string, body: VisitPayload): Promise<{ draft: { id: string; status: string }; created: boolean }> {
  return request(token, "/api/field-logger/visits", { method: "POST", body: JSON.stringify(body) });
}

export function fetchMyVisits(token: string): Promise<{ visits: Array<{ id: string; status: string; day: string }> }> {
  return request(token, "/api/field-logger/visits");
}

export function sendFieldLocation(token: string, body: FieldLocationInput): Promise<{ ok: true; location: FieldLocation }> {
  return request(token, "/api/field-logger/location", { method: "POST", body: JSON.stringify(body) });
}

export function fetchDistrictClients(token: string, district: string): Promise<{
  district: string; region: string; state: string; clients: ClientChoice[];
}> {
  return request(token, `/api/field-logger/clients?district=${encodeURIComponent(district)}`);
}

export function fetchMyExpenses(token: string): Promise<{ rows: FieldExpense[]; total: number }> {
  return request(token, "/api/field-logger/expenses");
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

export async function openReceipt(token: string, receiptId: string): Promise<string> {
  const res = await fetch(`/api/field-logger/receipts/${encodeURIComponent(receiptId)}`, {
    headers: auth(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Receipt unavailable (${res.status})`);
  return URL.createObjectURL(await res.blob());
}
