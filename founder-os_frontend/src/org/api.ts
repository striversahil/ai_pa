// Org domain API module (fetch lives here — never in components).
// Endpoint mirror: founder-os_backend/src/worker/routes/org.ts.

export interface OrgLogin {
  id: string;
  email: string;
  name: string;
  scopes: string[];
  roles: string[];
  /** Chart positions from the login's roles (one per role, deduped). */
  positions?: string[];
  /** Last session createdAt (ISO) or null when the login never signed in. */
  lastLoginAt: string | null;
}

export interface OrgRoster {
  id: string;
  type: string;
  /** Every region the person holds, in order (first = primary). */
  regions: string[];
  /** Primary region (regions[0]) — kept for older display surfaces. */
  region: string;
  /** The Team Lead person this staff reports to, or null. */
  teamLeadId: string | null;
  whatsapp: string | null;
  phone: string | null;
  assignEstimateFollowUps: boolean;
  absentSince: string | null;
}

export interface OrgPerson {
  employee: {
    id: string; name: string; displayName?: string; email: string | null; loginEmail: string | null;
    phone: string | null; designation: string | null; department: string | null;
    active: boolean;
  };
  login: OrgLogin | null;
  roster: OrgRoster | null;
  /** Dashboard scopes this position suggests (pre-checked in the editor). */
  suggestedScopes: string[];
  /** Chart login position (display/suggestion only). */
  loginPosition?: string | null;
  canManage: boolean;
  /** True when employee.email + loginEmail are both set but differ. */
  emailMismatch?: boolean;
}

export interface OrgPeopleResponse {
  people: OrgPerson[];
  unlinkedLogins: Array<{ id: string; email: string; name: string }>;
}

export type OrgNameMode = "legal" | "display";

/** Org people labels: HR dashboard passes "legal"; every other mount uses the chosen display name. */
export function orgEmployeeName(employee: { name: string; displayName?: string }, mode: OrgNameMode = "display"): string {
  return mode === "legal"
    ? (employee.name || employee.displayName || "")
    : (employee.displayName || employee.name);
}

async function readError(res: Response): Promise<string> {
  try {
    const j: { error?: unknown } = await res.json();
    return String(j?.error ?? `request failed (${res.status})`);
  } catch {
    return `request failed (${res.status})`;
  }
}

/** Chart people, viewer-scoped server-side. Pass department to scope the read
 *  (the Sales Controller mounts the same chart with `Sales`). */
export async function fetchOrgPeople(department?: string | null): Promise<OrgPeopleResponse> {
  const url = department
    ? `/api/org/people?department=${encodeURIComponent(department)}`
    : "/api/org/people";
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type OrgWing = "Sales" | "Marketing" | "Operations";

export interface OrgChartPosition {
  id: string;
  title: string;
  titleKey: string;
  department: string | null;
  wing: OrgWing;
  reportsToId: string | null;
  reportsTo: string | null;
  isTop: boolean;
  isHead: boolean;
  loginPosition: string | null;
  order: number;
}

export interface OrgChartResponse {
  positions: OrgChartPosition[];
  top: string | null;
  departments: Array<{ name: string; headTitle: string | null; count: number }>;
  canManage: boolean;
  source: "db" | "seed";
}

export interface ChartPositionInput {
  title?: string;
  department?: string | null;
  wing?: OrgWing;
  reportsToId?: string | null;
  isHead?: boolean;
  loginPosition?: string | null;
}

export async function fetchOrgChart(): Promise<OrgChartResponse> {
  const res = await fetch("/api/org/chart", { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function createChartPosition(input: ChartPositionInput): Promise<OrgChartPosition> {
  const res = await fetch("/api/org/chart/positions", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function updateChartPosition(id: string, input: ChartPositionInput): Promise<OrgChartPosition> {
  const res = await fetch(`/api/org/chart/positions/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteChartPosition(id: string): Promise<{ ok: true }> {
  const res = await fetch(`/api/org/chart/positions/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export interface AssignPersonInput {
  position?: string;
  /** Full region list (0..N; first = primary). The legacy region/region2 pair
   *  is still accepted by the server but no longer sent by this client. */
  regions?: string[];
  /** Employee id of the Team Lead this person reports to (staff only). */
  teamLeadId?: string | null;
  assignEstimateFollowUps?: boolean;
  whatsapp?: string | null;
  officePhone?: string | null;
  /** Deprecated: HR never grants access (Users & Permissions owns it). Ignored by the server. */
  scopes?: string[];
  active?: boolean;
}

/** The single person save — position, sales fields, access, active. */
export async function saveOrgPerson(employeeId: string, input: AssignPersonInput): Promise<void> {
  const res = await fetch(`/api/org/people/${encodeURIComponent(employeeId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await readError(res));
}

export interface OrgRegion {
  id: string;
  code: string;
  name: string;
  tlLevel: "TL1" | "TL2";
  states: string[];
  order: number;
  active: boolean;
}

export interface OrgRegionsResponse {
  regions: OrgRegion[];
}

/** HR-owned region catalog (drives the person form's region chips). */
export async function fetchOrgRegions(): Promise<OrgRegionsResponse> {
  const res = await fetch("/api/org/regions", { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

