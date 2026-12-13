# 00 — Current state audit (core log & event stack)

Measured on the live D1 (`waba-worker`) on 2026-12-13, before any Phase 1
change. This is the baseline the migration is judged against; it is a snapshot,
not a live counter.

## What exists today

| Store | Rows | Meaning |
| --- | --- | --- |
| `core_log` | 1,910 | The one audit table (mig 0218). `crm-dispatch` 1,763 · `master-data` 147 |
| `core_domain_event` | 1,385 | Notification queue. Every row is `notification.queued` |
| `core_stage_event` | 1,758 | Sales stage transitions |
| `_legacy_CrmScheduleEvent_20261208` | 1,606 | Pre-0218 copy, kept verbatim |
| `_legacy_MasterDataAudit_20261208` | 74 | Pre-0218 copy, kept verbatim |
| `core_action*`, `core_audit_event`, `core_row_change`, `core_access_log` | 0 | Declared, never written |

Business volume for scale: `Enquiry` 973 · `EnquiryThread` 66 · `Estimate` 2,375 ·
`core_sales_order` 325 · `core_lead` 2,778 · `core_quote` 4.

## The four defects that matter

**1. The audit trail cannot say who.** `core_log.actorId` is empty on 1,763 of
1,763 `crm-dispatch` rows and 57 of 147 `master-data` rows. The dispatch trail is
real history with no attributable actor, which is the one thing an audit trail
exists to answer.

**2. The guard that protects `core_log` was checking almost nothing.**
`core-guard`'s pattern required a literal double quote before the table name
(`\"core_`), so `core-log.ts`'s own unquoted `INSERT INTO core_log` and every
master-data `core_*` write were invisible. Worse, the double quote sat inside a
double-quoted `-E` argument, which `/bin/sh` rejects as *Unterminated quoted
string*; the bare `try/catch` swallowed that, so on some builds the guard
reported *boundaries respected* while running no check at all. Fixed in `19fc8914`:
the pattern is built at runtime, single-quoted, matches quoted and unquoted
identifiers, and the sanctioned out-of-`core/` writers are an explicit reviewed
list. Verified by planting an unquoted `INSERT INTO core_log` outside the
boundary and watching the guard fail.

**3. There is no event vocabulary.** `core_log.action` is free text chosen per
call site, so the same business fact can be spelled two ways and a new event
needs no declaration anywhere. Nothing states which events are critical, so
nothing can demand an atomic write.

**4. Atomicity was assumed, not established.** `prisma.$transaction()` is not a
transaction in this codebase — `d1-prisma.ts` awaits its statements one by one —
so code that reached for it for safety got none. D1's native `db.batch()` *is*
one transaction (verified: a three-statement command whose third statement
violates a unique index leaves the first statement's row absent).

## What is genuinely healthy

- One writer: every `core_log` row goes through `src/shared/core-log.ts`; the
  legacy names are read-only views, so old readers keep working.
- The canonical atomic idiom already exists and is correct:
  `client-link/history.ts` batches `UPDATE core_customer` with its
  `logStatement()` in one `db.batch()`.
- `core_domain_event` is notification-specific and stays that way — queued is
  not delivered, and neither is a business event.

## Deliberately not done in Phase 1

No backfill of the 1,910 legacy rows (an invented actor is worse than an empty
one). No change to dispatch, enquiry, estimate or `core_quote` writers. No
processing/outbox table: an outbox needs a defined source, a real consumer,
retry and backoff semantics, worker protection and replay tests, and none of
those exist yet. `hlp_event_processing` is not repurposed.
