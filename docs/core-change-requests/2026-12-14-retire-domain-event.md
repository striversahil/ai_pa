# Core change proposal: retire core_domain_event — 2026-12-14

## Model / field
DROP `core_domain_event` (CORE). Keep `core_notification` as the inbox.
Generation moves to the `core_log` dispatcher.

## Why (business reason)
Founder decision 2026-12-14 #3: *`core_domain_event` → `core_notification`.* The only
writer is `modules/core/notify.ts`, which inserts one `notification.queued` row **and**
one `core_notification` row per notification. Nothing reads `core_domain_event`; the
durable inbox record is `core_notification`. It is a redundant queue row, not an event
bus — so "notifications from domain events" become end-to-end
`business change → core_log → dispatcher → core_notification`.

Inventory: `docs/operations-overhaul/03_RETIREMENT_INVENTORY.md`.

## Proposed shape
- `notify.ts` writes `core_log` (`domain: 'notification'`, `eventType:
  'notification.queued'`, `entityType: 'core_notification'`, `entityId` = notification
  id) **in the same batch** as the `core_notification` insert, instead of
  `core_domain_event`.
- Migration `0234_drop_dead_core_tables.sql`: `DROP TABLE IF EXISTS core_domain_event;`
- Remove `src/modules/core/events.ts` stub (`buildDomainEvent`) and the
  `CoreDomainEvent` metadata in `src/shared/d1-prisma.ts`.

## Migration
- **Backfill:** the 1,385 existing rows are historical `notification.queued` only and
  have no reader. Either (a) leave the table in place, unwritten, until the first
  cleanup window, or (b) drop it in the same migration — both are safe. Recommended:
  drop, because nothing reads it and the notification inbox already holds the facts.
- **Dual-write window:** none — flip the write atomically.
- **Retire plan:** drop after sign-off; no VIEW (no reader).

## Audit / permission impact
- `notify.ts` lives in the **locked** `src/modules/core/`. Editing it requires the
  founder to re-sign the core lock (`node scripts/core-guard.mjs --sign`) after
  reviewing the diff. The agent must not sign.
- The replacement `core_log` write uses the same atomic `logInBatch()` primitive.

## Reviewer decision
<!-- APPROVED / REJECTED + signature + date. On approval the founder re-signs the core lock. -->
PENDING — founder signature required. Agent has NOT edited `modules/core/notify.ts` or run `core-guard --sign`.