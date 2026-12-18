// ops/types.ts — the Admin Management console's wire types.
//
// Mirror of `founder-os_backend/src/modules/ops/api.ts` + `queue.ts` (the
// payloads `/api/ops/*` returns). Keep the two in step: a field renamed on the
// server is a console that silently stops showing it.
import type { Paged } from "@/lib/paging";

export type CondOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "contains" | "exists" | "changed";

export interface Predicate {
  path: string;
  op: CondOp;
  value?: unknown;
}

export interface Condition {
  all?: Predicate[];
  any?: Predicate[];
}

export interface UnclassifiedGroup {
  eventType: string;
  entityType: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  preview: {
    domain?: string;
    source?: string;
    entityType?: string;
    entityId?: string;
    changes?: Record<string, unknown>;
  };
  /** Field-presence strip: how many sampled rows carried the path. */
  fields: { path: string; present: number; total: number }[];
  /** Changed-field expansion for `*.updated` (from `changes`). */
  changed: { field: string; count: number }[];
}

export interface UnclassifiedPage {
  groups: UnclassifiedGroup[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  totals: { rows: number; groups: number };
}

export interface CoverageRow {
  eventType: string;
  conditionHash: string;
  decision: string;
  priority: number;
  reviewAt: string | null;
  decidedBy: string;
  updatedAt: string;
  ruleId: string | null;
  ruleName: string;
  ruleEnabled: boolean;
  ruleVersion: number | null;
}

export interface CoverageKpi {
  eligibleTypes: number;
  coveredTypes: number;
  uncoveredTypes: number;
  coveragePercent: number;
  queued: { rows: number; groups: number };
  decisions: Record<string, number>;
}

export interface CoveragePage extends Paged<CoverageRow> {
  kpi: CoverageKpi;
}

export interface RuleAction {
  kind: "ignore" | "notify" | "task";
  params?: {
    employeeIds?: string[];
    title?: string;
    body?: string;
    /** task actions (Phase 4): explicit assignee + an offset due date. */
    assigneeId?: string;
    category?: string;
    dueInHours?: number;
    priority?: string;
  };
}

export interface RuleRow {
  id: string;
  eventType: string;
  name: string;
  priority: number;
  enabled: boolean;
  continueMatch: boolean;
  conditionJson: string;
  conditionHash: string;
  version: number;
  note: string;
  updatedAt: string;
  actions: RuleAction[];
}

export interface PreviewResult {
  scanned: number;
  matched: number;
  hash: string;
  sample: { logId: string; preview?: Record<string, unknown> }[];
}

export interface EffectRow {
  eventId: string;
  resolution: string;
  resolvedAt: string;
  eventType: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

/** The group the console is classifying, plus the scope the admin chose. */
export interface ClassifyTarget {
  eventType: string;
  entityType: string;
  count: number;
  preview: UnclassifiedGroup["preview"];
  fields: UnclassifiedGroup["fields"];
  changed: UnclassifiedGroup["changed"];
}
/** A live task in the management view (§12.3) — the same `core_action` rows. */
export interface OpsWorkRow {
  id: string;
  category: string;
  title: string;
  entityType: string | null;
  entityId: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  priority: string;
  status: string;
  createdAt: string | null;
}

/** An event whose recipient resolved to no login (§8.3, P3-6). */
export interface AssignmentExceptionRow {
  id: string;
  logId: string;
  entityType: string;
  entityId: string;
  reason: string;
  at: string;
}

export interface OpsWorkPage extends Paged<OpsWorkRow> {
  exceptions: AssignmentExceptionRow[];
}
