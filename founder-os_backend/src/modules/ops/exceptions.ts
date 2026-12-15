// modules/ops/exceptions.ts — "the recipient resolved to no login" (§8.3).
//
// An employee without a linked login is an ASSIGNMENT EXCEPTION, never a silent
// drop: the row is surfaced in the console's "Needs assignment" section so
// management can act on it. Shared by the notify and task outcomes.
function newId(): string {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `ex-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}

export interface AssignmentExceptionInput {
  logId?: string;
  entityType?: string;
  entityId?: string;
  reason: string;
}

/** Never throws: an exception note must not fail the outcome it describes. */
export async function recordAssignmentException(env: any, e: AssignmentExceptionInput): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  try {
    await db
      .prepare(`INSERT INTO hlp_assignment_exception (id, logId, entityType, entityId, reason, at) VALUES (?,?,?,?,?,?)`)
      .bind(
        newId(),
        String(e.logId ?? ''),
        String(e.entityType ?? ''),
        String(e.entityId ?? ''),
        String(e.reason ?? '').slice(0, 300),
        new Date().toISOString(),
      )
      .run();
  } catch {
    /* never throw */
  }
}