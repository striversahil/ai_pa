import type {
  EmployeeInfo, HrAttendanceResponse, HrAttendanceRow, HrDevice, HrEmployee, HrSiteResponse, MeResponse,
  PairResponse, PairingCodeResponse, PunchResponse, QueueResponse, SiteDetail,
} from "./types";

const BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown> | null;
  constructor(message: string, status: number, code = "request_failed", details: Record<string, unknown> | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  deviceToken?: string;
  hrToken?: string;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.deviceToken) headers["X-Device-Token"] = options.deviceToken;
  if (options.hrToken) headers.Authorization = `Bearer ${options.hrToken}`;
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError("Could not reach the attendance server. Check your connection and try again.", 0, "network_error");
  }
  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try { data = JSON.parse(text) as Record<string, unknown>; } catch { data = {}; }
  }
  if (!response.ok) {
    throw new ApiError(
      typeof data.error === "string" ? data.error : "Something went wrong.",
      response.status,
      typeof data.code === "string" ? data.code : "request_failed",
      data,
    );
  }
  return data as T;
}

export const api = {
  health: () => request<{ ok: boolean; time: string }>("/api/health"),
  pair: (code: string, label: string) => request<PairResponse>("/api/pair", { method: "POST", body: { code, label } }),
  me: (token: string) => request<MeResponse>("/api/me", { deviceToken: token }),
  unpair: (token: string) => request<{ ok: true }>("/api/device/unpair", { method: "POST", deviceToken: token }),
  punch: (token: string, body: Record<string, unknown>) => request<PunchResponse>("/api/attendance/punch", { method: "POST", deviceToken: token, body }),
  hrLogin: (passcode: string) => request<{ token: string; expiresAt: string }>("/api/hr/login", { method: "POST", body: { passcode } }),
  hrMe: (hrToken: string) => request<{ ok: true }>("/api/hr/me", { hrToken }),
  hrLogout: (hrToken: string) => request<{ ok: true }>("/api/hr/logout", { method: "POST", hrToken }),
  getAttendance: (hrToken: string, date: string) => request<HrAttendanceResponse>(`/api/hr/attendance?date=${encodeURIComponent(date)}`, { hrToken }),
  saveAttendance: (hrToken: string, date: string, rows: Array<Record<string, unknown>>) =>
    request<{ ok: true; updated: number }>("/api/hr/attendance", { method: "PUT", hrToken, body: { date, rows } }),
  getEmployees: (hrToken: string) => request<{ employees: HrEmployee[] }>("/api/hr/employees", { hrToken }),
  addEmployee: (hrToken: string, body: Record<string, unknown>) => request<{ ok: true; employee: HrEmployee }>("/api/hr/employees", { method: "POST", hrToken, body }),
  updateEmployee: (hrToken: string, id: string, body: Record<string, unknown>) => request<{ ok: true; employee: HrEmployee }>(`/api/hr/employees/${encodeURIComponent(id)}`, { method: "PATCH", hrToken, body }),
  getDevices: (hrToken: string) => request<{ devices: HrDevice[] }>("/api/hr/devices", { hrToken }),
  createPairingCode: (hrToken: string, employeeId: string) =>
    request<PairingCodeResponse>(`/api/hr/employees/${encodeURIComponent(employeeId)}/pairing-code`, { method: "POST", hrToken }),
  revokeDevice: (hrToken: string, id: string) => request<{ ok: true }>(`/api/hr/devices/${encodeURIComponent(id)}/revoke`, { method: "POST", hrToken }),
  getSite: (hrToken: string) => request<HrSiteResponse>("/api/hr/site", { hrToken }),
  saveSite: (hrToken: string, body: Record<string, unknown>) => request<{ ok: true; site: SiteDetail }>("/api/hr/site", { method: "PUT", hrToken, body }),
  getQr: (hrToken: string) => request<{ ok: true; site: SiteDetail; qr: { id: string; payload: string; createdAt: string } }>("/api/hr/qr", { method: "POST", hrToken }),
  rotateQr: (hrToken: string) => request<{ ok: true; qr: { id: string; payload: string; createdAt: string } }>("/api/hr/qr/rotate", { method: "POST", hrToken }),
  disableQr: (hrToken: string) => request<{ ok: true }>("/api/hr/qr/disable", { method: "POST", hrToken }),
  getQueue: (hrToken: string, limit = 50) => request<QueueResponse>(`/api/hr/queue-events?limit=${limit}`, { hrToken }),
};

export type { HrAttendanceRow, HrEmployee, EmployeeInfo };
