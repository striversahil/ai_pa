# Core change proposal: retire core_row_change / core_audit_event / core_access_log — 2026-12-14

## Model / field
DROP `core_row_change`, `core_audit_event`, `core_access_log` (all CORE).
Add no core columns. The single history becomes `core_log`.

## Why (business reason)
`core_log` (mig 0218 + envelope 0225) is the one application audit table. The three
legacy tables were declared in the core foundation (0125) but are **never written**
(0 rows) and **never read** — verified in `docs/operations-overhaul/03_RETIREMENT_INVENTORY.md`.
Keeping them invites a second, divergent history. The before/after they were designed
for already lives in `core_log.changes` / `fromValue` / `toValue`.

This is founder decision 2026-12-14 #4: *every CRM change is traced in `core_log`;
external data is logged to `core_log` first.*

## Proposed shape
- No new table. `core_log` remains the audit trail.
- Migration `0234_drop_dead_core_tables.sql`:
  `DROP TABLE IF EXISTS core_row_change; core_audit_event; core_access_log;`
- Remove the dead stubs in `src/modules/core/audit.ts` (`buildRowChange`) and the
  `CoreRowChange` / `CoreAuditEvent` / `CoreAccessLog` metadata in
  `src/shared/d1-prisma.ts`.

## Migration
- **Backfill:** none needed — 0 rows.
- **Dual-write window:** none — no writer exists.
- **Retire plan:** drop in one migration after this CR is signed; no VIEW required
  because there is no reader.

## Audit / permission impact
- **`core_access_log` logged READS, which `core_log` (writes) does not.** Decision
  (P0-7): **adopt coarse `core_log` `access.read` events for sensitive records**
  (debtor invoice, accounts, customer master reveal) rather than lose read-audit.
  `access.read` is declared `planned` in `shared/audit-catalog.ts`; its write path
  lands with the console's "reveal masked value" action (Phase 3). Until then, no
  read-audit is produced because the table is empty anyway.
- Actor stamping: unchanged — `core_log` already refuses to invent an actor.

## Reviewer decision
<!-- APPROVED / REJECTED + signature + date. On approval the founder re-signs the core lock. -->
PENDING — founder signature required. Agent has NOT edited any locked core file or run `core-guard --sign`.