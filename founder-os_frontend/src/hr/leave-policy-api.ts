// HR leave types, attendance Summary range, leave allowance preview, and
// Controller policy re-sync API calls. Re-exported from ./api.ts.
import { jsonRequest, readError } from "./http";
import type {
  HrAttendanceSummaryRange, HrLeaveAllowancePreview, HrLeaveType,
  HrPolicyResyncPreview,
} from "./types";

function listFrom(body: unknown): HrLeaveType[] {
  const list = (body as { leaveTypes?: unknown } | null)?.leaveTypes;
  return Array.isArray(list) ? (list as HrLeaveType[]) : [];
}

export async function listLeaveTypes(): Promise<HrLeaveType[]> {
  const res = await fetch("/api/human-resources/leave-types", { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return listFrom(await res.json());
}

export async function createLeaveType(payload: Record<string, unknown>): Promise<HrLeaveType> {
  const res = await jsonRequest("/api/human-resources/leave-types", "POST", payload);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function updateLeaveType(id: string, payload: Record<string, unknown>): Promise<HrLeaveType> {
  const res = await jsonRequest(`/api/human-resources/leave-types/${encodeURIComponent(id)}`, "PATCH", payload);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function archiveLeaveType(id: string): Promise<HrLeaveType> {
  const res = await jsonRequest(`/api/human-resources/leave-types/${encodeURIComponent(id)}`, "DELETE");
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAttendanceSummaryRange(from: string, to: string): Promise<HrAttendanceSummaryRange> {
  const res = await fetch(`/api/human-resources/attendance/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchLeaveAllowancePreview(leaveId: string): Promise<HrLeaveAllowancePreview> {
  const res = await fetch(`/api/human-resources/leave-requests/${encodeURIComponent(leaveId)}/allowance`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function previewPolicyResync(month: string): Promise<HrPolicyResyncPreview> {
  const res = await fetch(`/api/human-resources/policy/resync?month=${encodeURIComponent(month)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function applyPolicyResync(month: string): Promise<HrPolicyResyncPreview> {
  const res = await jsonRequest("/api/human-resources/policy/resync", "POST", { month });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
