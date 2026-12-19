// HR Utility + employee performance + policy PDF API calls. Split out of api.ts
// to keep both files under the 400-line boundary; api.ts re-exports these.
import type {
  HrCleaningBoard, HrCleaningTask, HrEmployeePerformance, HrPolicyPdf, HrUtilityContact,
} from "./types";
import { jsonRequest, readError } from "./http";

// ── Policy PDF (mig 0265) ──────────────────────────────────────────────────

export async function uploadPolicyPdf(file: File): Promise<HrPolicyPdf | null> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/human-resources/policy/pdf", { method: "POST", body: form });
  if (!res.ok) throw new Error(await readError(res));
  const body = await res.json();
  return (body?.pdf ?? null) as HrPolicyPdf | null;
}

export async function deletePolicyPdf(): Promise<void> {
  const res = await jsonRequest("/api/human-resources/policy/pdf", "DELETE");
  if (!res.ok) throw new Error(await readError(res));
}

// ── Utility: contact details + daily cleaning checklist ────────────────────

export async function listUtilityContacts(): Promise<HrUtilityContact[]> {
  const res = await fetch("/api/human-resources/utility/contacts", { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  const body = await res.json();
  return Array.isArray(body?.contacts) ? body.contacts : [];
}

export async function saveUtilityContact(payload: Record<string, unknown>, id?: string): Promise<HrUtilityContact> {
  const res = await jsonRequest(
    id ? `/api/human-resources/utility/contacts/${id}` : "/api/human-resources/utility/contacts",
    id ? "PATCH" : "POST",
    payload,
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteUtilityContact(id: string): Promise<void> {
  const res = await jsonRequest(`/api/human-resources/utility/contacts/${id}`, "DELETE");
  if (!res.ok) throw new Error(await readError(res));
}

export async function fetchCleaningBoard(date: string): Promise<HrCleaningBoard> {
  const res = await fetch(`/api/human-resources/utility/cleaning?date=${encodeURIComponent(date)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function saveCleaningTask(payload: Record<string, unknown>, id?: string): Promise<HrCleaningTask> {
  const res = await jsonRequest(
    id ? `/api/human-resources/utility/cleaning/tasks/${id}` : "/api/human-resources/utility/cleaning/tasks",
    id ? "PATCH" : "POST",
    payload,
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteCleaningTask(id: string): Promise<void> {
  const res = await jsonRequest(`/api/human-resources/utility/cleaning/tasks/${id}`, "DELETE");
  if (!res.ok) throw new Error(await readError(res));
}

export async function setCleaningMark(taskId: string, date: string, done: boolean): Promise<{ done: boolean }> {
  const res = await jsonRequest("/api/human-resources/utility/cleaning/marks", "PUT", { taskId, date, done });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

// ── Employee performance + delegation view ─────────────────────────────────

export async function fetchEmployeePerformance(memberId: string, month: string): Promise<HrEmployeePerformance> {
  const res = await fetch(
    `/api/human-resources/members/${encodeURIComponent(memberId)}/performance?month=${encodeURIComponent(month)}`,
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** HR attendance adjustment: a status override needs a remark; status null resets. */
export async function adjustAttendance(rows: Array<{ memberId: string; date: string; status: string | null; remark: string }>): Promise<{ saved: number }> {
  const res = await jsonRequest("/api/human-resources/attendance", "PUT", { rows });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
