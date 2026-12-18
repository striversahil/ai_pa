# Founder OS — Operations Platform Plan (core_log-first)

> **Status:** proposal for founder review. This document contains **no migrations and
> no code changes**. Anything marked **CORE CHANGE** requires a
> `docs/core-change-requests/` proposal and human sign-off (the core lock forbids an
> agent from editing it directly).
>
> **Supersedes:** the SQL notification-engine approach in `NOTIFICATION_WORK_SLA.md`.
> **Keeps:** its event envelope, work-engine, SLA and escalation ideas.
>
> **Revision history**
> - **2026-12-14a** — first reframe around the five founder decisions.
> - **2026-12-14b** — in-app delivery root-cause, single `NotificationProvider` tree,
>   bottom-right FAB, idempotent notification creation.
> - **2026-12-14c** — dispatcher detail: SQL event-driven mechanism, trigger split,
>   millisecond latency model.
> - **2026-12-14d** — **reframed around the resolution ledger.** The coverage ledger and
>   the Notification & Task Admin Management console are promoted from "detail" to the
>   spine of the plan (§6, §12).
> - **2026-12-14e** — blocker/high-risk review folded in: `rowid` cursor + lookback,
>   delivery **lease + same-batch** claim, **optimistic concurrency**, EventHub scoping as a
>   **hard Phase 2 gate**, Phase 2 **seed coverage** (engine deletion moved to Phase 3),
>   **retention/archival** (§2.6), **condition schema** (§6.7), chat **digest**, **silent
>   backfill**, ignore **versioning/review/effects**, assignment-exception queue, out-of-order
>   resolution, and console **ownership + queue SLA**.
> - **2026-12-14f** — added the **Phase task tracker** (§20): per-phase checkboxes the agent
>   ticks only when the task's Definition-of-Done is verified.

---

## The reframe in one line

> **Old frame:** "a `core_log`-first platform that replaces the SQL engine with
> task/SLA/escalation."
>
> **New frame:** **a resolution ledger.** `core_log` records what happened; the engine
> guarantees every business event *has a resolution* — **task · notification · ignore ·
> manual** — and proves it. Coverage is **learnable** (the console), **executed
> deterministically** (the engine), and **delivered in milliseconds** (the panel).

The whole plan answers one question:

> **For every transaction in the CRM, what resolved it — and how do we know?**

```
   ENTRY                          RESOLUTION                              PROOF
   ─────                          ──────────                              ─────
 core_log is the           coverage ledger → dispatcher →           notification & task panel
 only entry record         task / SLA / escalation /                + Admin Management console
 (write-ahead,             notification / ignore                    + coverage KPI
  one atomic batch)        (human-in-the-loop induction)            + audit trail
```

| Pillar | Guarantee | Sections |
|---|---|---|
| **Entry** | Nothing changes without a `core_log` row (log-first, same atomic batch). | Part A — §1–2 |
| **Resolution** | Event → rule → outcome; time via due-clock; drain via cron; ms via inline dispatch; **anything uncovered surfaces once for classification**. | Part B — §3–10 |
| **Proof** | The delivery panel, the admin console, and a coverage metric that says *how much of the business is classified*. | Part C — §11–13 |

---

## Decisions this is built on

The five founder decisions (2026-12-14) are now the **preamble**, not the frame.

| # | Decision | Consequence |
|---|---|---|
| 1 | **`core_log` is the entry log for the whole application** — every CRM data change is written to `core_log` *first*, and `core_log` is the entry source for any change. | One write contract everywhere: **log row first, mutation second, same atomic batch**. Everything reactive derives from `core_log`. |
| 2 | **The old SQL notification engine is discarded completely.** The Task / Work / SLA model replaces it. | Delete `hlp_notification_rule/_delivery/_state`, `modules/notifications/*`, the per-minute metric sweep, and the old notifications console. No metric-SQL rule authoring survives. |
| 3 | **`core_domain_event` → `core_notification`** (it only logged notifications derived from domain events). Chat **must** emit notifications — and it currently does not. | Retire `core_domain_event`; the notification record is `core_notification` (the inbox); generation is driven by `core_log`. A chat message logged to `core_log` notifies automatically. See §14. |
| 4 | **Retire `core_row_change`, `core_audit_event`, `core_access_log`, and `hlp_ingested_data`.** Everything is traced in `core_log`; external data is logged to `core_log` first. | `core_log` is the single history; ingestion writes `core_log` (domain `ingest`/provider, source + external ref) then applies. No second staging table. |
| 5 | **Task / SLA / escalation and everything after ingestion:** proposed descriptively; founder reviews before build. | Part B §7–10 are conceptual, not migrations. |

---

# Part A — Entry: nothing changes without a `core_log` entry

## 1. The principle

> **Nothing changes in the application without a `core_log` entry, and everything
> reactive is derived from `core_log`.**

`core_log` is simultaneously:

- the **write-ahead entry record** (logged before the row it describes),
- the **audit trail** (who/what/when/old→new),
- the **event stream** the dispatcher consumes to create notifications, tasks, SLA clocks
  and escalations,
- the **only** place "what happened" lives.

Main business tables remain the authoritative *state* (queryable, indexed, joined). They are
**not** derived by replay; they are written in the same transaction as their `core_log`
entry. `core_log` is the *entry and event source*, not a full event-sourced rebuild of every
table.

```
═══════════════════════ WRITE PATH  ·  synchronous  ·  ONE db.batch()  ·  atomic ════════════════════════════

    request ─▶ validate ─▶ build entry
                          ( eventType · actor · source · correlationId · changes / from→to )
                                   │
              ┌────────────────────┴─────────────────────┐   both commit or both roll back
              ▼                                          ▼
      ┌────────────────┐                        ┌───────────────────────────┐
      │   core_log     │  written FIRST         │  main business tables     │  ◀ authoritative STATE
      │   (INSERT)     │  inside the batch      │  Enquiry · Order · …      │    queryable · indexed ·
      └────────────────┘                        └───────────────────────────┘    joined — NOT replayed

════════════════════ append-only · AUDIT TRAIL + EVENT SOURCE (the OUTBOX) · monotonic rowid ═══════════════════

    consumers tail by keyset cursor (rowid > lastRowid) — never a full-table poll

══════════════════════ REACTION PATH  ·  milliseconds inline + at-least-once always ══════════════════════════

    commit() ──waitUntil──▶  LOG DISPATCHER
                               1  claim      hlp_log_delivery (consumer + eventId · status / lease)
                               2  coverage   hlp_log_coverage / hlp_event_rule*
                               3  evaluate   named predicate (event)   |   due-clock (nextDueAt)
                               4  outcome    same batch as the claim, else lease → cron reclaims
                                   │
        ┌───────────────┬──────────┴────────┬──────────────────┬───────────────────────┐
        ▼               ▼                   ▼                  ▼                       ▼
   Work engine     SLA engine         Escalation         Notification           unmatched
   core_action     hlp_sla_*          hlp_escal_*        core_notification      hlp_resolution_queue
   + task_meta     _policy/_instance  _policy/…          (logId+recip+category)  ──▶ Admin console
        │               │                   │                  │                       │
        └───────────────┴─────────┬─────────┴──────────────────┘                       │
                                  ▼                                                    │
                        EventHub  · per-user / per-scope tags  (NEVER unfiltered)      │
                                  │                                                    │
        ┌─────────────────────────┴──────────────────┐                                 │
        ▼                                            ▼                                 ▼
  IN-APP SURFACES                            ADMIN TRIAGE LOOP  ◀──────────────────────┘
  • bottom-right FAB (always on)             Notification & Task Admin Management
  • Bell · Drawer (unresolved-first)          • Unclassified events (grouped · count badge)
  • Toasts · critical alerts                  • Classify ONCE → coverage → auto-resolve
  • task card: id · deadline · SLA · status   • Open tasks · Needs assignment

════════════════════════════════ CLOCK  ·  time-only conditions + safety net ═════════════════════════════════

  due-clock   nextDueAt ≤ now  (scan ONLY due rows)      cron * * * * *  →  drain cursor · retry · DLQ
  scheduled evaluator  →  emits core_log 'signal'  →  same dispatcher   (one path, two producers)
  retention: rows below the oldest cursor  →  R2 archive   (never prune newest · rowid stays monotonic)
```

Three ways the dispatcher is driven, one durable source (§4–§5):

- **Fast path (ms):** the writing request calls `commit()` → `db.batch([log, mutation])` →
  `waitUntil(dispatch(entries))`, so rules run **milliseconds after the commit**, inside the
  request's lifetime.
- **Fallback (at-least-once):** the same rows sit in `core_log`, so a cursor consumer picks up
  anything the fast path missed; the 1-minute cron drains/retries. Idempotency makes running
  both harmless.
- **Due-clock (time-only):** conditions with no event ("pending > 3 days", an SLA breach) are
  found by an indexed `nextDueAt ≤ now` scan — due rows only, never a full poll.

---

## 2. The write contract

### 2.1 The ordered contract

Every mutating path follows **one ordered contract**:

```ts
await db.batch([
  logStatement(db, entry),      // 1. the entry record  (written FIRST)
  businessStatement,            // 2. the main-table mutation
]);
```

Because a D1 `db.batch()` is a **single transaction**, the entry row and the mutation commit
together or not at all. Ordering the log first makes it the *entry source*: reading `core_log`
gives the complete ordered history of intent, ahead of any derived state.

**This is not "log to a separate system then write".** It is one SQL batch, two statements,
ordered. No HTTP hop, no second database, no window where a table changes without a log row.

### 2.2 What already exists (reuse, do not rebuild)

`core_log` already carries the full envelope and a covered, guarded catalogue:

- **Columns:** `domain, entityType, entityId, refId, refLabel, action, actorId, actorName,
  actorType, source, note, fromValue, toValue, qty, day, changesJson, createdAt, eventId
  (unique where present), eventType, correlationId, causationId, schemaVersion`.
- **Writers:** `shared/core-log.ts` — `logStatement` / `logInBatch` (atomic) and `writeLog`
  (best-effort). Raw `INSERT INTO core_log` only in that file (guard-enforced).
- **Catalogue + guard:** `shared/audit-catalog.ts`, `scripts/guards/core-log.test.mjs`.
- **Coverage:** every CRM domain already emits (estimates, quotes, enquiries, calls, threads,
  stock, HR, debtors, accounts, field visits, dispatch, customer master, plus a 13,290-row
  call backfill).

So Decision 1 is **a tightening, not a new system**: today most paths log *after* or
*alongside* their write; the plan makes **log-first-in-batch** the rule and closes the paths
that still write without an entry.

### 2.3 The one thing that must change

- **Critical mutations must move onto `db.batch` with the log statement first.** The Prisma
  shim's `create/update` issue their own reads/writes; those paths must build an explicit
  batch (or a small `commit(entries, statements)` helper) so the entry is atomic and first.
- **Optimistic concurrency inside the batch.** `fromValue` is read before the write, so a
  stale read is possible. Critical updates carry the guard in the same batch —
  `UPDATE … WHERE id = ? AND updatedAt = ?` (the value read at request start). If
  `meta.changes = 0` the write lost the race: the batch (log row included) rolls back and the
  request returns **409 Conflict**; the client refetches. Where a model has no `updatedAt`,
  add a `version` column or lean on the `eventId` unique. This is *why* the shim paths must
  move to `commit()` — a single-statement `update()` can neither guard nor log atomically.
- **`writeLog` (best-effort, post-write) is demoted** to genuinely non-critical, non-business
  noise — never a business mutation.
- **Read paths are not "changes"** — only mutations enter `core_log`.

### 2.4 Close the entry gaps (chat + ingestion)

Two classes of change currently bypass the entry contract and must be brought in:

**Chat / messaging (founder observation).** The chat path writes messages without entering
`core_log`, so nothing downstream sees them. Fix:

- Every chat/WhatsApp message write logs `core_log` (domain `messaging`, `eventType`
  `message.received` / `message.sent`, `entityType` conversation/thread, actor = sender,
  `refLabel` = conversation).
- The dispatcher matches `message.*` → notification/coverage. Same for any future module:
  **if it writes to `core_log`, it is heard automatically.**

**Ingestion (external data).** Today external payloads stage in `hlp_ingested_data`. Under the
new rule, the external change is a `core_log` entry first:

```
Webhook (verified) → map to internal shape
   → core_log entry (domain: <provider>, source: 'WEBHOOK:zoho', refId: external id,
      changes: { rawRef, summary }, eventType: '<entity>.ingested')
   → apply to main tables (same batch where possible)
   → dispatcher reacts (tasks / notifications)
```

- **Queryable source:** `core_log.source` (`ZOHO`, `WHATSAPP`, `TALLY`, …, or `WEBHOOK:<p>`)
  plus `changes.rawRef` / `refId` = the provider's external id. "Where did this come from?"
  is one indexed query.
- **Idempotency:** the provider's external id is the `eventId` (partial-unique), so a replay
  is a no-op — the same guarantee `hlp_ingested_data` gave, now on the ledger.
- **Raw payloads are not duplicated** into `core_log`; we keep a reference (object key in R2).
- **`hlp_ingested_data` is dropped** (`hlp_*` is the helper layer — free to change).

**Redact at write.** `changesJson` must not persist raw PII. Known sensitive keys (phone,
email, `pan`, `gstin`, `aadhaar`) are masked **before** the row is written, using the existing
redaction module; the entity tables remain the source of truth. A management "reveal" of a
masked value in the console is itself an `access.read` event (§14).

### 2.5 Performance honesty

Every mutation now writes one extra lean row. `core_log` already takes ~1 row per business
event, so this is a **doubling of write statements, not of business rows**, and D1 batches
them in one call. Mitigations: lean rows (no large payloads; reference the entity), the
existing `changes` fields, retention/archival of old rows (§2.6), and existing indexes. **Must
be measured in Phase 1** before rolling to all domains.

**Measured 2026-12-16 (production).** The concern above is not borne out. Over 34 days
`core_log` holds **16,864 rows (~496/day)** — about **1% of D1 write volume** (0.1–0.2 rows
written per request, 38.5k–173k rows/day across 277k–730k requests). The audit is not a
doubling of anything; at this scale it is noise next to the business rows. What the numbers
*do* show: (a) one writer dominates — `call` is **81.7%** of `core_log`, so dialer retention is
the thing that matters for §2.6, not the trailing domains; and (b) the real amplifier is
**reads, 568–1,633 rows per request**, which no amount of batch-tuning on the write side
addresses.

**Replay duplicates (found here, fixed).** `ux_core_log_eventId` is the dedupe key the design
intends (§9, line 466), but the writer used a plain `INSERT`, so the index *threw* instead of
deduping — and inside a `batch()` a thrown `UNIQUE` rolls back the **business** rows too. Two
consequences, both fixed: the dialer's `callEntry` carried no `eventId` at all (one call wrote
**19 byte-identical `dispositioned` rows in one millisecond**), and stock's stable `eventId`
would have made a replayed movement roll back its own write. The writer now uses
`INSERT OR IGNORE`, so the index dedupes as designed.

### 2.6 Retention and archival

`core_log` is audit trail + event queue + history in one table, and D1 has a per-database size
cap. Retention is designed **now**, not later:

- **Hot window** in D1 (~90 days as the starting proposal); older rows are exported to **R2**
  (NDJSON/Parquet) with a small index `core_log_archive(month, r2Key, rowidFrom, rowidTo, rowCount)`.
- **Never archive below the oldest consumer cursor.** Consumers only need rows *after* their
  cursor, and cursors advance continuously, so the archival floor = the minimum consumer
  `lastRowid`. Rows below the floor may be exported and pruned; rows above must stay queryable
  for replay and backfill.
- **Monotonicity is preserved.** Because the cursor is `rowid` (§3), archival may **only prune
  rows below the floor** — never the newest rows. Deleting old rows is safe (the cursor is
  already past them), and it keeps `rowid` monotonic for new inserts.
- **Backfill/replay can read archives.** The console's backfill and any re-drive read the hot
  table first, then the archive index — history is not lost when rows leave D1.
- **The archival job** runs on the existing cron (monthly tick) and only ever prunes below the
  floor.

---

# Part B — Resolution: every business event gets a resolution

## 3. Why this is "event-driven" on SQL (there is no broker)

D1 has **no `LISTEN/NOTIFY` and no broker**, and a Worker cannot hold a long-lived consumer.
So "event-driven" is not a message bus — it is the **transactional-outbox pattern
implemented on a SQL table**, with cursor-based consumers:

| Piece | Mechanism | SQL |
|---|---|---|
| **Publish** | The event **is** a `core_log` row, written in the same `db.batch` as the business write. There is no separate publish step; you can never get an event without its write, or a write without its event. | `db.batch([ logStatement(entry), businessStatement ])` |
| **Subscribe** | A consumer is a **checkpoint row**, not a socket. It tails `core_log` by the **monotonic `rowid`** (assigned at INSERT; D1 is a single writer) — the b-tree key, so the scan is free. | `SELECT … FROM core_log WHERE rowid > :lastRowid ORDER BY rowid LIMIT ?` |
| **Lookback** | Cheap insurance against late visibility: re-scan the last N minutes each drain. Idempotency makes the re-scan free. | `… WHERE rowid > :lastRowid OR createdAt > :lookbackFloor` |
| **Idempotency** | One row per `(consumer, eventId)` with a **status + lease**. The claim and its outcomes commit together, or the lease is reclaimed (§6.5). | `hlp_log_delivery(consumer, eventId, status, leaseUntil, attempts, …) PRIMARY KEY (consumer, eventId)` |
| **Cursor** | Each consumer keeps its own progress (the max processed `rowid`); one event feeds many independent readers. | `hlp_log_consumer(consumer PK, lastRowid)` |
| **Time-only conditions** | Indexed **due-scan**, not a table poll — `O(due rows)`, not `O(all rows)`. | `SELECT … WHERE nextDueAt <= :now ORDER BY nextDueAt LIMIT ?` |

**We deliberately do *not* use SQLite triggers** to emit business events: a trigger cannot
carry the actor/intent/envelope (who, why, correlation id) that lives in the request, and it
would bypass the `core_log` catalogue and the log-first ordering guarantee. The **application**
writes the event (with full context) in the same batch; SQL is the store, the queue and the
query engine.

> Why this is not the discarded SQL engine: the old engine asked *"did the number change?"*
> every minute; the new one asks *"what happened, to which entity, by whom"* — and reacts to
> that fact, with lineage (`eventId` / `correlationId`), replayability and idempotency.

---

## 4. Triggers: event vs due-clock vs cron

Three kinds of "when", each with the right (and cheapest) trigger. Conflating them is what
produces a wasteful 1-minute full-table scan — which we do **not** build.

| Concern | Examples | Trigger | Why |
|---|---|---|---|
| **Task creation** | a rate arrives, an order ships, a message is received | **Event** — a new `core_log` row matched by coverage/rule | The fact already happened; there is nothing to wait for. Detection is immediate and costs one row. |
| **Task resolution** | sourcing done, order dispatched, estimate accepted | **Event on the task's entity** — load the **open** tasks for `entityType/Id` (indexed) and evaluate the resolution predicate | Most resolutions are *facts arriving*, not something a clock discovers. |
| **Time-only conditions** | "pending > 3 days", "no progress for X", ack/SLA breach | **Due-clock scan** — `WHERE nextDueAt <= now` on an index | Time has no event to wait for; only a clock knows. Scan only *due* rows. |
| **Drain / retry / reconcile** | a nudge was lost, a handler errored | **1-minute cron** (`* * * * *`) — advance cursors, retry, DLQ | Safety net that must exist anyway for at-least-once. It does **not** scan for work. |

**Why not "poll everything every minute"?** It bills rows-read proportional to the whole
backlog, adds up to 60 s latency to facts you already know instantly, and a full
re-evaluation of resolution predicates is exactly how you get **flapping** (resolved →
reopened → resolved) and duplicate escalations. Polling also has no lineage, so you cannot say
*why* a task closed.

**Three rules that keep auto-resolution safe:**

- **Resolution is a named predicate with evidence** — evaluated only when that entity has a
  relevant event (or its deadline is due), and it stores the `core_log` row that proved it.
- **Resolution is monotonic** — an event resolves a task; only an *explicit reopen event*
  un-resolves it. The due-clock never flips an already-resolved task.
- **Order-independence (resolve before create).** A `*.resolved`-type event that arrives before
  its create does not error: the dispatcher records an entity-resolution marker
  (`hlp_entity_resolution`) and the later create is born-resolved or skipped. `rowid` ordering
  covers the common case; this covers the race.

> Honest limit: the clock can't be fully eliminated ("no response in 3 days" has no event),
> but it runs against `nextDueAt`, not a full re-scan.

---

## 5. Latency: inline dispatch + cursor fallback

**A table cannot "fire."** D1 will never call our code when a row commits. So "milliseconds
after the row is written" is **not** achieved by the database — it is achieved by **the code
that writes the row dispatching immediately after commit.** The table is the durable record;
the writer is the emitter.

Every mutation path goes through **one helper** (guard-enforced) instead of calling
`db.batch` directly:

```ts
async function commit(c, entries, statements) {
  await c.env.DB.batch(statements);                // 1. atomic: core_log + business write
  c.executionCtx.waitUntil(dispatch(c, entries));   // 2. start processing NOW, off the response
}
```

- `dispatch(entries)` gets **the exact `core_log` rows just written** — it does not re-read
  them, so it does not poll.
- Running inside `waitUntil`, the HTTP response returns immediately while rule evaluation
  starts **within milliseconds of the commit**.
- `dispatch` then: match coverage → create/resolve tasks → `notifyUsers` →
  `broadcastLive(LiveEvent.Notifications)` → **EventHub DO** → open tabs refetch/toast.
- **Task creation in ms:** the create happens synchronously inside the triggering request's
  lifetime. **Task resolution in ms:** when an event for entity X arrives, the open tasks for
  X are loaded (indexed) and their predicate evaluated right there — not on a timer.

**Guaranteed delivery = fast path + durable fallback.** Inline dispatch is the *fast path*; it
can still fail (crash, eviction, a rule error). But the rows are already in `core_log`, so a
cursor consumer catches anything unprocessed. Because the claim and its outcomes are written
in **one `db.batch`** (or the claim carries a **lease** when the outcomes span several steps —
§6.5), a crash rolls both back: the event is never marked done before its work. Running it
both inline and later on the cron never double-creates.

Result: **ms in the normal case, at-least-once always.** The 1-minute cron is the
drain/retry/reconcile loop, never the primary trigger.

- **Optional broker-grade upgrade:** Cloudflare **Queues** (`env.QUEUE.send(entry)` after
  commit; consumer Worker with built-in retries + DLQ) gives guaranteed ms-ish delivery even
  if the request dies, at the cost of one binding. **Recommendation: start with inline
  `waitUntil` + cursor fallback**; add Queues only if the inline path proves lossy under load.
  A Durable Object cannot self-wake on a D1 write either — a DO is for *time-based* work
  (`setAlarm`), not instant reaction.
- **Honest limits:** `waitUntil` gives ~30 s of background time (heavy/AI work goes to
  `AsyncTaskRunner` / GH Actions, not inline); a single global dispatcher DO serializes under
  high write volume (shard per-entity later); ordering is `rowid`; cross-table atomicity holds
  only inside one `db.batch`, and multi-step journeys are stitched by `correlationId`.

---

## 6. The coverage ledger — the keystone

**This is the piece that makes the new frame work.** Everything above describes an engine; the
coverage ledger is what tells the engine *what resolution a category of events has*, and what
makes "unresolved" a knowable, finite, shrinking list.

**Definition.** A **coverage** is a decision keyed by `(eventType, conditions)` that says:
*when an event matches this, apply these outcomes* — create task, resolve task, notify, or
ignore. Coverage is authored **once**, by a human, from a real row — and then applies to every
future matching row automatically.

### 6.1 The coverage ladder

```
eventType not triage-eligible         → default ignore, never queued
eventType triage-eligible, no cover   → QUEUED as UNRESOLVED   ← admin classifies (§12)
coverage exists                        → auto-applied, never queued
a rule explicitly routes to review     → queued even if covered (exception)
```

### 6.2 The classification key — `eventType` + conditions (not eventType alone)

`enquiry.updated` is written for a hundred reasons. Classifying it once would swallow rows that
needed different handling — and they would silently vanish from the queue. So the decision key
must be **`eventType` + conditions over the row** (the changed field, the payload). For
`*.updated` events, the discriminating fact is usually **which field changed** and to what
(`rateStatus: 'pending' → 'rates_received'`), so conditions most often key on `core_log.changes`.

The console (§12) exists precisely to make this key safe: pick fields from the real row, see
which are stable, preview how many rows the decision covers.

### 6.3 Precedence and conflicts

Once more than one coverage matches an eventType, order is undefined → flapping. Rules carry
an explicit **`priority`** and a **first-match-wins** evaluation, with an optional `continue`
flag for rules that compose. The dispatcher records **which rule matched**, so the panel can
always answer *"why did this resolve this way?"*

> **Guarantee:** the queue is *"rows no coverage matched"* — not *"eventTypes never seen."*
> So a **new payload shape** for an already-classified eventType does not match the rule and
> **re-surfaces automatically** under the same group. Grouping hides repeats; it never hides
> new shapes. That is what keeps "classify once → never unresolved again" honest over time.

**Versioning, review, and effects.** A rule is **versioned** — editing appends an
`hlp_event_rule_version` and never mutates the old row, so history and replay stay honest and
the `conditionHash` identifies a specific version. An **ignore** decision carries a
**`reviewAt`** date: the due-clock re-queues the group for review at expiry (an ignore is a
reversible hypothesis, not a tombstone). Every rule has an **effects inspector** — *"the last
20 rows this rule swallowed"* — a join over `hlp_log_delivery.ruleId`, shown in the console
before and after saving.

### 6.4 Backfill (silent by default)

When the admin saves a new coverage, existing unmatched rows of that category should resolve
too. "Apply & backfill" is a **one-shot idempotent job**, gated by `hlp_log_delivery`, that
shows the count (*"covers 14 now, and future matching rows"*) before it runs.

**Backfill is silent by default.** A historical replay must not create hundreds of stale tasks
or ping people about last month. So backfill applies only `ignore` / no-notify outcomes;
**creating tasks for history is an explicit opt-in**, and it is **time-bounded** (only rows
newer than a threshold, e.g. 24 h, may create tasks). Older rows resolve silently and are
marked `backfilled`.

### 6.5 Idempotency (engine and database)

- The engine **only listens to `core_log` dispatches** — it never has module-specific triggers.
- **One resolution per `(consumer, eventId)`** (`hlp_log_delivery`), and **one notification per
  `(source logId, recipient, category)`** (unique dedupe key). Replaying a window never
  duplicates a task, escalation or notification.
- **Claim and outcome commit together.** The delivery row is written in the **same
  `db.batch`** as the outcomes it guards, so a crash rolls back both — the event cannot be
  lost. When outcomes span several steps, the delivery row is a **lease**
  (`status = claimed | done`, `leaseUntil`, `attempts`); the cron reclaims
  `claimed AND leaseUntil < now` and, after N attempts, moves the row to `hlp_log_failure`
  (DLQ). `core_log`'s `ux_core_log_eventId` is the natural dedupe key.
- `core_notification` / `core_action` rows are the durable record; the socket is only a
  latency hint.

### 6.6 Data model (helpers — no core sign-off)

| Table | Purpose |
|---|---|
| `hlp_log_coverage(eventType, conditionHash, decision, priority, reviewAt, decidedBy, decidedAt, updatedAt)` | The *"once classified"* ledger; the key to the ladder |
| `hlp_event_rule` / `hlp_event_rule_action` | The authored rule (written **by the console** — one store, no fork) |
| `hlp_event_rule_version(ruleId, version, conditionJson, createdAt)` | Immutable rule snapshot; edits append, never mutate |
| `hlp_resolution_queue(logId PK, eventType, entityType, entityId, payloadPreview, firstSeenAt, lastSeenAt)` | Materialized **unmatched** rows; shrink-only. `core_log` stays source of truth |
| `hlp_log_delivery(consumer, eventId, status, leaseUntil, attempts, ruleId, resolution, resolvedAt)` | Per-row outcome + idempotency + lease |
| `hlp_log_failure(...)` | Dead-letter sidecar |
| `hlp_entity_resolution(entityType, entityId, resolvedByLogId, at)` | Resolve-before-create marker (§4) |
| `hlp_assignment_exception(logId, entityType, entityId, reason, at)` | Recipient with no login (§8.3) |
| `hlp_channel_delivery(notificationId, channel, status, attempts, sentAt, error)` | External channel delivery tracking |
| `core_log_archive(month, r2Key, rowidFrom, rowidTo, rowCount)` | Retention index over R2 (§2.6) |

### 6.7 Condition language (closed schema)

The condition is a **small closed JSON schema**, canonicalized before hashing so the
`conditionHash` (coverage identity) is stable:

```jsonc
{
  "all": [                                   // all[] / any[]
    { "path": "changes.rateStatus", "op": "eq",  "value": "rates_received" },
    { "path": "payload.amount",     "op": "gte", "value": 100000 }
  ]
}
```

- **Ops:** `eq · neq · gt · gte · lt · lte · in · contains · exists · changed`.
- **Paths** address the row: `changes.<field>`, `payload.<field>`, entity attributes, `domain`,
  `source`.
- **Canonicalization:** keys sorted, numbers/strings normalized, `all[]`/`any[]` sorted — hash
  only then. Editing a rule creates a **version**; the hash identifies `(condition, version)`.

---

## 7. Rules and outcomes (descriptive — for founder feedback)

A **rule** (the executable form of a coverage decision) maps an `eventType` (+ conditions) to a
**set** of actions:

- **Trigger:** one `core_log.eventType` (e.g. `enquiry.updated`, `order.dispatched`,
  `message.received`).
- **Conditions:** predicates over the row (changed field, payload, resolved entity, region,
  value, status, owner).
- **Recipients:** a strategy (§8.3), never a hardcoded id.
- **Actions (a set, not one):** create task · resolve task · attach SLA policy · notification
  category · escalation policy · external channel (WhatsApp/email) · ignore.

**No SQL rule authoring survives** (Decision 2). Time-based monitoring (e.g. "5 enquiries
pending > 3 days") is a **scheduled evaluator** that *emits a `core_log` signal event* (domain
`signal`), which the same dispatcher then turns into a task or notification. One path, two
producers: live events + scheduled signals (see §4).

---

## 8. Work engine (descriptive)

### 8.1 Reuse `core_action` — do not create a second task master

`core_action` already has: `category, title, entityType/Id, assigneeId, assignedPositionId,
assignedTeamId, departmentId, regionId, dueAt, priority, status, escalationPolicyId,
escalationLevel, nextEscalationAt, completedAt/By` + `core_action_event` history, and it is
already *used* (estimate follow-ups via `projectors.ts`) with `/api/work/my`, `/api/work/team`,
`/api/work/actions/:id/complete`.

**Add via sidecar, not core columns:** `hlp_task_metadata` (one row per action) holding
`acknowledgedAt`, `startedAt`, `sourceEventId` (the `core_log` row), `sourceRuleId`,
`resolution`, `slaInstanceIds`. This keeps the core lock intact while giving the full task
contract.

### 8.2 Task lifecycle

`OPEN → ACKNOWLEDGED → IN_PROGRESS → DONE`, with `reassigned / blocked / cancelled / reopened`
as recorded transitions. Every transition is validated and journalled in `core_action_event`
**and** `core_log` (the entry record). Task state and SLA state are independent (a task can be
`IN_PROGRESS` while its completion SLA is `BREACHED`).

### 8.3 Recipients (resolved from real data)

`ACTOR · ENTITY_OWNER · TASK_ASSIGNEE · DEPARTMENT_ROLE · REPORTING_MANAGER · DEPARTMENT_HEAD ·
MANAGEMENT · EXPLICIT`. Resolved from `core_report_line` (employee→manager),
`core_emp_dept/position/region/role`, `core_user_link` (auth user ↔ employee) and scopes. **HR
identity ≠ login identity**: resolve the employee first, then the linked login; an employee
without a login is an *assignment exception*, never silently dropped.

An exception is not a dead end: the dispatcher writes
`hlp_assignment_exception(logId, entityType, entityId, reason, at)` and surfaces it in the
Admin console's **"Needs assignment"** section (§12.3) and to management — so nothing is
silently dropped and nothing is silently untracked.

### 8.4 One engine, many workspaces

Per-permission projections over the same `core_action` rows: **My Work · Department Queue ·
Manager Queue · Management Intervention · Founder Overview**. No per-department task fork.
Existing domain work (HR `HumanResourcesTask`, Accounts threads, CRM actions) is **linked by
reference**, not duplicated — its own board stays until it is folded in.

---

## 9. SLA engine (descriptive)

Two independent clocks per task:

| Clock | Starts | Ends |
|---|---|---|
| Acknowledgement | task assigned | acknowledged |
| Completion | task actionable | completed / validly resolved |

- **Calendar-aware**: working days/hours, holidays, department schedules, IST, pause/resume.
  Reuse the HR `HumanResourcesHoliday` / `HumanResourcesShift` / `HumanResourcesPolicy` +
  `isOpsWindow` primitives — do **not** add a second calendar.
- **Policy version pinned** on the instance so editing a policy never moves a live deadline.
- Sidecars: `hlp_sla_policy`, `hlp_sla_instance`, `hlp_sla_transition`.
- Default policies are starting values (Critical/High/Normal/Low), different per operation
  (dispatch ≠ vendor quote).

---

## 10. Escalation engine (descriptive)

Stateful intervention, not a notification:

- **Levels from the org chart:** `core_report_line` (manager → department head → management).
  Not every delay reaches the founder.
- **Triggers:** ack breach · completion breach · no progress · repeated reopen · business
  impact · manual · metric signal.
- **Stays open** until the intervention is done, not when a notification is read.
- **Reassignment preserves accountability**: keep original assignee, reason, the deciding
  manager, recompute future deadlines, keep breach history, never duplicate an open escalation
  for the same incident.
- Sidecars: `hlp_escalation_policy`, `_instance`, `_stage`, `_history`.

---

# Part C — Surfaces: prove it and control it

## 11. Notification & Task delivery

### 11.0 Why in-app notifications were not arriving (research, 2026-12-14)

Grounded findings from the current code — these are the *causes*, not guesses:

1. **No live broadcast on create.** `modules/core/notify.ts#notifyUsers` inserts
   `core_notification` rows but never calls `broadcastLive(LiveEvent.Notifications)`. The only
   `notifyLive(Notifications)` is in the *mark-read* handler. A new notification surfaces only
   on the provider's **30 s poll** — never live.
2. **Almost no producers.** Only `modules/core/projectors.ts` (estimate follow-up) calls
   `notifyUsers`. Enquiries, quotes, calls, chat and most modules never do — for most activity
   there is nothing to receive.
3. **Chat updates the pane but notifies no one.** The chat route *does* broadcast
   `LiveEvent.Chat` (the chat pane is live), but it writes **no `core_log`** and **no
   notification**, so the inbox sees nothing. (The founder's observation, made precise.)
4. **The bottom-right dock is not global.** `position-widgets/NotificationDock` is mounted
   **only inside `SalesHeadDashboard`**. The real app uses a sidebar/header `NotificationBell` +
   `NotificationOverlay`, plus a *second* hook `hooks/useNotifications` on a different payload
   shape.
5. **Duplicate `/api/notifications` handlers.** `worker/routes/notifications.ts` registers
   first (wins); the locked `work.ts` registers a second, dead handler with a different shape.
6. **The old SQL engine produced only what authored rules defined.** With no/stale rules, the
   per-minute sweep dispatched nothing — "it was not giving result".

**The fix is structural:** notifications are produced by the **`core_log` dispatcher**, not by
modules and not by SQL rules. Chat, enquiries, quotes, calls — every write that enters
`core_log` becomes eligible automatically. The root-cause fixes are folded into Phase 2 (§17).

### 11.1 Frontend architecture — one global provider

Replace the two competing hooks (`notifications/NotificationProvider` and
`hooks/useNotifications`) and the scattered surfaces with **ONE** provider tree mounted once in
the app shell:

```
NotificationProvider
├── NotificationSocketManager     // one WS subscription (+ poll fallback); no second socket
├── NotificationInboxStore        // canonical client state: items, unread, categories, tasks
├── NotificationQueueManager      // orders/dedupes arrivals; no burst on login
├── ToastManager                  // ≤3 toasts, priority displaces, dedupe by stable id
├── CriticalAlertManager          // breach/escalation = modal-ish, cannot be missed
├── NotificationBell              // unread badge (header + sidebar) — reads the store
├── NotificationDrawer            // quick panel opened by the dock
└── NotificationCenterPage        // full page: All / Unread / Action / Escalations / Tasks
```

Rules:

- **One socket, one store.** Reuse the existing live-data WebSocket + poll fallback; the socket
  manager is the only subscriber, the store is the only state.
- **Two payloads collapse into one.** Delete the shadowed `work.ts` handler and the
  `personal/api` duplicate path; every surface reads the store built from
  `GET /api/notifications` (rich shape).
- **No history burst.** First payload seeds "seen"; only genuinely new rows toast.

### 11.2 Placement and UX — always-on bottom-right FAB

- **A single always-visible Floating Action Button at bottom-right on every screen** (not just
  the Sales Head preview). It is the persistent entry to notifications **and** tasks. It shows
  the unread count and a severity ring (critical pulses).
- **Click → panel** (the drawer) showing **unresolved** items first, beautifully grouped:
  *Action required · Intervention required · Informational*, with a **Tasks** section.
- **Every task card** (from the work engine) shows, at minimum:
  - **`task_id`** (the `core_action.id`, linkable),
  - title + entity (e.g. `ENQ-1024 · Obtain vendor quotation`),
  - **deadline** (`dueAt`) and a **time-based filler** — a progress bar / "2h 14m left" (or
    "1h 40m overdue") computed from the SLA clocks, refreshed on a timer,
  - **current status** (`OPEN / ACKNOWLEDGED / IN_PROGRESS / DONE`) as a chip,
  - assignee + department.
- A **"View all"** opens the NotificationCenterPage (paginated, filters by category, status,
  department).
- **Read state** is server-owned; dismissing a toast never marks read; the FAB count is the
  server `unread`.
- **Permission-scoped.** The FAB shows only what the viewer may see (their own tasks + their
  scope projections), never another department's work — the same scoping as §8.4, enforced
  server-side.

### 11.3 Categories and channels

- **Categories:** Informational · Action required · Intervention required (the 5-level colour
  palette is a second dimension).
- **Popup rules:** info → inbox only; new/reassigned task → toast + inbox; SLA approaching →
  drawer reminder; breach/escalation → critical alert + inbox; completed → silent refresh.
- **Chat is digested, not one-toast-per-message.** One notification per *conversation +
  recipient* in a ~60 s window ("3 new messages in ENQ-1024") via a `nextDueAt` digest that
  reuses the due-clock. The chat *pane* still updates instantly through `LiveEvent.Chat`, so
  the inbox digest and the live pane are decoupled.
- **Channels:** in-app first (must succeed even if WhatsApp/email fail); external adapters via
  the integration gateway; delivery tracked in `hlp_channel_delivery`.
- **Live fan-out MUST be per-user/scope filtered — a hard Phase 2 gate, not a risk.** Today
  `durable/event-hub.ts` accepts sockets with no tags and `/broadcast` sends to **every**
  socket, and `/api/events` uses one global instance, so any event reaches every tab. Fix: tag
  each connection at accept (`user:<id>`, `dept:<id>`) and broadcast with `getWebSockets(tag)`;
  notifications target `user:<employeeKey>`. The generic auto-`data-changed` middleware
  (`worker/context.ts`) leaks the same way and is fixed by the same tags.

---

## 12. Notification & Task Admin Management console (the second keystone)

This is the surface that **authors coverage**. It is the answer to *"where do rules come from?"*
— and it replaces the old `notifications-console/*`. It is **management-only** and it is the
mechanism by which the resolution engine becomes **self-completing**.

The core loop: **an unclassified business event appears once → the admin classifies it → it
never appears again (and future matching rows auto-resolve).**

### 12.1 The "Unclassified events" tab — a **grouped** queue, not a row firehose

Showing 10,000 raw rows is unusable. The queue is grouped by `(eventType, entityType)` with a
**count badge** and a **latest-payload preview**, so the admin makes one decision per category:

```
UNCLASSIFIED EVENTS                                       18 event types · 2,431 rows
────────────────────────────────────────────────────────────────────────────────
▼ enquiry.rates_received          enquiry        ● 14   last 4m ago    [Classify]
    payload  { "enquiryId": "ENQ-1024", "vendorId": "V-88",
               "rate": 142.50, "rateStatus": "rates_received", "receivedAt": "..." }
    fields   enquiryId 14/14 · vendorId 14/14 · rate 12/14 · rateStatus 14/14
────────────────────────────────────────────────────────────────────────────────
▶ order.updated                   order          ● 3    last 12m ago   [Classify]
▶ message.received                message        ● 602  last 1m ago    [Classify]
```

Three things make the preview trustworthy:

- **Field-presence strip** (`field 14/14` vs `field 12/14`). Conditions must key on **stable**
  fields; conditioning on a field present in only 12 of 14 rows would orphan the other 2.
- **Changed-field expansion for `*.updated`** — expand `enquiry.updated (96)` into
  `rateStatus changed (14)` / `amount changed (3)` / `notes changed (79)`, read from
  `core_log.changes`. This is the granularity the classification key needs.
- **Full-envelope preview** — payload **and** `changes` (`rateStatus: 'pending' →
  'rates_received'`), because for update events the condition lives in the change.

Sorting: by count, recency, or guessed severity. Default = newest heavy group first. **Live
count** via the same dispatcher broadcast when a new unmatched row lands.

### 12.2 Classifying a group — scope selector + apply & backfill

On `[Classify]` the admin picks the **outcomes** (§7) and the **scope**:

- **Whole group** → a broad rule for the eventType (warned when field presence < 100%).
- **By condition** → pick fields from the preview → the rule keys on them → backfill preview
  shows *"applies to 14 now, and future matching rows."*

Then **"Apply & backfill"** resolves the existing unmatched rows (one-shot, idempotent, gated by
`hlp_log_delivery`) and writes the coverage for all future rows. Backfill is **silent by
default** (§6.4): history is resolved, not re-notified, unless the admin explicitly opts into
creating tasks for a bounded recent window.

### 12.3 "Open tasks & escalations" tab

The management view of live work: the same unresolved-first feed as §11.2, but unscoped across
departments for management — open tasks with `task_id`, deadline + time-based filler, status,
assignee, and any open escalations.

A **"Needs assignment"** section lists `hlp_assignment_exception` rows (§8.3) — events whose
recipient resolved to no login — so management can assign them.

### 12.4 Mechanics, permissions, audit

- **Reuse, don't fork.** The console writes the **same** `hlp_event_rule` store the dispatcher
  reads. It is a UI over the rule engine, never a second rule system.
- **No counter table.** `hlp_resolution_queue` holds *only unmatched* rows and shrinks as
  coverage grows. The group list is a **server-side `GROUP BY eventType, entityType` with
  `COUNT(*)`**, indexed, paged via `shared/paging.ts` ↔ `hooks/usePagedQuery` (50/page, house
  rule).
- **Permissions.** `requireAdminScope` — cross-department by nature, so never visible below
  management. Payloads are redacted to the same standard as the API.
- **Audit.** Authoring/editing/backfilling a coverage is itself a business event → `core_log`
  domain `rule` (`rule.created`, `rule.updated`, `rule.backfilled`) + audit-catalogue entries.
- **AI is advisory only.** The console may *suggest* a classification, but the stored decision
  is a deterministic rule. The model never resolves directly.

### 12.5 Honest limits

- **Cold start.** The first days the queue is large; bulk ("apply to all like this") is
  required, and the triage whitelist keeps noise out.
- **Coarse events.** As §6.2 — condition keys are mandatory, not optional.
- **A row needing two outcomes.** Hence a decision is an **action set**, not one action.
- **Precedence/conflicts.** Needs priority + a "why did this match" trace (§6.3).
- **Coverage KPI, not 100%.** The honest metric is *"% of triage-eligible rows with a coverage
  decision"* — a dashboard, not a promise that every raw row is classified.

### 12.6 Ownership and the queue SLA

The console only works if someone owns the queue. Each triage-eligible domain gets a **default
owner** (department head / ops manager), shown on the group with its **aging**. The queue has
its **own SLA** — an unclassified group older than a threshold (e.g. 24 h) escalates to
management through the escalation engine (§10) — and a daily "new unclassified groups" digest
goes to the owner. The coverage KPI (§13) is reported **per owner**, so the debt is visible and
attached to a person, not a number.

---

## 13. Intelligence & the coverage KPI

Read-only over `core_log` + tasks + SLA + escalations:

- **Operational** — what happened today, what's overdue, **how much is uncovered** (the
  coverage KPI, per domain **and per owner**, §12.6).
- **Predictive** — likely breaches, stale enquiries, payment risk.
- **Decision** — what needs the founder today.

AI may summarise and recommend; it may **not** change records, reassign, close escalations or
send sensitive messages without existing authorization.

---

# Part D — Migration & governance

## 14. Retirements and naming (the collapse)

**Naming collision (Decision 3).** `core_notification` **already exists** as the user inbox
(`employeeId, channel, title, body, entityType, entityId, actionId, status, createdAt, sentAt`),
so a literal rename of `core_domain_event` → `core_notification` would collide. Resolution:

- **Retire `core_domain_event`.** Its only writer today is `notifyUsers()` inserting
  `notification.queued`; those rows move to **`core_log` (domain `notification`)**.
- **Keep `core_notification` as the inbox/record** — this *is* the notification entity.
- Generation is not a producer table write; it is the dispatcher reacting to `core_log`.

So *"notifications from domain events"* are, end to end:
`business change → core_log entry → dispatcher → core_notification`. No second event table.

| Table / module | Disposition | Note |
|---|---|---|
| `core_row_change` | **Drop (CORE)** | before/after already in `core_log.changes` / `fromValue`/`toValue` |
| `core_audit_event` | **Drop (CORE)** | `core_log` is the audit trail |
| `core_access_log` | **Drop (CORE)** | it logged *reads*, which `core_log` (writes) does not. Accepting this loses read-audit; if required, it returns as coarse `core_log` `access.read` events, not a second table (§16) |
| `core_domain_event` | **Drop (CORE)** | replaced by `core_log` + `core_notification` (§14) |
| `hlp_ingested_data` | **Drop (helper)** | ingestion logs to `core_log` first (§2.4) |
| `hlp_notification_rule/_delivery/_state` | **Drop (helper)** | rule-centric and dead. Replaced by `hlp_log_coverage` / `hlp_event_rule*` (decisions) and **`hlp_channel_delivery`** (new name — avoids the clash with `hlp_log_delivery`) |
| `modules/notifications/*` + metric sweep | **Delete** | the discarded SQL engine (deleted at Phase 3 exit, not Phase 2 — §17) |
| `components/notifications-console/*` + old `views/notifications/*` dashboard | **Delete** | replaced by the Admin Management console (§12) |

**CORE CHANGE** (four drops). Follow the collapse doctrine already used for
`CrmScheduleEvent`/`MasterDataAudit`: if any reader exists, make the old name a read-only VIEW
over `core_log` before dropping the physical table.

> Founder trade-off to confirm: dropping `core_access_log` means **no audit of who read what**.
> Acceptable if access audit is not a compliance requirement; otherwise adopt coarse
> `core_log` `access.read` events for sensitive records only (debtor invoice, accounts,
> customer master).

## 15. Data-model summary

| Keep (reuse) | Add (helpers) | Remove |
|---|---|---|
| `core_log` (**the entry log / event source**) | `hlp_log_consumer` (cursor) + `hlp_log_delivery` (idempotency + lease + outcome); `core_log_archive` | `core_row_change` **(CORE)** |
| `core_action` + `core_action_event` | `hlp_log_coverage` + `hlp_resolution_queue` (**coverage ledger**) | `core_audit_event` **(CORE)** |
| `core_notification` (inbox) + `_pref` + `_template` | `hlp_event_rule` / `hlp_event_rule_action` / `hlp_event_rule_version` | `core_access_log` **(CORE)** |
| `core_report_line`, `core_user_link`, `core_emp_*` | `hlp_task_metadata` (action sidecar) | `core_domain_event` **(CORE)** |
| `core_system_job`, `core_employee`, departments/positions | `hlp_sla_policy/_instance/_transition` | `hlp_ingested_data` (helper) |
| Integration gateway | `hlp_escalation_policy/_instance/_stage/_history` | `hlp_notification_rule/_delivery/_state` (helper) |
| HR holidays/shifts/policy, `isOpsWindow` | `hlp_business_calendar` / `hlp_business_holiday` (or reuse HR) | `modules/notifications/*` (metric engine) |
| — | `hlp_entity_resolution`, `hlp_assignment_exception`, `hlp_channel_delivery` | `components/notifications-console/*` |

**Notification client consolidation:** the two competing hooks
(`notifications/NotificationProvider` and `hooks/useNotifications` + `personal/api`) and the
duplicate `work.ts` `/api/notifications` handler collapse into **one** `NotificationProvider`
store (§11.1). Add a stable-identity dedupe (`hlp_notification_dedupe` or a unique key on
`core_notification`) so replay never duplicates a notification.

## 16. Core-change requests required (locked schema)

Each is a `docs/core-change-requests/` proposal + human sign-off (collapse doctrine:
copy → VIEW → drop):

1. **CR-1 — `core_log` is the sole change-entry + history.** Retire `core_row_change`,
   `core_audit_event`, `core_access_log`. Any legacy reader becomes a read-only VIEW. **Decide
   the read-audit question explicitly:** accept the loss, or add coarse `core_log`
   `access.read` events for sensitive records only (§2.4, §14).
2. **CR-2 — retire `core_domain_event`.** Notification records stay in `core_notification`;
   generation moves to the `core_log` dispatcher.
3. **CR-3 (optional) — `core_action`** gains nothing; ack/start/source/resolution live in
   `hlp_task_metadata`. Only if a sidecar proves insufficient do we propose core columns.
4. **Helper drops (no sign-off):** `hlp_ingested_data`, `hlp_notification_rule/_delivery/
   _state`, `modules/notifications/*`, `components/notifications-console/*`.

## 17. Phases (reframed around the spine)

Each phase is deployable and dark-launchable.

| Phase | Proves | Touches |
|---|---|---|
| **0** | Audit + core-change proposals (CR-1/2), guards | docs only |
| **1 — Entry** | **Log-first contract**: `commit()` helper; `logStatement` first in every critical batch; shims onto explicit batches + **optimistic concurrency**; **measure write amplification** | `shared/core-log.ts`, mutation paths |
| **2 — Delivery + ledger** | dispatcher skeleton + `rowid` cursor + delivery lease/DLQ; **broadcast-on-create fix**; **EventHub per-user scoping (HARD GATE)**; consolidate the two hooks/handlers; **seed coverage** (chat, enquiry rates, order dispatched); `hlp_resolution_queue` → **unmatched is knowable**; **deprecate** (do not yet delete) the SQL engine + old console | worker, chat/WhatsApp write paths, app shell |
| **3 — Induction** | **Admin Management console + rule engine**: classify a group once → auto-resolve (silent backfill); the loop works end-to-end; **delete** the deprecated SQL engine + old console | console UI, `hlp_event_rule*`, `hlp_log_coverage` |
| **4 — Work** | `core_action` lifecycle + `hlp_task_metadata`; generalize `projectors.ts`; My/Dept/Manager/Founder views | work routes, UI |
| **5 — SLA** | two clocks + calendar reuse | new helpers, due-scan |
| **6 — Escalation** | levels from `core_report_line`; replaces `WOULD_ESCALATE` | new helpers |
| **7 — Ingestion** | external data logs to `core_log` first; drop `hlp_ingested_data` | integration gateway |
| **8 — Intelligence** | coverage dashboard, read-only insight | dashboards |

**Order rationale:** 1 is the invariant; 2 makes gaps **visible** (and keeps a working notifier
while the old engine is only *deprecated*, so there is no dead zone); 3 makes them
**self-closing** (the induction loop lands **before** the heavy engines because it is what
creates the rules that drive them); 4–6 deepen outcomes; 7 widens entry; 8 measures it.

## 18. Risks & open decisions

1. **Write amplification / D1 limits.** Every mutation adds a log row. Measure in Phase 1
   (rows/req, batch size, hot tables). Mitigation: lean rows, R2 for raw payloads, retention
   (§2.6).
2. **Log-before-table without a batch.** For shim paths (`prisma.create/update`) there is no
   cross-statement transaction today — they must move to explicit `db.batch` (and carry the
   optimistic-concurrency guard, §2.3), or the "first" guarantee is best-effort. The largest
   mechanical change in Phase 1.
3. **Dropping `core_access_log` loses read-audit.** Decide in CR-1: accept, or adopt coarse
   `core_log` `access.read` for sensitive records (§16).
4. **Coverage cold start.** The queue is large on day one; needs bulk classify + a triage
   whitelist (§12.5).
5. **Classification key granularity.** `eventType` alone is unsafe; decisions must key on
   `eventType + conditions` (§6.2), or "never unresolved again" becomes "silently swallowed".
6. **Rule precedence.** Multiple matches need `priority` + first-match-wins + a match trace
   (§6.3) or tasks flap.
7. **EventHub is global — now a hard Phase 2 gate.** Resolved by the tag design in §11.3
   (`user:`/`dept:` tags, `getWebSockets(tag)`); it must be implemented **before** any live
   notification ships.
8. **The FAB / console leak if unscoped.** Both surfaces carry cross-cutting data; both must be
   permission-filtered server-side (§8.4, §12.4).
9. **Core lock.** CR-1/CR-2 need a human to sign; the plan assumes sign-off before Phase 1.
10. **Cutover dead zone.** Solved by Phase 2 **seed coverage** + keeping the old engine as a
    backstop until Phase 3 (§17). Do **not** delete the engine in Phase 2.
11. **Inline dispatch must stay bounded.** The ms fast path runs inside `waitUntil` (~30 s);
    rule evaluation must be bounded and idempotent, heavy/AI work handed to
    `AsyncTaskRunner`/GH Actions.
12. **Retention vs replay.** Archival must never prune above the oldest consumer cursor
    (§2.6), or a replay/backfill loses rows.
13. **Console ownership.** The coverage KPI is vanity if nobody owns the unresolved queue
    daily; §12.6 assigns an owner, an aging SLA, and a daily digest.
14. **The source doc.** `NOTIFICATION_WORK_SLA.md` is truncated at §11.1, but this plan
    **supersedes** it — the EventHub design lives in §11.3, so the truncation no longer blocks.

## 19. What I need from you

1. **The reframe itself** — resolution ledger + entry/resolution/proof spine (§The reframe), and
   the two new centerpieces (§6 coverage ledger, §12 Admin Management console). Confirm.
2. **Coverage classification key** — `eventType + conditions` (not eventType alone), with the
   console's field-presence strip making it safe. Confirm (§6.2).
3. **Triage whitelist** — only business-significant eventTypes queue; everything else
   default-ignores. Confirm (§6.1).
4. **Backfill** — silent by default (history resolved, not re-notified), with task-creation an
   explicit, time-bounded opt-in. Confirm (§6.4).
5. **Console scope** — management-only (`requireAdminScope`), all departments. Confirm (§12.4).
6. **Console owner** — assign a default owner per domain + a queue aging SLA (§12.6).
7. **Naming** — retire `core_domain_event`, keep `core_notification` as the inbox; external
   delivery table named `hlp_channel_delivery`. Confirm (§14).
8. **`core_access_log`** — OK to drop (no read-audit), or add coarse `access.read` for sensitive
   records. Confirm (§16).
9. **Retention window** — ~90 days hot in D1, archive to R2 below the cursor floor. Confirm
   (§2.6).
10. **Chat digest** — chat notifications default to a ~60 s digest, pane stays instant. Confirm
    (§11.3).
11. **Phase order** — 1→2→3 (entry → delivery+ledger → induction) before work/SLA/escalation;
    Phase 2 seeds coverage and keeps the old engine as a backstop. Confirm (§17).
12. **CR-1/CR-2** approval for the core-change process (§16).

Once you sign the decisions, **Phase 0** (audit + proposals, no behaviour change) can start.

---

## 20. Phase task tracker

> **How to use.** Every task is a checkbox. An AI agent flips `[ ]` → `[x]` **only** when the
> task's Definition-of-Done is met **and verified** (guards · core-guard · smoke · `tsc` ·
> deploy · live check), recording the evidence inline (e.g. `— guards+smoke ✅`). **Never tick
> ahead of verification.** A phase is complete only when all its tasks are `[x]`.
>
> **Status legend:** `[ ]` pending · `[~]` in progress · `[x]` done · `[!]` blocked · `[-]` dropped

### Phase 0 — Audit + core-change requests (docs only)

**Goal:** the schema drops are signed; no behaviour change ships. **Exit:** CR-1 / CR-2 signed.

- [x] **P0-1** Inventory every reader of `core_row_change`, `core_audit_event`, `core_access_log`, `core_domain_event`. — `docs/operations-overhaul/03_RETIREMENT_INVENTORY.md` (all four: 0 readers; `core_domain_event` has one writer) ✅
- [x] **P0-2** Classify each reader: dead → drop; live → read-only VIEW (collapse doctrine, mig 0218 precedent). — same doc: no VIEW needed (no reader); `hlp_ingested_data` deferred to Phase 7 ✅
- [x] **P0-3** Write `docs/core-change-requests/CR-1-*.md` (retire row_change / audit_event / access_log). — `2026-12-14-retire-change-tables.md` ✅
- [x] **P0-4** Write `docs/core-change-requests/CR-2-*.md` (retire `core_domain_event`). — `2026-12-14-retire-domain-event.md` ✅
- [x] **P0-5** Reserve migration numbers (next free is **0233**; `0232` is the KYP nesting). — `migrations/0233_ops_ledger.sql`; drop = `0234` ✅
- [x] **P0-6** Design the log-first guard (`scripts/guards/core-log.test.mjs` + `scripts/core-guard.mjs`). — new `scripts/guards/ops-ledger.test.mjs` (6 tests, green); `core-guard.mjs` is core-locked (needs sign-off to extend) ✅
- [x] **P0-7** Decide `core_access_log`: accept read-audit loss, **or** coarse `access.read` for sensitive records (§16). — **decision: adopt coarse `access.read`** (declared `planned` in the catalogue; write path lands with the console reveal) — recorded in CR-1 ✅
- [!] **P0-8** 🔒 **Founder signs CR-1 / CR-2** — human gate. *(blocks Phase 1)* — **BLOCKED: awaiting signature**; agent did not edit locked files or run `core-guard --sign`.

### Phase 1 — Entry (the log-first contract)

**Goal:** "critical mutation ⇒ log row, first, same batch" is true and guard-enforced.

- [x] **P1-1** `commit(c, entries, statements)` helper — `DB.batch` + `waitUntil(dispatch(...))`; wraps `logStatement`/`logInBatch`. — `src/shared/commit.ts` (`buildCommitBatch` + `commit`/`commitWith`); log-first order enforced; guard ✅
- [x] **P1-2** Dispatcher skeleton `modules/ops/dispatch.ts` — no-op that writes one `hlp_log_delivery` row. — `dispatchOps` is idempotent on `(consumer,eventId)` + cursor helpers; guard ✅
- [~] **P1-3** Migrate critical paths to explicit batches (enquiries · estimates · core-quote · crm · stock · human-resources · debtors-tracker · accounts · dialer · field-reporting · enquiry-threads · master-data · client-link). — **11 of 13 landed**: stock `postMovements`/`approveMovement`/`voidMovement` (via `commitWith`); `master-data/customer-types.ts` (via `commit({ env: { DB: db } }, …)`); estimates `applyStatusUpdates` (via shim `updateStatement` + `commitWith`); HR `applyLeaveRequest` (via shim `createStatement` + `commitWith`); enquiry-threads `startThread`/`actOnThread` (thread + entry in ONE batch; `thread.replied` is triage-eligible, so it now feeds the console atomically); core-quote Accept (`accept.ts`) puts `order.created` + `quote.accepted` entries **first** and the order rows after; accounts cash create/update/void commit log-first via the shim builders + `commitWith`; field-reporting intake is the first **conditional** commit — `commitGated()` + `logStatementIfRow()` batch the draft `INSERT OR IGNORE` with an entry gated on the freshly minted row, so a duplicate submission writes neither row and `fieldvisit.received` now reaches the console; client-link business-history append (`history.ts`) moved its declared-atomic `customer.business_history.updated` entry ahead of the two projection UPDATEs it describes; debtors-tracker `updateCustomerSituation` reuses the domain's existing `paymentCustomerUpdate` planner and commits `debtor.situation_changed` (triage-eligible) with the row via `commitWith`, so a promise/dispute cannot change without a trail; CRM `dispatchOrder` plans the whole multi-line dispatch and commits every item move with its `order.dispatched`/`partial_dispatch` entry in ONE log-first batch (a mid-dispatch failure no longer leaves lines 1–2 moved and logged), and the `order.*` mapping now lives in the new `crm/audit.ts`. Guards `ops-ledger` + `master-customer-types` pin them. Deployed `d0dc7dd4` … `592e431f`. The other 2 domains remain (enquiries · dialer).
- [~] **P1-4** `batchedCreate/Update(logEntry, …)` in `shared/d1-prisma.ts`; do **not** rewrite every caller. — **`updateStatement` + `createStatement` landed**: the shim returns `{ sql, params }` (and `id` for a create) for a caller to compose into a log-first batch. It deliberately does **not** import the log writer — the shim also carries `$transaction`, which the core-log guard forbids beside one. Callers: estimates `applyStatusUpdates` (update) and HR `applyLeaveRequest` (create, `hr.leave_requested`) both commit log-first via `commitWith`; Postgres/Express keeps `update`/`create` + best-effort log. `create`/`update` still exist and now delegate to the builders (no duplication). Guard `ops-ledger` pins it. Deployed `9566a362` → `2368f5ed`. Remaining: the create paths for enquiries/quotes.
- [ ] **P1-5** Optimistic concurrency: `WHERE id=? AND updatedAt=?`; `meta.changes===0` → roll back + **409**; `version` where no `updatedAt`. — **Blocks on a design decision, not a small edit.** D1 commits a `batch()` even when a guarded `UPDATE` matches 0 rows, and it does **not** reliably carry SQLite's `changes()` between batch statements (its guidance is each statement's `meta.changes`, which only exists after the batch commits). So an in-batch `WHERE changes()>0` audit gate would silently drop rows — rejected. P1-3's `commitGated()` therefore gates on **row existence** (a freshly minted id proves the create happened), which covers creates only. A guarded UPDATE needs a **version token** written by the UPDATE and re-read by the gate (or a conditional-abort mechanism) — that token is P1-5's actual work.
- [x] **P1-6** Write-amplification measurement (rows/req, batch size, top tables) — §2.5. — **Measured 2026-12-16 against production:** `core_log` holds **16,864 rows over 34 days (~496/day)**, and the mix is dominated by one writer — `call` 13,781 (**81.7%**), `crm-dispatch` 1,886 (11.2%), `enquiry` 479, `accounts` 233, `master-data` 189, `hr` 118, `estimate` 104, `debtor` 42, `thread` 16, `fieldvisit` 10, `messaging`/`quote` 3 each. D1 request analytics: **0.1–0.2 rows written per request** (38.5k–173k rows/day over 277k–730k requests), so the audit is **~1% of write volume** — §2.5's "doubling of write statements" is **not borne out**. The real amplifier is **reads: 568–1,633 rows read per request**. Replay duplicates were found and fixed (22 extra rows, all `call`).
- [~] **P1-7** Guard: un-batched critical mutation FAILS CI. — `scripts/guards/ops-ledger.test.mjs` pins the contract; the CI gate in `core-guard.mjs` is **core-locked** (needs founder sign-off). Its accepted primitives are `logInBatch(`/`commit(`/`logStatement(`+`.batch(`; it therefore does not yet recognise `commitGated()`/`logStatementIfRow()`, which is why `fieldvisit.received` stays `atomic: false` in the catalogue despite being atomic (comment on the entry says so).
- [x] **P1-8** Verify: guards · core-guard · smoke · `tsc` (no NEW) · backend deploy · live `/health`; report. — guards 1278/1283 (5 pre-existing), ops guards green; smoke 91 pass; build ✅; deployed `782b55d5` → `4b4e0c74`; live `/health` = ok, `/api/status` healthy ✅

### Phase 2 — Delivery + ledger (the visible proof)

**Goal:** notifications arrive in ms, scoped; "unmatched" is knowable.

- [x] **P2-1** `notifyUsers` calls `broadcastLive(c, LiveEvent.Notifications, …)` on create. — `modules/core/notify.ts` now broadcasts a scoped `notifications` frame for its recipients (via `modules/ops/live.ts`); `mention-notify.ts` uses `notifyAndBroadcast`. Core lock re-signed (founder authorized) ✅
- [x] **P2-2** **HARD GATE:** EventHub scoping — `acceptWebSocket(ws, tags)`, `/broadcast` target tag, `getWebSockets(tag)`. — `src/durable/event-hub.ts`; tagless broadcast still fans out (legacy); guard ✅
- [x] **P2-3** `routes/events.ts` resolves the viewer and attaches `user:<id>` / `dept:<id>` scope. — `user:<authUserId>` + `emp:<employeeKey>` via `modules/ops/identity.ts`; guard ✅ (dept tag is a later addition)
- [x] **P2-4** Delete the shadowed `work.ts` `/api/notifications` handlers. — removed; `routes/notifications.ts` is the single handler; `work.ts` header updated ✅ (lock re-signed)
- [x] **P2-5** Collapse FE: delete `hooks/useNotifications` + `personal/api` path into the one `NotificationProvider` store. — deleted `hooks/useNotifications.ts`, `position-widgets/NotificationDock.tsx`, `personal/api.ts`; `SalesHeadDashboard` uses the provider; global `NotificationFab` mounted in `NotificationOverlay`; FE `tsc` 0 errors, webpack build + Pages deploy verified ✅
- [x] **P2-6** Migration `NNNN_ops_ledger.sql`: `hlp_log_consumer`, `hlp_log_delivery`, `hlp_resolution_queue`, `hlp_log_coverage`. — `migrations/0233_ops_ledger.sql` (+ entity resolution, assignment exception, DLQ, channel delivery, archive); guard ✅
- [x] **P2-7** Dispatcher: `rowid` cursor + lookback + lease + DLQ; register the **drain arm in `worker/cron.ts`**. — `drainOps` in `modules/ops/dispatch.ts` (seeds at the head on first run, then advances by `rowid`); registered in `runScheduled`; live cursor seeded at rowid **15891** ✅
- [x] **P2-8** Chat writes `core_log` (`messaging`, `message.received`/`sent`) beside its `broadcastLive(LiveEvent.Chat)`. — `routes/chat.ts` writes `message.sent` (`writeLog` + inline `dispatchOps`) on both send paths; catalogue flipped to `covered` ✅
- [~] **P2-9** Seed coverage: `message.received`, `enquiry.rates_received`, `order.dispatched`. — **reframed**: the triage whitelist is seeded (`TRIAGE_EVENT_TYPES`, 17 covered types incl. `enquiry.rates_received` + `order.dispatched`; chat writes `message.sent`, also whitelisted), so those categories are visible in the console. A coverage *decision* is authored by a human (§12 doctrine) — seeding one would be a rule nobody reviewed.
- [x] **P2-10** **Deprecate (do NOT delete)** the metric sweep + old console route — keep the backstop until Phase 3. — superseded and DELETED in P3-8 (the backstop's job is done: the ledger engine is live) ✅
- [~] **P2-11** Verify live: scoped-notification test; guards · smoke · `tsc`; FE `tsc` + webpack build; deploy backend-first; report. — backend guards/smoke/`tsc`; FE `tsc` + webpack build + Pages deploy verified (`b61efbbc`); authenticated scoped-push click-through pending.

### Phase 3 — Induction (console + rule engine)

**Goal:** classify a group once ⇒ auto-resolve forever; the old engine is **deleted** here.

- [x] **P3-1** Rule engine tables `hlp_event_rule` / `_action` / `_version`; condition schema (§6.7) + canonical hash. — `migrations/0235_event_rules.sql` applied to remote D1; `modules/ops/conditions.ts` (canonical, closed ops, stable 64-bit identity hash) + `modules/ops/rules.ts` (versioned writes, coverage derived) ✅
- [x] **P3-2** Precedence / first-match-wins + "why did this match" trace. — `modules/ops/matching.ts` (pure; priority order + `continueMatch`) + `matchTrace`; guard pins stop/compose/disabled ✅
- [x] **P3-3** Worker routes: `/api/ops/unclassified` (grouped `GROUP BY` + `COUNT(*)`, paged via `shared/paging.ts`), `/api/ops/coverage`, `/api/ops/events/trail`. — `worker/routes/ops.ts` + `modules/ops/api.ts`; also `/api/ops/rules` (GET/POST/DELETE), `/api/ops/preview`, `/api/ops/rules/:id/effects`; admin-gated; deployed `d0e85440` ✅
- [x] **P3-4** Console FE replacing `components/notifications-console/*` + `views/notifications/*`: grouped queue · field-presence strip · changed-field expansion · scope selector. — `components/ops-console/*` (queue · coverage · rules · classify drawer), `ops/{api,types,useOps}.ts`; old console deleted; `/notifications` keeps its URL but mounts the new console; FE `tsc` 0 errors, webpack build + Pages deep-link verify ✅
- [x] **P3-5** Silent backfill job (opt-in, time-bounded task creation) — §6.4. — `queue.ts › backfillRule` (ignore/notify only, never re-notifies, idempotent via `hlp_log_delivery`); fired from `POST /api/ops/rules` when `applyBackfill` ✅ (task creation waits for Phase 4)
- [x] **P3-6** "Needs assignment" section (`hlp_assignment_exception`). — `GET /api/ops/work` (`modules/ops/work-api.ts#listAssignmentExceptions`, admin-gated) + the console's **Open tasks** tab (`components/ops-console/WorkTab.tsx`) lists every exception with entity, reason and age alongside the paged live-work list (`listOpenWork`, `COUNT(*)` totals); guard `ops-work` pins the route + SQL ✅
- [ ] **P3-7** Ownership + queue aging SLA + daily digest (§12.6).
- [x] **P3-8** **Delete** `modules/notifications/*`, `hlp_notification_rule/_delivery/_state`, sweep, old console. — `modules/notifications/` (15 files) deleted; inbox extracted to `modules/inbox/{read,levels,types}.ts`; `routes/notifications.ts` is inbox-only (4 handlers); cron sweep arm removed; `scripts/gen-schema-relations.mjs` + the engine guard deleted; migration `0236` applied — live: 0 `hlp_notification%` tables, engine settings gone, palette Setting kept, **1469 inbox rows intact**; bundle has no `notification-rules`/`runNotificationSweep` ✅
- [x] **P3-9** Guards: `scripts/guards/ops-coverage.test.mjs` + `rule.*` audit-catalog keys. — 12-test guard green; `rule.created/updated` (atomic, via `commit`) + `rule.backfilled` declared; triage whitelist ⊆ covered keys ✅
- [~] **P3-10** Verify: guards · smoke · `tsc` · deploy · live console walkthrough; report. — guards 1299/1304 (5 pre-existing), 14 ops-coverage + 8 ops-ledger green; smoke 91/91; `tsc` 126 (no new); backend `67fbb559` + FE `6a2affb2`; `/health` ok, `/api/status` healthy after warm boot, `/api/ops/*` 401 without auth; authenticated console walkthrough still pending (same gate as P2-11).

### Phase 4 — Work engine

- [x] **P4-1** `hlp_task_metadata` sidecar on `core_action` (ack/start/source/resolution/slaInstanceIds). — `migrations/0237_task_metadata.sql` applied to remote D1 (table present, 0 rows); written by `modules/ops/tasks.ts` on every created task ✅
- [x] **P4-2** Generalize `modules/core/projectors.ts` from estimate-followup-only to the rule-driven producer. — `projectRuleTask()` (converges on category+entity, `core_action_event('opened')`, no writes to the retired audit table); the `task` action is accepted by the rule store and executed by `modules/ops/{tasks,outcomes}.ts`; classify drawer offers **Create task** (assignee · title · due-in-hours · priority); core lock re-signed (one reviewed block) ✅
- [x] **P4-3** Lifecycle + `/api/work/*` views (My · Dept · Manager · Founder), scoped via `modules/workspaces/scoping.ts`. — `projectors.ts#transitionTask` (closed state machine OPEN→ACKNOWLEDGED→IN_PROGRESS→DONE, blocked/cancelled/reopen; illegal move = 409; never writes the retired audit table) + `modules/ops/work.ts` (view resolution + sidecar timestamps) + `GET /api/work/queue?view=my|team|department|founder` + `POST /api/work/actions/:id/transition`; scoping reuses the ONE caller resolver (`resolveCaller`), founder view is ALL-only; the old `/complete` URL is now the DONE transition. FE surfaces: the FAB drawer's **Tasks** tab (`components/work/TaskPanel.tsx` → `/api/work/queue?view=my`, legal next moves only, deadline filler) and the console **Open tasks** tab; guard `ops-work` pins the FE↔BE transition mirror + `timeLeft` ✅
- [x] **P4-4** Replace the log-only `WOULD_ESCALATE` path. — `modules/ops/overdue.ts#sweepOverdue` emits a deterministic `core_log` signal per due task (`eventType: task.overdue`, `domain: signal`, `eventId = task.overdue:<actionId>:<IST day>`, `INSERT OR IGNORE` dedupe, row id = delivery key) once per task per day; the cron due-scan (`min % 30 === 0`) replaces the GET-path sweep, and the old `core_system_job` `WOULD_ESCALATE` write + `sweepEscalationsLogOnly` are deleted (the default assignee digest rides on the same emission); `task.overdue` declared in the audit catalogue; guard `ops-work` proves the once-per-day dedupe on real SQLite ✅
- [ ] **P4-5** Link existing `HumanResourcesTask` / Accounts boards by reference (no fork).
- [ ] **P4-6** Verify + deploy + report.

### Phase 5 — SLA engine

- [ ] **P5-1** `hlp_sla_policy` / `_instance` / `_transition`; policy version pinned.
- [ ] **P5-2** Calendar reuse: `HumanResourcesHoliday` / `HumanResourcesShift` / `HumanResourcesPolicy` + `isOpsWindow` (no second calendar).
- [ ] **P5-3** Two clocks (acknowledge / completion); `nextDueAt` due-scan in cron.
- [ ] **P5-4** Verify + deploy + report.

### Phase 6 — Escalation engine

- [ ] **P6-1** `hlp_escalation_policy` / `_instance` / `_stage` / `_history`.
- [ ] **P6-2** Levels from `core_report_line` (employee→manager→head→management).
- [ ] **P6-3** Reassignment preserves accountability; never duplicate an open escalation.
- [ ] **P6-4** Verify + deploy + report.

### Phase 7 — Ingestion via core_log

- [ ] **P7-1** `routes/webhooks.ts` + `modules/ingestion/*` write `core_log` first (source + external `eventId`).
- [ ] **P7-2** Raw bodies to R2 (reference only, not duplicated).
- [ ] **P7-3** Drop `hlp_ingested_data`.
- [ ] **P7-4** Verify + deploy + report.

### Phase 8 — Intelligence (read-only)

- [ ] **P8-1** Coverage KPI dashboard (per domain **and per owner**).
- [ ] **P8-2** Predictive + decision views; AI advisory-only guard.
- [ ] **P8-3** Verify + deploy + report.

### Cross-cutting (every phase)

- [x] **X-1** Migrations: `founder-os_backend/migrations/NNNN_*.sql`, applied `wrangler d1 execute waba-worker --remote --file`. — `0233_ops_ledger.sql` (9 tables), `0235_event_rules.sql` (rule/action/version), `0236_drop_notification_engine.sql` (3 engine tables + dead settings), `0237_task_metadata.sql` (task sidecar) applied to remote D1 ✅
- [~] **X-2** New write paths declare their key in `shared/audit-catalog.ts` (`rule.*`, `message.*`, `access.read`). — `message.sent` + `rule.created/updated/backfilled` `covered` (triaged via `TRIAGE_EVENT_TYPES`, not a second event list); `access.read` still planned (lands with the console reveal).
- [x] **X-3** Dual-runtime: logic in `src/modules|shared`; `REDIRECTS` in `scripts/build-worker.mjs` for `*-worker.ts` twins. — new code is plain TS under `src/modules/ops` + `src/shared`; no twins needed ✅
- [x] **X-4** No ratchet rise: `scripts/guards/rewrite-baseline.json`; `node scripts/dup-audit.mjs` must not grow. — `dup-audit` exit 0; new ops code reuses shared helpers ✅
- [x] **X-5** Deploy backend-first every phase; never `--no-verify`; no stray files. — backend `2417280d` (P4-4 overdue ledger signal; built from an isolated worktree because a concurrent session had ~89 unrelated files dirty) over `3c0b1afa`; FE unchanged this step (work surfaces already live) ✅

### Progress

| Phase | Items | Done | Status |
|---|---|---|---|
| 0 · Audit/CRs | 8 | 7 | 🟡 (1 human gate) |
| 1 · Entry | 8 | 3 | 🟡 |
| 2 · Delivery+ledger | 11 | 9 | 🟡 |
| 3 · Induction | 10 | 8 | 🟡 (engine + API + console live; P3-7 + the auth walkthrough open) |
| 4 · Work | 6 | 4 | 🟡 (producer + task outcome + views/lifecycle + overdue signal live; P4-5 open) |
| 5 · SLA | 4 | 0 | ⬜ |
| 6 · Escalation | 4 | 0 | ⬜ |
| 7 · Ingestion | 4 | 0 | ⬜ |
| 8 · Intelligence | 3 | 0 | ⬜ |