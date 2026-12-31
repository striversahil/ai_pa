// audit-catalog.ts — the ONE list of business events this system records.
//
// The audit explorer, guards and docs share this contract. An undeclared event
// in a writer is a coverage finding.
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
// Coverage:
//   covered     production emits it today. `file` names where.
//   planned     declared here, not emitted yet (the next phase's work queue).
//   retired     no longer emitted; kept so historical rows still resolve a label.
//

import type { AuditEventDef } from './audit-types';
export type { AuditStatus, AuditEventDef } from './audit-types';

export const AUDIT_CATALOG: readonly AuditEventDef[] = [
  { key: 'messaging.changed', domain: 'messaging', status: 'covered', atomic: true,
    summary: 'Messaging automation configuration, schedule or delivery changed', file: 'src/modules/ap-flow/messaging/audit.ts' },
  { key: 'integration.secured', domain: 'integrations', status: 'covered', atomic: true,
    summary: 'Webhook signing credential stored or rotated', file: 'src/modules/integrations/gateway/audit.ts' },
  { key: 'integration.requested', domain: 'integration-api', status: 'covered', atomic: false,
    summary: 'Outbound provider HTTP request completed or failed', file: 'src/modules/integrations/gateway/audit.ts' },
  // Technical observations have no application batch requirement. Trigger atomicity
  // is mandatory and tested separately against SQLite (event-capture.test.mjs).
  { key: 'database.created', domain: 'database', status: 'covered', atomic: false, capture: 'trigger',
    summary: 'A CRM row was created', file: 'scripts/event-capture.mjs' },
  { key: 'database.updated', domain: 'database', status: 'covered', atomic: false, capture: 'trigger',
    summary: 'A CRM row was updated', file: 'scripts/event-capture.mjs' },
  { key: 'database.deleted', domain: 'database', status: 'covered', atomic: false, capture: 'trigger',
    summary: 'A CRM row was deleted', file: 'scripts/event-capture.mjs' },
  { key: 'database.read', domain: 'database', status: 'covered', atomic: false,
    summary: 'A Worker query read CRM data', file: 'src/shared/event-reads.ts' },
  { key: 'api.read', domain: 'api-access', status: 'covered', atomic: false,
    summary: 'An authenticated CRM request read data', file: 'src/worker/read-event.ts' },
// ── Master data (Customer Master) ───────────────────────────────────────────
// The client book is the record every other module keys on: a wrong overwrite is
// unrecoverable from the row alone, so every write is a CRITICAL mutation.
  { key: 'lms.imported', domain: 'lms', status: 'covered', atomic: true, summary: 'An LMS curriculum version was published or restored', file: 'src/modules/lms/audit.ts' },
  { key: 'lms.progress_recorded', domain: 'lms', status: 'covered', atomic: false, summary: 'A learner viewed or completed an LMS card', file: 'src/modules/lms/audit.ts' },
  { key: 'lms.question_answered', domain: 'lms', status: 'covered', atomic: false, summary: 'A learner answered an LMS question', file: 'src/modules/lms/audit.ts' },
  { key: 'customer.created', domain: 'master-data', status: 'covered', atomic: true, summary: 'A client was added to the Customer Master', file: 'src/modules/master-data/upsert.ts' },
  { key: 'customer.updated', domain: 'master-data', status: 'covered', atomic: true, summary: 'A client record was edited', file: 'src/modules/master-data/upsert.ts' },
  { key: 'customer.imported', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'Clients were imported or re-imported from a file',
    file: 'src/modules/master-data/upsert.ts' },
  { key: 'customer.deleted', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client was removed from the Customer Master',
    file: 'src/modules/master-data/store.ts' },
  { key: 'customer.change_requested', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A reader without edit rights proposed a client change',
    file: 'src/modules/master-data/change-requests.ts' },
  { key: 'customer.business_history.updated', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client business history was written',
    file: 'src/modules/client-link/history.ts' },
  { key: 'customer.client_type_changed', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client type was created or deleted (delete retypes carriers)',
    file: 'src/modules/master-data/customer-types.ts' },
  { key: 'customer.region_updated', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client region was re-derived from its district / state or district sequence',
    file: 'src/modules/sales-regions/district-sequence.ts' },
  { key: 'customer.type_category_changed', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client type was mapped to end consumer or reseller',
    file: 'src/automations/telecalling/client-segments-parts/io.ts' },
  { key: 'customer.segment_changed', domain: 'master-data', status: 'covered', atomic: true,
    summary: 'A client or estimate consumer/reseller classification was overridden',
    file: 'src/automations/telecalling/client-segments-parts/io.ts' },
  { key: 'customer.unit_created', domain: 'master-data', status: 'covered', atomic: true, summary: 'A physical unit/location was added to a client', file: 'src/modules/master-data/unit-service.ts' },
  { key: 'customer.unit_updated', domain: 'master-data', status: 'covered', atomic: true, summary: 'A client unit/location was edited (overrides or geography)', file: 'src/modules/master-data/unit-service.ts' },
  { key: 'customer.unit_deleted', domain: 'master-data', status: 'covered', atomic: true, summary: 'An unreferenced client unit/location was deleted', file: 'src/modules/master-data/unit-service.ts' },
  { key: 'estimate.client_linked', domain: 'estimate', status: 'retired', atomic: false,
    summary: 'An estimate was linked to a Customer Master client and its region derived (Controller re-home retired 2026-12-22)' },
  { key: 'sales.region_district_sequence_updated', domain: 'sales', status: 'covered', atomic: true,
    summary: 'The Sales Head saved a region district sequence (order and/or region moves)',
    file: 'src/modules/sales-regions/district-sequence.ts' },
  { key: 'sales.region_geography_updated', domain: 'sales', status: 'covered', atomic: true,
    summary: 'The Sales Head replaced the India state/city/pincode geography map',
    file: 'src/modules/sales-regions/geography-store.ts' },

// ── Enquiries ───────────────────────────────────────────────────────────────
// Chain: created → sent for rates → rates received → concluded. 'concluded' is
// procurement's own click; Zoho going non-draft no longer ends the work.
  { key: 'enquiry.created', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'A sales enquiry was captured',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'enquiry.updated', domain: 'enquiry', status: 'covered', atomic: false,
    summary: 'An enquiry was edited (fields, items, spec)',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'enquiry.sent_for_rates', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'An enquiry was sent to procurement for rates',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'enquiry.rates_received', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'Procurement supplied vendor rates',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'enquiry.concluded', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'Procurement concluded the enquiry',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'enquiry.reopened', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'An enquiry was reopened (late quote or revision)',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'enquiry.deleted', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'An enquiry was marked unqualified with a remark and left every list (the record is kept)',
    file: 'src/modules/enquiries/unqualify.ts' },
  { key: 'enquiry.comment_added', domain: 'enquiry', status: 'covered', atomic: true,
    summary: 'A comment was added to an enquiry',
    file: 'src/modules/enquiries/audit.ts' },
  { key: 'lead.followup_added', domain: 'lead', status: 'covered', atomic: false,
    summary: 'A follow-up comment was added to a Quick Capture lead',
    file: 'src/modules/lead-followups/audit.ts' },

// ── Estimates ───────────────────────────────────────────────────────────────
// The estimate flow is app-owned now that Zoho is being eliminated: the status
// machine is the anchor, and `accepted` is a distinct business act that is never
// derived from `sent` or from a comment.
  { key: 'estimate.created', domain: 'estimate', status: 'covered', atomic: false,
    summary: 'An estimate was created',
    file: 'src/modules/estimates/audit.ts' },
  { key: 'estimate.sent', domain: 'estimate', status: 'covered', atomic: false,
    summary: 'An estimate was sent to the client',
    file: 'src/modules/estimates/audit.ts' },
  { key: 'estimate.status_changed', domain: 'estimate', status: 'covered', atomic: false,
    summary: 'An estimate status changed',
    file: 'src/modules/estimates/audit.ts' },
  { key: 'estimate.accepted', domain: 'estimate', status: 'covered', atomic: false,
    summary: 'A client accepted an estimate',
    file: 'src/modules/estimates/audit.ts' },
  { key: 'estimate.declined', domain: 'estimate', status: 'covered', atomic: false,
    summary: 'A client declined an estimate',
    file: 'src/modules/estimates/audit.ts' },
  { key: 'estimate.followup_added', domain: 'estimate', status: 'covered', atomic: true,
    summary: 'A follow-up note was added to an estimate',
    file: 'src/modules/estimates/audit.ts' },

// ── Quotations (core_quote) ─────────────────────────────────────────────────
// The app quotation is the document of record: draft → issued → sent → accepted
// (creates one local Sales Order) | declined.
  { key: 'quote.created', domain: 'quote', status: 'covered', atomic: false,
    summary: 'A quotation was created',
    file: 'src/modules/core-quote/audit.ts' },
  { key: 'quote.updated', domain: 'quote', status: 'covered', atomic: false,
    summary: 'A quotation header or its lines were edited',
    file: 'src/modules/core-quote/audit.ts' },
  { key: 'quote.issued', domain: 'quote', status: 'covered', atomic: false,
    summary: 'A quotation was issued with a number',
    file: 'src/modules/core-quote/audit.ts' },
  { key: 'quote.sent', domain: 'quote', status: 'covered', atomic: false,
    summary: 'A quotation was sent to the client',
    file: 'src/modules/core-quote/audit.ts' },
  { key: 'quote.accepted', domain: 'quote', status: 'covered', atomic: true,
    summary: 'A quotation was accepted and a sales order created',
    file: 'src/modules/core-quote/accept.ts' },
  { key: 'quote.declined', domain: 'quote', status: 'covered', atomic: false,
    summary: 'A quotation was declined',
    file: 'src/modules/core-quote/audit.ts' },
  { key: 'quote.comment_added', domain: 'quote', status: 'covered', atomic: false,
    summary: 'A note was added to a quotation',
    file: 'src/modules/core-quote/audit.ts' },
  { key: 'quote.escalated', domain: 'quote', status: 'covered', atomic: true, summary: 'A quotation was escalated to a delegate', file: 'src/modules/core-quote/delegation.ts' },
  { key: 'quote.re_delegated', domain: 'quote', status: 'covered', atomic: true, summary: 'A quotation was re-delegated to another person', file: 'src/modules/core-quote/delegation.ts' },
  { key: 'quote.delegation_closed', domain: 'quote', status: 'covered', atomic: true, summary: 'A quotation closed its active delegation', file: 'src/modules/core-quote/delegation.ts' },

// ── Telecalling / calls ─────────────────────────────────────────────────────
// A connected/disposed call is a business fact (who spoke to which client, for
// how long, how it ended). The recording bytes and audio stay in DeviceCall.
  { key: 'call.logged', domain: 'call', status: 'covered', atomic: false,
    summary: 'An outbound call was placed to a client',
    file: 'src/modules/dialer/audit.ts' },
  { key: 'call.dispositioned', domain: 'call', status: 'covered', atomic: false,
    summary: 'A call was dispositioned by the agent',
    file: 'src/modules/dialer/audit.ts' },

// ── Enquiry threads (queries) ───────────────────────────────────────────────
// The message bodies stay in EnquiryThread (attachments, desk visibility); the
// log records the lifecycle — opened, replied, resolved, reopened.
  { key: 'thread.opened', domain: 'thread', status: 'covered', atomic: false,
    summary: 'A query thread was opened on an enquiry item',
    file: 'src/modules/enquiry-threads/audit.ts' },
  { key: 'thread.replied', domain: 'thread', status: 'covered', atomic: false,
    summary: 'A message was added to a query thread',
    file: 'src/modules/enquiry-threads/audit.ts' },
  { key: 'thread.resolved', domain: 'thread', status: 'covered', atomic: false,
    summary: 'A query thread was resolved',
    file: 'src/modules/enquiry-threads/audit.ts' },
  { key: 'thread.reopened', domain: 'thread', status: 'covered', atomic: false,
    summary: 'A resolved query thread was reopened',
    file: 'src/modules/enquiry-threads/audit.ts' },

// ── Stock ───────────────────────────────────────────────────────────────────
  { key: 'stock.moved', domain: 'stock', status: 'covered', atomic: false,
    summary: 'A stock movement was posted',
    file: 'src/automations/stock/audit.ts' },
  { key: 'stock.approved', domain: 'stock', status: 'covered', atomic: false,
    summary: 'A pending stock movement was approved',
    file: 'src/automations/stock/audit.ts' },
  { key: 'stock.voided', domain: 'stock', status: 'covered', atomic: false,
    summary: 'A pending stock movement was voided',
    file: 'src/automations/stock/audit.ts' },

// ── CRM dispatch floor (Sales orders) ───────────────────────────────────────
// The dispatch trail already writes (0218, domain 'crm-dispatch'); the legacy
// rows predate the envelope and carry no actorId, read as LEGACY.
  { key: 'order.created', domain: 'crm-dispatch', status: 'covered', atomic: false,
    summary: 'A sales order was created',
    file: 'src/modules/crm/store-parts/io.ts' },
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
  { key: 'order.details_edited', domain: 'crm-dispatch', status: 'covered', atomic: false, summary: 'The sales-order document was edited', file: 'src/modules/crm/store-parts/details-io.ts' },

// ── Human resources ─────────────────────────────────────────────────────────
  { key: 'hr.leave_requested', domain: 'hr', status: 'covered', atomic: false, summary: 'An employee applied for leave', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.leave_decided', domain: 'hr', status: 'covered', atomic: false, summary: 'HR approved or rejected a leave request', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.attendance_marked', domain: 'hr', status: 'covered', atomic: false, summary: 'Attendance was marked for an employee', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.task_completed', domain: 'hr', status: 'covered', atomic: false, summary: 'A delegated task was completed', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.expense_posted', domain: 'hr', status: 'covered', atomic: false, summary: 'An expense was posted against the office fund', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.member_saved', domain: 'hr', status: 'covered', atomic: false, summary: 'An employee record was created or edited', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.attendance_adjusted', domain: 'hr', status: 'covered', atomic: false, summary: 'HR overrode an attendance status with a remark', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.leave_type_saved', domain: 'hr', status: 'covered', atomic: false, summary: 'HR added, renamed, archived or restored a leave type', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.leave_allowance_resynced', domain: 'hr', status: 'covered', atomic: true, summary: 'HR re-synced approved leave paidDays under the current policy', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.utility_contact_saved', domain: 'hr', status: 'covered', atomic: false, summary: 'A utility contact was added or edited', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.utility_contact_removed', domain: 'hr', status: 'covered', atomic: false, summary: 'A utility contact was removed', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.cleaning_task_saved', domain: 'hr', status: 'covered', atomic: false, summary: 'A daily cleaning task was added or edited', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.cleaning_task_removed', domain: 'hr', status: 'covered', atomic: false, summary: 'A daily cleaning task was removed', file: 'src/automations/human-resources/audit.ts' },
  { key: 'hr.cleaning_marked', domain: 'hr', status: 'covered', atomic: false, summary: 'A daily cleaning task was ticked or unticked', file: 'src/automations/human-resources/audit.ts' },

// ── Debtors tracker ─────────────────────────────────────────────────────────
  { key: 'debtor.imported', domain: 'debtor', status: 'covered', atomic: false,
    summary: 'Debtor invoices or collections were imported',
    file: 'src/automations/debtors-tracker/audit.ts' },
  { key: 'debtor.situation_changed', domain: 'debtor', status: 'covered', atomic: false,
    summary: 'A debtor situation was set (paid promise, dispute, note)',
    file: 'src/automations/debtors-tracker/audit.ts' },

// ── Accounts ────────────────────────────────────────────────────────────────
  { key: 'accounts.task_logged', domain: 'accounts', status: 'covered', atomic: false,
    summary: 'An accounts task entry was logged',
    file: 'src/automations/accounts/audit.ts' },
  { key: 'accounts.cash_posted', domain: 'accounts', status: 'covered', atomic: false,
    summary: 'A dispatch-cash entry was booked',
    file: 'src/automations/accounts/audit.ts' },
  { key: 'accounts.cash_updated', domain: 'accounts', status: 'covered', atomic: false,
    summary: 'A dispatch-cash entry was edited',
    file: 'src/automations/accounts/audit.ts' },
  { key: 'accounts.cash_voided', domain: 'accounts', status: 'covered', atomic: false,
    summary: 'A dispatch-cash entry was voided',
    file: 'src/automations/accounts/audit.ts' },

// ── Field visits ────────────────────────────────────────────────────────────
// The draft row keeps the raw form payload; the log records the lifecycle.
// `fieldvisit.received` commits conditionally: commitGated() batches the draft
// INSERT with a logStatementIfRow() gate, so a duplicate submission writes no
// entry. It stays `atomic: false` only because the locked core-guard does not yet
// recognise the gated primitive (P1-7); the write itself is atomic today.
  { key: 'fieldvisit.received', domain: 'fieldvisit', status: 'covered', atomic: false,
    summary: 'A field-visit report arrived from a configured form',
    file: 'src/modules/field-reporting/audit.ts' },
  { key: 'fieldvisit.reviewed', domain: 'fieldvisit', status: 'covered', atomic: false,
    summary: 'A field-visit report was reviewed',
    file: 'src/modules/field-reporting/audit.ts' },
  { key: 'fieldvisit.confirmed', domain: 'fieldvisit', status: 'covered', atomic: false,
    summary: 'A field-visit report was confirmed onto a client',
    file: 'src/modules/field-reporting/audit.ts' },
  { key: 'fieldvisit.discarded', domain: 'fieldvisit', status: 'covered', atomic: false,
    summary: 'A field-visit report was discarded',
    file: 'src/modules/field-reporting/audit.ts' },
  { key: 'fieldvisit.checked_in', domain: 'fieldvisit', status: 'covered', atomic: false,
    summary: 'A field staffer checked in at a client with GPS',
    file: 'src/modules/field-logger/sessions.ts' },
  { key: 'fieldvisit.checked_out', domain: 'fieldvisit', status: 'covered', atomic: false,
    summary: 'A field staffer checked out and closed the client visit',
    file: 'src/modules/field-logger/sessions.ts' },

// ── Messaging (WhatsApp) ────────────────────────────────────────────────────
// Business messages and delivery failures are audit; transport retries are not
// (those stay on pino diagnostics).
  // Team chat writes message.sent from routes/chat.ts (best-effort: chat_message
  // is the durable record, the log row is the dispatcher's event source). A
  // WhatsApp send will use the same key atomically when its writer lands.
  { key: 'message.sent', domain: 'messaging', status: 'covered', atomic: false,
    summary: 'A chat message was sent',
    file: 'src/worker/routes/chat.ts' },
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
// ── Coverage authoring (the Admin Management console, §12.4) ────────────────
// Deciding that a CATEGORY of events needs no resolution (or who must be told)
// is itself a decision worth attributing: it changes what the whole engine does
// for every future matching row, so it is recorded, versioned and auditable.
  { key: 'rule.created', domain: 'rule', status: 'covered', atomic: true,
    summary: 'A coverage rule was authored for a category of events',
    file: 'src/worker/routes/ops.ts' },
  { key: 'rule.updated', domain: 'rule', status: 'covered', atomic: true,
    summary: 'A coverage rule was edited (a version was appended)',
    file: 'src/worker/routes/ops.ts' },
  { key: 'rule.backfilled', domain: 'rule', status: 'covered', atomic: false,
    summary: 'Historical unmatched events were resolved by a new coverage',
    file: 'src/worker/routes/ops.ts' },
// ── Time-only signal (due-clock, §4) ────────────────────────────────────────
// The overdue sweep is a clock, not a mutation: once per task per day it emits a
// signal the same dispatcher consumes. Replaces the old log-only placeholder.
  { key: 'task.overdue', domain: 'signal', status: 'covered', atomic: false,
    summary: 'A task passed its escalation clock',
    file: 'src/modules/ops/overdue.ts' },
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

/** Every domain with at least one covered event (the audit explorer's tabs). */
export function coveredDomains(): string[] {
  return [...new Set(AUDIT_CATALOG.filter((d) => d.status === 'covered').map((d) => d.domain))];
}

/**
 * Triage whitelist (OPERATIONS_PLATFORM_PLAN.md §6.1, §12.5) — the eventTypes
 * whose UNMATCHED rows surface in the Admin console for a human decision.
 *
 * Deliberately explicit and small. The default is "not eligible": a new or
 * technical eventType is simply never queued (it is never silently *resolved*
 * either — it just does not need a resolution). Widening this list is a
 * founder/ops decision, and every entry must be a `covered` business event.
 */
export const TRIAGE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'enquiry.created',
  'enquiry.updated',
  'enquiry.rates_received',
  'order.dispatched',
  'order.rescheduled',
  'order.amended',
  'estimate.accepted',
  'estimate.declined',
  'quote.accepted',
  'quote.declined',
  'customer.change_requested',
  'debtor.situation_changed',
  'accounts.task_logged',
  'fieldvisit.received',
  'hr.leave_requested',
  'message.sent',
  'thread.replied',
]);

/** A row is queued only when its eventType is declared AND triage-eligible. */
export function isTriageEligible(key: string): boolean {
  const def = BY_KEY.get(String(key ?? '').trim());
  return !!def && def.status === 'covered' && TRIAGE_EVENT_TYPES.has(def.key);
}
