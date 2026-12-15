# 03 — Retirement inventory (Phase 0, P0-1 · P0-2)

Measured `2026-12-14` against the working tree. Each table slated for retirement is
listed with **every** writer and reader, then classified. The collapse doctrine
(`0218`: copy → read-only VIEW → drop) decides the disposition.

## Summary

| Table | Writers | Readers | Rows today | Disposition |
| --- | --- | --- | --- | --- |
| `core_row_change` | none (stub builder only) | none | 0 | **Drop (CORE)** — CR-1 |
| `core_audit_event` | none real (one swallowed dead call) | none | 0 | **Drop (CORE)** — CR-1 |
| `core_access_log` | none | none | 0 | **Drop (CORE)** — CR-1 (read-audit decision) |
| `core_domain_event` | `modules/core/notify.ts` (1 INSERT) | none | 1,385 | **Drop (CORE)** — CR-2; fold into `core_log` |
| `hlp_ingested_data` | `modules/ingestion/store.ts`, `gmail-poll.ts` | same + `webhooks.ts`, FE `OverviewTab` | live | **Defer to Phase 7** (helper; no sign-off) |

## P0-1 · Every reference

### `core_row_change`
- `src/modules/core/audit.ts` — `buildRowChange()` returns an object; **never inserted**.
- `src/modules/core/actor.ts` — comment only.
- `src/shared/d1-prisma.ts` — model metadata (`CoreRowChange`, `ID_FIELDS`, `DATE_FIELDS`) only; no call site.
- No reader anywhere in `src`, `functions`, or the frontend.

### `core_audit_event`
- `src/modules/core/audit.ts` — comment only.
- `src/worker/routes/work.ts` — `p.coreAuditEvent.create(...)` in the action-complete
  path. The shim maps the model name to a table literally, so this targets
  `"coreAuditEvent"` (camelCase), **which does not exist**; the call throws and is
  swallowed by `catch { /* audit best-effort */ }`. Dead, not a real writer.
- `src/shared/d1-prisma.ts` — model metadata only.
- No genuine writer, no reader. (Remove the dead call when the table drops.)

### `core_access_log`
- Zero code references in `src`, `functions`, or the frontend. `src/shared/d1-prisma.ts` carries only model metadata.

### `core_domain_event`
- `src/modules/core/notify.ts:43` — the **only** writer: `INSERT … 'notification.queued'` beside the `core_notification` insert.
- `src/modules/core/events.ts` — comment/stub (`buildDomainEvent`, no caller).
- No `SELECT` anywhere. The inbox reads `core_notification`, not this table.

### `hlp_ingested_data`
- Writer/reader: `src/modules/ingestion/store.ts` (INSERT, UPDATE, SELECT, stats).
- `src/modules/ingestion/gmail-poll.ts`, `src/worker/routes/webhooks.ts` — comments + flow.
- Frontend: `src/components/integrations/OverviewTab.tsx:119` renders a row count.
- This is the **live ingestion staging table** — Phase 7 target, **not** Phase 0.

## P0-2 · Classification

- **`core_row_change` / `core_audit_event` / `core_access_log`** — *dead*. Nothing
  reads them, so no VIEW is required; the physical tables drop with no reader to
  break. The "before/after" they were designed for now lives in
  `core_log.changes` / `fromValue` / `toValue`.
- **`core_domain_event`** — *single redundant writer*. `notify.ts` writes a
  `notification.queued` row that nothing reads; the durable record is
  `core_notification`. Fold the write into `core_log` (domain `notification`) and
  drop the table. No VIEW needed (no reader).
- **`hlp_ingested_data`** — *live*; keep until Phase 7 rewrites ingestion onto
  `core_log`. Helper layer, no core sign-off when it does go.

## Deletion order (post-sign-off)

1. Land `core_log` notification writes (`domain: 'notification'`, `eventType:
   'notification.queued'`) **first**, so the table is no longer the only record.
2. Drop the physical tables (migration `0234_drop_dead_core_tables.sql`).
3. Remove the stub builders in `modules/core/audit.ts` / `events.ts` and the
   `d1-prisma.ts` model metadata in the same change.

No VIEW is created for any of the four: a VIEW only exists to keep an old
**reader** working, and there is no reader.