# 01 — Canonical event contract

One canonical log does not mean one table performs every logging job.

| Concern | Owner | Never |
| --- | --- | --- |
| Business activity & audit history | `core_log` | pino |
| Reliable publication / handoff | `core_event_outbox` — **only if** the existing queue cannot carry it | `core_log` |
| Consumer execution, retry, failure, replay | `core_event_processing` — **only when** a real consumer exists | `core_log` |
| Application diagnostics | `pino` | `core_log` |

Phase 1 creates neither `core_event_outbox` nor `core_event_processing`. The
precondition for the latter is written down and unmet: a defined outbox source,
at least one actual consumer, retry and backoff semantics, concurrent-worker
protection, and replay/idempotency tests.

## The envelope

Every `core_log` row written from mig 0225 on carries:

| Column | Meaning |
| --- | --- |
| `eventId` | Stable business identity. Unique where present, so a retried write converges |
| `eventType` | Catalogue key (`estimate.sent`) — declared, never free text |
| `actorType` | `USER` · `SYSTEM` · `INTEGRATION` · `AI_AGENT` · `UNKNOWN` |
| `source` | `UI` · `API` · `CRON` · `ZOHO` · `WHATSAPP` · `SYSTEM` · `LEGACY` |
| `correlationId` | The business journey the event belongs to |
| `causationId` | The event that caused this one |
| `schemaVersion` | Envelope version (1) |

Rows written before 0225 keep `''` / `NULL` and read as `UNKNOWN` / legacy. The
migration is additive: no row is rewritten and no actor is invented.

**Never invent an actor.** An explicit `actorType` wins; otherwise a real
`actorId` means `USER` and no `actorId` means `UNKNOWN`. A caller that knows
better (a cron, Zoho, the AI) must say so.

## Two write contracts

**Atomic — `logInBatch()`.** The audit INSERT joins the caller's own
`db.batch()`. D1 runs a batch as one transaction: the business write and its
audit row commit together or not at all. This is the only sanctioned path for a
critical business mutation.

```ts
await db.batch(logInBatch(db, [
  db.prepare('UPDATE core_customer SET notes = ? WHERE id = ?').bind(note, id),
], { domain: 'master-data', entityType: 'customer', entityId: id,
     action: 'customer-edit', eventType: 'customer.updated',
     actorId: me.user.id, actorType: 'USER', source: 'UI' }));
```

**Best-effort — `writeLog()`.** One standalone statement that never throws, so
an audit hiccup cannot fail a dispatch or a save. Correct for non-critical
events only: it offers no completeness guarantee, because the business row may
already have committed.

**There is deliberately no `writeAuditOrFail()`.** A standalone throwing insert
cannot undo a mutation that has already committed, so it would promise
atomicity it cannot deliver. Guard `core-log` fails any call site.

**`prisma.$transaction()` is never an atomicity guarantee here.** `d1-prisma.ts`
awaits its statements sequentially; it is not a transaction. Guard `core-log`
fails audit code that reaches for it.

## Identity and idempotency

`eventId` is the business identity of an event, not a row id. A retried write
with the same `eventId` hits `ux_core_log_eventId` and fails the batch — which
rolls the mutation back with it, so a retry converges instead of duplicating.
The row `id` stays an opaque UUID.

## Reading the trail

`GET /api/audit` (admin scope) returns one chronological page filtered by
`domain`, `eventType`, `actorId`, `entityType`, `entityId`, `correlationId`,
`day`, paged by a `createdAt` cursor (`before`), never an offset.
`GET /api/audit/catalogue` serves the same list the guards check, so an
`eventType` in the trail always resolves to a sentence. A module's own trail
keeps its narrower gate (the Customer Master drawer route is unchanged).
