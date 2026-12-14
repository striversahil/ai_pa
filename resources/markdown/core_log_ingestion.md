# core_log — the application audit spine

`core_log` is the **single, append-only audit table** for Founder OS. Every business
interaction in the CRM writes one row here. Operational tables (`DeviceCall`,
`Comment`, `EnquiryThread`, `StockMovement`, `core_quote`, …) stay as the payload
store; `core_log` is the audit mirror, never a replacement for them.

- Writer: `founder-os_backend/src/shared/core-log.ts`
- Event contract: `founder-os_backend/src/shared/audit-catalog.ts`
- Migrations: `0218_core_log.sql` (table + legacy views), `0225_core_log_envelope.sql` (envelope)
- Read routes: `founder-os_backend/src/worker/routes/audit.ts`, `worker/routes/customer-log.ts`
- Guard: `scripts/guards/core-log.test.mjs`

---

## 1. Principles

1. **One audit table.** Business events never get their own bespoke audit table.
   The CRM dispatch trail and Customer Master trail were moved in verbatim (mig 0218).
2. **Declared, not free-text.** A business event must be declared in
   `audit-catalog.ts`. An `eventType` that exists in code but not the catalogue is a
   finding, not a typo.
3. **Honest coverage.** `status` is `covered` (production emits it), `planned`
   (declared, not emitted, with a `blockedBy` reason) or `retired`.
4. **Never invent an actor.** Explicit `actorType` wins; a real `actorId` means
   `USER`; no `actorId` means `UNKNOWN`. A cron / Zoho / AI caller must say so.
5. **Append-only.** No `UPDATE`, no `DELETE` on `core_log`. An audit trail that can be
   rewritten is not an audit trail.
6. **Audit is not diagnostics.** `pino`/`console` are for diagnostics; `core_log` is
   business audit. Transport retries and render errors never go here.

---

## 2. Table schema

Created by migration `0218`, extended by `0225`.

```sql
CREATE TABLE core_log (
  id          TEXT PRIMARY KEY,
  domain      TEXT NOT NULL,              -- module that logged ('crm-dispatch', 'estimate', …)
  entityType  TEXT NOT NULL DEFAULT '',   -- 'customer' | 'estimate' | 'quotation' | 'call' | 'sales_order' | …
  entityId    TEXT NOT NULL DEFAULT '',   -- the row the change is about (customer id, estimate id, SO id …)
  refId       TEXT,                       -- optional sub-row (SO line, related id)
  refLabel    TEXT NOT NULL DEFAULT '',   -- human label carried with the row (client name, SO number, number dialled)
  action      TEXT NOT NULL,              -- short kind ('schedule', 'customer-edit', 'logged', 'accepted' …)
  actorId     TEXT NOT NULL DEFAULT '',
  actorName   TEXT NOT NULL DEFAULT '',
  note        TEXT,                       -- free text (comment body, reason, disposition)
  fromValue   TEXT,                       -- state transitions: old value
  toValue     TEXT,                       -- state transitions: new value
  qty         REAL,                       -- numeric fact (dispatch qty, call durationSec)
  day         TEXT NOT NULL DEFAULT '',   -- IST day YYYY-MM-DD
  changesJson TEXT NOT NULL DEFAULT '{}', -- field-level detail ({fields, before, after, …})
  createdAt   TEXT NOT NULL,
  -- envelope (0225, additive)
  eventId       TEXT,                     -- stable business identity (UNIQUE where present)
  eventType     TEXT NOT NULL DEFAULT '', -- catalogue key ('estimate.sent')
  actorType     TEXT NOT NULL DEFAULT '', -- USER | SYSTEM | INTEGRATION | AI_AGENT | UNKNOWN
  source        TEXT NOT NULL DEFAULT '', -- UI | API | CRON | ZOHO | WHATSAPP | SYSTEM | LEGACY
  correlationId TEXT,                     -- the business journey this row belongs to
  causationId   TEXT,                     -- the event that caused this one
  schemaVersion INTEGER NOT NULL DEFAULT 1
);
```

Indexes:

| Index | Columns | Used by |
|---|---|---|
| `idx_core_log_entity` | `(domain, entityId, createdAt)` | `listLogs` |
| `idx_core_log_action` | `(domain, action)` | legacy action queries |
| `idx_core_log_day` | `(domain, day)` | day-scoped reports |
| `idx_core_log_created` | `(createdAt)` | chronological paging |
| `ux_core_log_eventId` | `(eventId) WHERE eventId IS NOT NULL` | retry convergence (partial unique) |
| `idx_core_log_correlation` | `(correlationId)` | journey (`listEntityTrail`) |
| `idx_core_log_actor` | `(actorId, createdAt)` | one actor's day |
| `idx_core_log_type` | `(eventType, createdAt)` | one event kind |

### Legacy names are views

`CrmScheduleEvent` and `MasterDataAudit` were renamed to
`_legacy_CrmScheduleEvent_20261208` / `_legacy_MasterDataAudit_20261208`; the old
names are **read-only VIEWs** over `core_log` (filtered by `domain='crm-dispatch'` /
`domain='master-data'`). Existing readers (CRM order panel, proofs, editor panel)
keep working. Runtime code must never write through them (guard-enforced).

---

## 3. Envelope types

`LogEntry` (write) and `LogRow` (read) in `shared/core-log.ts`.

```ts
type ActorType = 'USER' | 'SYSTEM' | 'INTEGRATION' | 'AI_AGENT' | 'UNKNOWN';
type EventSource = 'UI' | 'API' | 'CRON' | 'ZOHO' | 'WHATSAPP' | 'SYSTEM' | 'LEGACY';
```

- `eventId` — stable business identity. A retried write with the same `eventId`
  converges on the partial unique index instead of duplicating.
- `correlationId` — the journey. For a client: the customer id (so calls, field
  visits and edits resolve together). For an estimate: the estimate id.
- `causationId` — the event that caused this one (e.g. a created order names the
  quote acceptance that produced it).
- `schemaVersion` — envelope version (`SCHEMA_VERSION = 1`). Bump only alongside a
  migration that changes the shape.

Rows written before 0225 keep `''` / `NULL` and read as `UNKNOWN` / `LEGACY`.

---

## 4. Write contracts

There are exactly three ways to write, and the difference is enforced.

| Function | Behaviour | When |
|---|---|---|
| `logStatement(db, entry)` | returns a prepared INSERT (not executed) | caller wants to place the audit INSERT in their own `db.batch()` manually |
| `logInBatch(db, stmts, entry)` | appends the INSERT to a `D1PreparedStatement[]` | **critical mutations** — the business write + audit commit in ONE D1 transaction |
| `writeLog(db, entry)` | executes on its own, **never throws** | non-critical events; the business row may already have committed |

`prisma.$transaction()` is **not** a transaction in this codebase
(`d1-prisma.ts` awaits statements sequentially) and may never satisfy an audit
requirement. There is deliberately no `writeAuditOrFail()`: a standalone throwing
insert cannot undo a committed mutation.

**D1 batch = one transaction.** `db.batch()` is the only real atomicity primitive in
this runtime, so a critical event's audit INSERT must ride the caller's batch.

---

## 5. Event catalogue (complete)

`founder-os_backend/src/shared/audit-catalog.ts`. **Covered = emitted in production.**
`atomic: true` = must ride `logInBatch`. `file` = the emitter module (guard checks it).

### Customer Master — domain `master-data`
| Key | Atomic | Emitted from |
|---|---|---|
| `customer.created` | ✅ | `modules/master-data/upsert.ts` |
| `customer.updated` | ✅ | `modules/master-data/upsert.ts` |
| `customer.imported` | ✅ | `modules/master-data/upsert.ts` |
| `customer.deleted` | ✅ | `modules/master-data/store.ts` |
| `customer.change_requested` | ✅ | `modules/master-data/change-requests.ts` |
| `customer.business_history.updated` | ✅ | `modules/client-link/history.ts` |

### Enquiries — domain `enquiry`
| Key | Atomic | Emitted from |
|---|---|---|
| `enquiry.created` | — | `modules/enquiries/audit.ts` (called from `worker/routes/enquiries.ts`) |
| `enquiry.updated` | — | `modules/enquiries/audit.ts` |
| `enquiry.sent_for_rates` | — | `modules/enquiries/audit.ts` |
| `enquiry.rates_received` | — | `modules/enquiries/audit.ts` |
| `enquiry.concluded` | — | `modules/enquiries/audit.ts` |
| `enquiry.reopened` | — | `modules/enquiries/audit.ts` |
| `enquiry.deleted` | — | `modules/enquiries/audit.ts` |
| `enquiry.comment_added` | — | `modules/enquiries/audit.ts` |

Chain: `created → sent_for_rates → rates_received → concluded`. `concluded` is
procurement's own click; Zoho going non-draft does not end the work.

### Estimates — domain `estimate`
| Key | Atomic | Emitted from |
|---|---|---|
| `estimate.created` | — | `modules/estimates/audit.ts` (bulk-upsert ingest) |
| `estimate.sent` | — | `modules/estimates/audit.ts` (status machine) |
| `estimate.status_changed` | — | `modules/estimates/audit.ts` |
| `estimate.accepted` | — | `modules/estimates/audit.ts` |
| `estimate.declined` | — | `modules/estimates/audit.ts` |
| `estimate.followup_added` | ✅ | `modules/estimates/audit.ts` |

`accepted` is a distinct business act and is never derived from `sent` or from a
comment. All status moves flow through `modules/estimates/status-sync.ts`.

### Quotations — domain `quote`
| Key | Atomic | Emitted from |
|---|---|---|
| `quote.created` | — | `modules/core-quote/audit.ts` |
| `quote.updated` | — | `modules/core-quote/audit.ts` |
| `quote.issued` | — | `modules/core-quote/audit.ts` |
| `quote.sent` | — | `modules/core-quote/audit.ts` |
| `quote.accepted` | ✅ | `modules/core-quote/audit.ts` (rides the SO `db.batch`) |
| `quote.declined` | — | `modules/core-quote/audit.ts` |
| `quote.comment_added` | — | `modules/core-quote/audit.ts` |

On Accept, the same `db.batch()` writes `order.created` (domain `crm-dispatch`) +
`quote.accepted` (domain `quote`) + the Sales Order and its lines atomically.

### Calls — domain `call`
| Key | Atomic | Emitted from |
|---|---|---|
| `call.logged` | — | `modules/dialer/audit.ts` |
| `call.dispositioned` | — | `modules/dialer/audit.ts` |

The bulk phone-log path (`modules/dialer/sync.ts#syncPhoneLogCalls`) batches the
audit INSERTs in the same `db.batch()` as the call rows. `qty` = duration seconds;
`note` = disposition; recording bytes stay in `DeviceCall`.

**Connected calls per day is a direct count.** Every call row carries
`toValue = 'connected' | 'not_connected'`, computed at write time by the ONE report
rule (`dialer/report.ts#reached`): a real disposition's own `connected` flag wins,
else the raw call-log status is `CONNECTED`. So:

```sql
SELECT day,
       COUNT(*) AS attempted,
       SUM(CASE WHEN toValue = 'connected' THEN 1 ELSE 0 END) AS connected
FROM core_log
WHERE domain = 'call'
GROUP BY day
ORDER BY day DESC;
```

History before 2026-12-13 was backfilled from `DeviceCall` by migration
`0227` (`source='LEGACY'`, `eventId='call:'||id`, idempotent); the result matches
the dialer report exactly.

### Threads — domain `thread`
| Key | Atomic | Emitted from |
|---|---|---|
| `thread.opened` | — | `modules/enquiry-threads/audit.ts` |
| `thread.replied` | — | `modules/enquiry-threads/audit.ts` |
| `thread.resolved` | — | `modules/enquiry-threads/audit.ts` |
| `thread.reopened` | — | `modules/enquiry-threads/audit.ts` |

Message bodies + attachments stay in `EnquiryThread`; only the lifecycle is logged.

### Stock — domain `stock`
| Key | Atomic | Emitted from |
|---|---|---|
| `stock.moved` | — | `automations/stock/audit.ts` (one row per movement line) |
| `stock.approved` | — | `automations/stock/audit.ts` |
| `stock.voided` | — | `automations/stock/audit.ts` |

### CRM dispatch floor — domain `crm-dispatch`
| Key | Atomic | Emitted from |
|---|---|---|
| `order.created` | — | `modules/crm/store-parts/io.ts` |
| `order.scheduled` | — | `modules/crm/store-parts/io.ts` |
| `order.rescheduled` | — | `modules/crm/store-parts/io.ts` |
| `order.dispatched` | — | `modules/crm/store-parts/io.ts` |
| `order.amended` | — | `modules/crm/store-parts/io.ts` |
| `order.item_cancelled` | — | `modules/crm/store-parts/io.ts` |
| `order.item_removed` | — | `modules/crm/store-parts/io.ts` |

Written by `writeEvent()`, which maps the legacy `EventKind` to the catalogue key.

### Human resources — domain `hr`
| Key | Atomic | Emitted from |
|---|---|---|
| `hr.leave_requested` | — | `automations/human-resources/audit.ts` |
| `hr.leave_decided` | — | `automations/human-resources/audit.ts` |
| `hr.attendance_marked` | — | `automations/human-resources/audit.ts` |
| `hr.task_completed` | — | `automations/human-resources/audit.ts` (task-logs writer) |
| `hr.expense_posted` | — | `automations/human-resources/audit.ts` |
| `hr.member_saved` | — | `automations/human-resources/audit.ts` (`service-parts/members.ts`) |

### Debtors tracker — domain `debtor`
| Key | Atomic | Emitted from |
|---|---|---|
| `debtor.imported` | — | `automations/debtors-tracker/audit.ts` |
| `debtor.situation_changed` | — | `automations/debtors-tracker/audit.ts` |

### Accounts — domain `accounts`
| Key | Atomic | Emitted from |
|---|---|---|
| `accounts.task_logged` | — | `automations/accounts/audit.ts` |
| `accounts.cash_posted` | — | `automations/accounts/audit.ts` |
| `accounts.cash_updated` | — | `automations/accounts/audit.ts` |
| `accounts.cash_voided` | — | `automations/accounts/audit.ts` |

### Field visits — domain `fieldvisit`
| Key | Atomic | Emitted from |
|---|---|---|
| `fieldvisit.received` | — | `modules/field-reporting/audit.ts` |
| `fieldvisit.reviewed` | — | `modules/field-reporting/audit.ts` |
| `fieldvisit.confirmed` | — | `modules/field-reporting/audit.ts` |
| `fieldvisit.discarded` | — | `modules/field-reporting/audit.ts` |

### Planned (declared, not emitted yet)
| Key | Domain | Blocked by |
|---|---|---|
| `message.sent` | messaging | messaging writers out of scope |
| `message.failed` | messaging | messaging writers out of scope |
| `conversation.assigned` | messaging | messaging writers out of scope |
| `access.role_changed` | access | auth writers out of scope |
| `access.view_as_started` | access | `hlp_view_as` is the current trail |

---

## 6. Emitter modules (the pattern)

Each domain owns one small `audit.ts` that builds its `LogEntry` and calls
`writeLog` (or returns a statement for batching). Call sites never build a
`core_log` row by hand, and never write raw `INSERT INTO core_log`.

| Module | Exports |
|---|---|
| `modules/estimates/audit.ts` | `logEstimateCreated`, `logEstimateStatus`, `logEstimateFollowUp` |
| `modules/core-quote/audit.ts` | `logQuote`, `buildQuoteEntry`, `quoteEntriesInBatch` |
| `modules/enquiries/audit.ts` | `logEnquiry` |
| `modules/dialer/audit.ts` | `logCall`, `callEntry`, `callStatements` |
| `modules/enquiry-threads/audit.ts` | `logThread` |
| `modules/field-reporting/audit.ts` | `logFieldVisit` |
| `automations/stock/audit.ts` | `logStock` |
| `automations/human-resources/audit.ts` | `logHr`, `logMemberSaved`, `logExpensePosted` |
| `automations/debtors-tracker/audit.ts` | `logDebtor` |
| `automations/accounts/audit.ts` | `logAccounts` |

---

## 7. Read surfaces

### Whole-application trail — `GET /api/audit` (admin scope)
Filters: `domain`, `eventType`, `actorId`, `entityType`, `entityId`,
`correlationId`, `day`; cursor-paged by `createdAt` (`before`), max 200/page.
Returns `{ rows, next, limit }`. Read-only by construction — no write verb.

### Catalogue — `GET /api/audit/catalogue` (admin scope)
The same catalogue the guard checks, so the UI can explain an `eventType` in words.

### One client trail — `GET /api/master-data/customers/:id/log`
Reads `listEntityTrail(db, id)` in `shared/core-log.ts`, which unions:

```sql
SELECT * FROM core_log
WHERE entityId = ? OR refId = ? OR correlationId = ?
ORDER BY createdAt DESC LIMIT ?
```

So a client's edits (`entityId`), calls (`refId`/`correlationId`) and field visits
appear in ONE stream — no second bespoke audit table. Gate: master viewers or the
live agent (`master-data-access.ts#requireRecordView`).

The drawer component (`components/master-data/customer-drawer/AuditTrail.tsx`) labels
each row by `eventType` (`eventLabel`), falling back to the legacy `action`, and
refetches on `master-data` + `device-calls`.

### Domain-scoped read
`listLogs(db, { domain, entityId, limit, before })` — newest-first paged trail for
one entity within one domain (used where a module wants its own narrow view).

---

## 8. Operational tables vs audit

`core_log` is the audit mirror. These stay as the payload store and are deliberately
**not** replaced:

| Operational table | What it keeps | core_log keeps |
|---|---|---|
| `DeviceCall` | recording key/bytes, live state, sync idempotency | `call.logged` / `call.dispositioned` (duration, disposition, number) |
| `Comment` | estimate follow-up prose (Analyzer reads it) | `estimate.followup_added` (author + text snippet) |
| `EnquiryThread` | message bodies + attachments, desk visibility | `thread.*` lifecycle only |
| `StockMovement` | movement lines, balances, WAC | `stock.moved/approved/voided` |
| `core_quote` | quotation header + item rows | `quote.*` |
| `Estimate` | status, amounts, dates | `estimate.*` |
| `HumanResources*` | HR rows (leave, attendance, expense, …) | `hr.*` |
| `FieldReportDraft` | raw form payload | `fieldvisit.*` |
| `DebtorInvoice` / `PaymentCustomer` | invoices, collections, situations | `debtor.*` |

Rule of thumb: **bodies and binaries stay operational; facts and state transitions
become audit.** A future reader of a trail reads `core_log`; a feature that needs the
payload reads its operational table.

---

## 9. Guards (`scripts/guards/core-log.test.mjs`)

| Test | Locks |
|---|---|
| migration / views | `core_log` created; `CrmScheduleEvent` / `MasterDataAudit` are views over it |
| no legacy writes | runtime never writes the legacy audit names |
| single writer | only `shared/core-log.ts` contains raw `INSERT INTO core_log` |
| writer routing | crm + master-data route through `writeLog`; per-domain `audit.ts` modules route through `shared/core-log` |
| catalogue parses | keys unique, well-formed `subject.verb` |
| covered file exists | every covered key names a real emitter file |
| planned blockedBy | every planned key names what blocks it |
| critical atomic | `customer.*` / `access.*` are never declared non-atomic |
| no `$transaction` | audit code never leans on `prisma.$transaction()`; no `writeAuditOrFail` |
| **realised literal** | every covered key appears as a string literal in a writer (catalogue excluded, so it is not circular) |
| **one client trail** | `listEntityTrail` unions `entityId\|refId\|correlationId`; the client route uses it |
| 0225 additive | no `UPDATE`/`DELETE`/`INSERT` in the envelope migration |
| atomicity proof | two statements in one batch, second violates a constraint → first is absent |

---

## 10. Adding a new event (checklist)

1. Add a catalogue entry in `shared/audit-catalog.ts`:
   `{ key: '<subject>.<verb>', domain, summary, status: 'covered', atomic, file }`.
   - `subject` = the business thing, never the table or module.
   - `atomic: true` only if the audit INSERT will ride the caller's `db.batch()`.
2. Give it a writer: add/extend the domain's `audit.ts` (or call an existing helper).
   A covered key must appear as a string literal in a real writer.
3. Place the call at the domain's **one** write point (the status machine, the
   service, the batch) — not in a route handler that duplicates logic.
4. If critical: build the statement with `logStatement(db, entry)` and include it in
   the same `db.batch()` as the business write.
5. Set the envelope: `eventType` (the key), `actorType`, `source`, and a
   `correlationId` that names the journey (customer / estimate / enquiry id).
6. Run `node --test scripts/guards/core-log.test.mjs` and
   `node --test "scripts/guards/*.test.mjs"`.
7. Feature history goes in `docs/domain-notes.md` / `architecture.md` §11, not in the
   AGENTS.md rules.

### Naming

`<subject>.<verb-past>`: `estimate.sent`, `customer.updated`, `call.logged`.
Never rename a covered key — history was written with it. Add a new key and retire
the old one instead.