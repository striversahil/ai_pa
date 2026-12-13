# 02 — Event catalogue

The single list is `founder-os_backend/src/shared/audit-catalog.ts`; this page is
its human-readable mirror. Guard `core-log` checks the source: unique
well-formed keys, every `covered` entry names a file that exists, every `planned`
entry says what blocks it, and no `customer.*` / `access.*` event may be
declared non-atomic.

**Status is honesty, not aspiration.** `covered` = production emits it today.
`planned` = declared, not emitted yet. `retired` = no longer emitted, kept so
historical rows still resolve a label.

## Master data — covered

| Key | Atomic | Where |
| --- | --- | --- |
| `customer.created` | yes | `modules/master-data/upsert.ts` |
| `customer.updated` | yes | `modules/master-data/upsert.ts` |
| `customer.imported` | yes | `modules/master-data/upsert.ts` |
| `customer.deleted` | yes | `modules/master-data/store.ts` |
| `customer.business_history.updated` | yes | `modules/client-link/history.ts` |

The client book is what every other module keys on, so a wrong overwrite is
unrecoverable from the row alone: all five are critical and must ride
`logInBatch()`. Today they call `writeLog()` / `logStatement()`; the atomic
rewrite is the next commit, not a claim made here.

## CRM dispatch floor — covered

| Key | Atomic | Where |
| --- | --- | --- |
| `order.scheduled` | no | `modules/crm/store-parts/io.ts` |
| `order.rescheduled` | no | `modules/crm/store-parts/io.ts` |
| `order.dispatched` | no | `modules/crm/store-parts/io.ts` |
| `order.amended` | no | `modules/crm/store-parts/io.ts` |
| `order.item_cancelled` | no | `modules/crm/store-parts/io.ts` |
| `order.item_removed` | no | `modules/crm/store-parts/io.ts` |

The dispatch trail already writes (domain `crm-dispatch`, 1,763 rows) but
carries no `actorId`. Phase 1 improves attribution in place; it does not
rewrite the module.

## Enquiries — planned

`enquiry.created` · `enquiry.sent_for_rates` · `enquiry.rates_received` ·
`enquiry.concluded` · `enquiry.reopened` — all atomic, all blocked by
"enquiry writers are out of Phase 1 scope".

## Estimates / quotations — planned

`estimate.created` · `estimate.updated` · `estimate.sent` ·
`estimate.followup_added` · `estimate.status_changed` · `estimate.accepted`.

The live `Estimate` flow is the anchor; `core_quote` is the future target and
never a parallel stream. **`estimate.accepted` is a distinct business act and
may never be derived from `sent` or from a comment** — it is blocked precisely
because no acceptance writer exists yet.

## Notifications — planned

`notification.queued` · `notification.read`. `core_domain_event` stays
notification-specific: queued ≠ delivered ≠ read, and none of them is a
business event.

## Messaging — planned

`message.sent` · `message.failed` · `conversation.assigned`. Business messages
and delivery failures are audit; transport retries are diagnostics and stay on
`pino`.

## Access — planned

`access.role_changed` · `access.view_as_started`. The most sensitive trail in
the system, declared before it is written.

## Adding an event

1. Add the entry to `audit-catalog.ts` with `status: 'planned'` and a real
   `blockedBy` if it is not emitted yet.
2. Write it through `logInBatch()` (critical) or `writeLog()` (not critical).
3. Flip to `covered` and name the file. Never rename a covered key — history
   was written with it; add a new key and retire the old one.
