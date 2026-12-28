export type AuditStatus = 'covered' | 'planned' | 'retired';

export interface AuditEventDef {
  /** Stable key stored in core_log.eventType. Never rename a covered key — history
   *  was written with it (add a new key and retire the old one instead). */
  key: string;
  /** The module that owns the event (core_log.domain). */
  domain: string;
  /** Business sentence for a human reading the trail. */
  summary: string;
  status: AuditStatus;
  /** Requires an application log-first batch for critical business actions. */
  atomic: boolean;
  /** Engine-level observation inside the original row transaction. */
  capture?: 'trigger';
  /** Where production emits it (covered only) — the guard checks the file exists. */
  file?: string;
  /** Why it is not covered yet (planned only). */
  blockedBy?: string;
}
