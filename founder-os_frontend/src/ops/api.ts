// ops/api.ts — every fetch the Admin Management console makes.
//
// Components never call `fetch` directly (house rule): they go through the hooks
// in useOps.ts, which call these functions, which call the shared `api` client.
// Backend mirror: `founder-os_backend/src/worker/routes/ops.ts`.
import { api } from "@/api/client";
import type {
  Condition,
  CoveragePage,
  EffectRow,
  PreviewResult,
  RuleRow,
  UnclassifiedPage,
  OpsWorkPage,
} from "./types";

export type RecordedEvent = {
  id: string; sequence: number; fields: string | null; domain: string; eventType: string; createdAt: string;
  entityType: string; entityId: string; actorId: string; source: string;
};

export function fetchRecorded(limit: number, q: string, kind: string, until: number) {
  const qs = new URLSearchParams({ cursor: "1", limit: String(limit), q, kind, until: String(until) });
  return api.get<{ rows: RecordedEvent[]; head: number; next: number | null }>(
    `/ops/unclassified/recorded?${qs}`,
  );
}

export function fetchRecordedStats(q: string, kind: string, until: number) {
  const page = 1, limit = 1;
  const qs = new URLSearchParams({ page: String(page), limit: String(limit), q, kind, until: String(until) });
  return api.get<{ rows: RecordedEvent[]; triggers: number; head: number; page: number; limit: number; total: number; totalPages: number }>(
    `/ops/unclassified/recorded?${qs}`,
  );
}

export const fetchUnclassified = (params: { page: number; limit: number; q?: string; sort?: string; eventType?: string }) => {
  const qs = new URLSearchParams();
  qs.set("page", String(params.page));
  qs.set("limit", String(params.limit));
  if (params.q) qs.set("q", params.q);
  if (params.sort) qs.set("sort", params.sort);
  if (params.eventType) qs.set("eventType", params.eventType);
  return api.get<UnclassifiedPage>(`/ops/unclassified?${qs.toString()}`);
};

export const fetchCoverage = (params: { page: number; limit: number; q?: string; eventType?: string }) => {
  const qs = new URLSearchParams();
  qs.set("page", String(params.page));
  qs.set("limit", String(params.limit));
  if (params.q) qs.set("q", params.q);
  if (params.eventType) qs.set("eventType", params.eventType);
  return api.get<CoveragePage>(`/ops/coverage?${qs.toString()}`);
};

export const fetchRules = (params: { page: number; limit: number; q?: string; eventType?: string }) => {
  const qs = new URLSearchParams();
  qs.set("page", String(params.page));
  qs.set("limit", String(params.limit));
  if (params.q) qs.set("q", params.q);
  if (params.eventType) qs.set("eventType", params.eventType);
  return api.get<{ rows: RuleRow[]; total: number; page: number; limit: number; totalPages: number }>(`/ops/rules?${qs.toString()}`);
};

export const fetchRuleEffects = (ruleId: string) => api.get<{ rows: EffectRow[] }>(`/ops/rules/${encodeURIComponent(ruleId)}/effects`);

export const previewCondition = (eventType: string, condition: Condition) =>
  api.post<PreviewResult>("/ops/preview", { eventType, condition });

export interface SaveRuleInput {
  id?: string;
  eventType: string;
  name?: string;
  priority?: number;
  condition?: Condition;
  note?: string;
  actions: { kind: "ignore" | "notify" | "task"; params?: Record<string, unknown> }[];
  applyBackfill?: boolean;
}

export const saveRule = (input: SaveRuleInput) => api.post<{ ok: boolean; rule: RuleRow }>("/ops/rules", input);

export const retireRule = (id: string) => api.del<{ ok: boolean; rule: RuleRow }>(`/ops/rules/${encodeURIComponent(id)}`);

/** The HR employee roster — the notify rule's explicit recipients (§8.3 Phase 3). */
export const fetchRecipients = () =>
  api.get<{ people: { employee: { id: string; name: string; displayName: string; department: string | null } }[] }>("/org/people");
/** Live work + needs-assignment for management (§12.3, P3-6). */
export const fetchOpsWork = (params: { page: number; limit: number; q?: string }) => {
  const qs = new URLSearchParams();
  qs.set("page", String(params.page));
  qs.set("limit", String(params.limit));
  if (params.q) qs.set("q", params.q);
  return api.get<OpsWorkPage>(`/ops/work?${qs.toString()}`);
};

export type PilotRow = { sequence: number; source: string; enquiry: string; at: string; evidence: string; status: string; version: string | null };
export const previewSourcing = (input: {eventType:string; cursor:number; mode:string; conditions: {field:string;value:boolean|number}[]}) =>
  api.post<{rows:PilotRow[]; ceiling:number; next:number|null}>("/ops/pilot/preview", input);

export type SourcingResult = { source:string; owner?:string; status:string; phase?:string; due?:number; alerts?:{at:number;recipient:string}[] };
export const simulateSourcing = (input:Record<string,unknown>) =>
  api.post<{simulation:{results:SourcingResult[]}}>("/ops/pilot/preview",input);
