// audit-catalog.ts — the ONE list of business events this system records.
//
// Why a catalogue and not free-text `action` strings: the database can only answer
// 'who did what, as part of which journey' for events that were declared. This file
// is the contract the audit explorer, the guards and the docs all read, so an event
// that exists in code but not here is a finding, not a typo.
//
// `atomic` says how the event must be written — and it is enforced, not advisory:
//
//   atomic: true   a CRITICAL business mutation. Its INSERT must ride the caller's
//                  own db.batch() via logInBatch(), so the mutation and its audit
//                  row commit together. Guard `core-log` fails a `covered` entry
//                  that is missing `atomic: true`, and fails the string
//                  'writeAuditOrFail' anywhere (a standalone throwing audit is not
//                  an atomicity guarantee).
//
//   atomic: false  non-critical (a view, a technical transport failure). writeLog()
//                  is fine: it never throws, so it never breaks the action.
//
// `status` is the honest coverage state, never an aspiration:
//
//   covered     production emits it today. `file` names where.
//   planned     declared here, not emitted yet (the next phase's work queue).
//   retired     no longer emitted; kept so historical rows still resolve a label.
//
// Naming: `<subject>.<verb-past>` — 'estimate.sent', 'customer.updated'. The subject
// is the business thing, never the table or the module.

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
  atomic: boolean;
  /** Where production emits it (covered only) — the guard checks the file exists. */
  file?: string;
  /** Why it is not covered yet (planned only). */
  blockedBy?: string;
}

export const AUDIT_CATALOG: readonly AuditEventDef[] = [
// ── Master data (Customer Master) ───────────────────────────────────────────
// The client book is the record every other module keys on: a wrong overwrite is
// unrecoverable from the row alone, so every write is a CRITICAL mutation.
  { key: 'customer.created', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client was added to the Customer Master',
    file: 'src/modules/master-data/upsert.ts' },
  { key: 'customer.updated', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client record was edited',
    file: 'src/modules/master-data/upsert.ts' },
  { key: 'customer.imported', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'Clients were imported or re-imported from a file',
    file: 'src/modules/master-data/upsert.ts' },
  { key: 'customer.deleted', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client was removed from the Customer Master',
    file: 'src/modules/master-data/store.ts' },
  { key: 'customer.business_history.updated', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client business history was written',
    file: 'src/modules/client-link/history.ts' },

// ── Enquiries ───────────────────────────────────────────────────────────────
// Chain: created → sent for rates → rates received → concluded. 'accepted' is
// never inferred from 'sent' or from a comment: only a real acceptance.
  { key: 'enquiry.created', domain: 'enquiry', status: 'planned', atomic: true,
    summary: 'A sales enquiry was captured',
    blockedBy: 'enquiry writers are out of Phase 1 scope' },
  { key: 'enquiry.sent_for_rates', domain: 'enquiry', status: 'planned', atomic: true,
    summary: 'An enquiry was sent to procurement for rates',
    blockedBy: 'enquiry writers are out of Phase 1 scope' },
  { key: 'enquiry.rates_received', domain: 'enquiry', status: 'planned', atomic: true,
    summary: 'Procurement supplied vendor rates',
    blockedBy: 'enquiry writers are out of Phase 1 scope' },
  { key: 'enquiry.concluded', domain: 'enquiry', status: 'planned', atomic: true,
    summary: 'Procurement concluded the enquiry',
    blockedBy: 'enquiry writers are out of Phase 1 scope' },
  { key: 'enquiry.reopened', domain: 'enquiry', status: 'planned', atomic: true,
    summary: 'An enquiry was reopened (late quote or revision)',
    blockedBy: 'enquiry writers are out of Phase 1 scope' },

// ── Estimates / quotations ──────────────────────────────────────────────────
// The live estimate flow is the anchor: Zoho owns the document, the app records
// what happened to it. `estimate.accepted` is a distinct business act and may
// never be derived from `sent` or from a comment.
  { key: 'estimate.created', domain: 'estimate', status: 'planned', atomic: false,
    summary: 'An estimate was created',
    blockedBy: 'Zoho import path; needs the envelope at the ingest boundary' },
  { key: 'estimate.updated', domain: 'estimate', status: 'planned', atomic: false,
    summary: 'An estimate changed on the Zoho side',
    blockedBy: 'Zoho import path; needs the envelope at the ingest boundary' },
  { key: 'estimate.sent', domain: 'estimate', status: 'planned', atomic: false,
    summary: 'An estimate was sent to the client',
    blockedBy: 'Zoho sync writes the sent status; a follow-up in Phase 2' },
  { key: 'estimate.followup_added', domain: 'estimate', status: 'planned', atomic: true,
    summary: 'A follow-up note was added to an estimate',
    blockedBy: 'estimate comment writers are out of Phase 1 scope' },
  { key: 'estimate.status_changed', domain: 'estimate', status: 'planned', atomic: false,
    summary: 'An estimate status changed',
    blockedBy: 'Zoho sync owns the status; Phase 2' },
  { key: 'estimate.accepted', domain: 'estimate', status: 'planned', atomic: true,
    summary: 'A client accepted an estimate',
    blockedBy: 'no acceptance writer exists yet — must never be inferred from sent' },

// ── Sales orders / CRM dispatch floor ───────────────────────────────────────
// The dispatch trail already writes (0218, domain 'crm-dispatch'): it is real
// history, but it predates the envelope and carries no actorId. Phase 1 improves
// attribution in place rather than rewriting the module.
  { key: 'order.created', domain: 'crm-dispatch', status: 'planned', atomic: true,
    summary: 'A sales order was created',
    blockedBy: 'local orders batch their actions; Zoho orders arrive by sync' },
  { key: 'order.scheduled', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A dispatch line was scheduled',
    file: 'src/modules/crm/store-parts/io.ts' },
  { key: 'order.rescheduled', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A dispatch line was moved to another day',
    file: 'src/modules/crm/store-parts/io.ts' },
  { key: 'order.dispatched', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A dispatch line left the floor',
    file: 'src/modules/crm/store-parts/io.ts' },
  { key: 'order.amended', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A dispatch line quantity or name was amended',
    file: 'src/modules/crm/store-parts/io.ts' },
  { key: 'order.item_cancelled', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A dispatch line was cancelled',
    file: 'src/modules/crm/store-parts/io.ts' },
  { key: 'order.item_removed', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A dispatch line was removed from the floor',
    file: 'src/modules/crm/store-parts/io.ts' },

// ── Notifications ───────────────────────────────────────────────────────────
// core_domain_event stays notification-specific: queued ≠ delivered ≠ read,
// and none of them is a business event. The log records the business fact.
  { key: 'notification.queued', domain: 'notification', status: 'planned', atomic: false,
    summary: 'A notification was queued for a user',
    blockedBy: 'core_domain_event owns dispatch; logging it is Phase 2' },
  { key: 'notification.read', domain: 'notification', status: 'planned', atomic: true,
    summary: 'A user read a notification',
    blockedBy: 'read state lives in notification infrastructure; Phase 2' },

// ── Messaging (WhatsApp) ────────────────────────────────────────────────────
// Business messages and delivery failures are audit; transport retries are not
// (those stay on pino diagnostics).
  { key: 'message.sent', domain: 'messaging', status: 'planned', atomic: true,
    summary: 'A WhatsApp message was sent to a client',
    blockedBy: 'messaging writers are out of Phase 1 scope' },
  { key: 'message.failed', domain: 'messaging', status: 'planned', atomic: false,
    summary: 'A WhatsApp message failed to deliver',
    blockedBy: 'messaging writers are out of Phase 1 scope' },
  { key: 'conversation.assigned', domain: 'messaging', status: 'planned', atomic: true,
    summary: 'A conversation was assigned to a person',
    blockedBy: 'messaging writers are out of Phase 1 scope' },

// ── Access ──────────────────────────────────────────────────────────────────
// Who could see or do what is itself auditable — and is the most sensitive trail
// in the system, so it is declared before it is written.
  { key: 'access.role_changed', domain: 'access', status: 'planned', atomic: true,
    summary: 'A user\'s roles or scopes changed',
    blockedBy: 'auth writers are out of Phase 1 scope' },
  { key: 'access.view_as_started', domain: 'access', status: 'planned', atomic: true,
    summary: 'Root began viewing the app as another user',
    blockedBy: 'hlp_view_as is the current trail; moving it here is Phase 2' },
];

const BY_KEY = new Map(AUDIT_CATALOG.map((d) => [d.key, d]));

export function auditEvent(key: string): AuditEventDef | undefined {
  return BY_KEY.get(key);
}

/** Only a declared key may be written: an undeclared eventType is a bug, not history. */
export function isKnownEvent(key: string): boolean {
  return BY_KEY.has(key);
}

/** Events that must ride their mutation's db.batch(). */
export function criticalEvents(): AuditEventDef[] {
  return AUDIT_CATALOG.filter((d) => d.status === 'covered' && d.atomic);
}
