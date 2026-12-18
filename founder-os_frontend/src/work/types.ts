// work/types.ts — the Work engine's wire types (mirror of
// `founder-os_backend/src/modules/ops/work.ts#shapeWorkAction` and the
// `/api/work/*` routes). Keep the two in step: a renamed field is a queue that
// silently stops showing it.
export type WorkView = "my" | "team" | "department" | "founder";

export type TaskStatus = "OPEN" | "ACKNOWLEDGED" | "IN_PROGRESS" | "BLOCKED" | "DONE" | "CANCELLED";

/** One task (`core_action`) as every queue returns it. */
export interface WorkAction {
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

export interface WorkQueue {
  view: WorkView;
  scope: string;
  count: number;
  actions: WorkAction[];
}

export interface TransitionResult {
  ok: boolean;
  from: string;
  to: string;
  action: WorkAction | null;
}
