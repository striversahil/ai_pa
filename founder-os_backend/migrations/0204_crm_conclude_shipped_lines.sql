-- 0204 - conclude lines whose shipped quantity already covers the line.
--
-- `dispatchState` is set to 'dispatched' only by a dispatch that ships the whole
-- remaining amount. A line whose qty was later amended DOWN to (or below) what
-- had already gone out - SO-11633 (500 amended to 360, 360 dispatched) and
-- SO-11407 (15 amended to 7, 7 dispatched) - kept `dispatchState='scheduled'`
-- while nothing was left to dispatch, so the order lifecycle stayed `scheduled`
-- too and the floor offered a zero-unit dispatch that could never conclude the
-- order ('unable to dispatch SO-11633', 2026-12-03).
--
-- The state a dispatch of that remainder WOULD have written is the truth: the
-- QUANTITY decides. This migration settles such lines (`dispatched` + the
-- `dispatchedAt` they already had - NULL is never invented), derives the order
-- lifecycle the same way `deriveLifecycle` does (shipped + outstanding 0 ->
-- `dispatched`) and appends one `dispatch` audit row per repaired line
-- (`Line concluded by repair 0204`) so history shows a conclusion no invoice
-- covers instead of a silent flip. Cancelled/void/local-cancelled orders are
-- never re-derived: cancelled is terminal.
--
-- Mirrors the shipped branch of `deriveLifecycle` (BE `scheduling-parts/pure.ts
-- <-> FE `crm/lifecycle.ts`); idempotent, safe to re-run.
CREATE TABLE IF NOT EXISTS _crm_conclude_lines_0204 (
 id TEXT PRIMARY KEY,
 soId TEXT NOT NULL,
 soNumber TEXT NOT NULL,
 qty REAL
);

INSERT OR IGNORE INTO _crm_conclude_lines_0204 (id, soId, soNumber, qty)
SELECT l.id, l.soId, o.soNumber, l.dispatchedQty
FROM CrmSoItem l
JOIN CrmSalesOrder o ON o.id = l.soId
WHERE l.removedAt IS NULL
 AND l.dispatchState = 'scheduled'
 AND l.dispatchedQty > 0
 AND l.dispatchedQty >= COALESCE(l.amendedQty, l.qty) - 0.000001;

UPDATE CrmSoItem
SET dispatchState = 'dispatched',
 dispatchedAt = COALESCE(dispatchedAt, updatedAt),
 updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT id FROM _crm_conclude_lines_0204);

UPDATE core_so_line
SET dispatchState = 'dispatched',
 dispatchedAt = COALESCE(dispatchedAt, updatedAt),
 updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT id FROM _crm_conclude_lines_0204);

-- Orders whose live lines ALL settle read `dispatched` (shipped + outstanding 0).
-- Collected independently of the line fix so a second run still heals an order
-- whose items were already flipped. Cancelled is terminal and excluded.
CREATE TABLE IF NOT EXISTS _crm_conclude_orders_0204 (id TEXT PRIMARY KEY);

INSERT OR IGNORE INTO _crm_conclude_orders_0204 (id)
SELECT o.id FROM CrmSalesOrder o
WHERE o.sourceState = 'active'
 AND o.localCancelledAt IS NULL
 AND lower(o.status) NOT IN ('cancelled', 'void')
 AND lower(o.orderStatus) NOT IN ('cancelled', 'void')
 AND o.lifecycle <> 'dispatched'
 AND EXISTS (
  SELECT 1 FROM CrmSoItem s
  WHERE s.soId = o.id AND s.removedAt IS NULL AND s.dispatchedQty > 0.000001
 )
 AND NOT EXISTS (
  SELECT 1 FROM CrmSoItem l
  WHERE l.soId = o.id AND l.removedAt IS NULL
   AND l.dispatchedQty < COALESCE(l.amendedQty, l.qty) - 0.000001
 );

UPDATE CrmSalesOrder
SET lifecycle = 'dispatched', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT id FROM _crm_conclude_orders_0204);

UPDATE core_sales_order
SET lifecycle = 'dispatched', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT id FROM _crm_conclude_orders_0204);

INSERT INTO CrmScheduleEvent (id, soId, soNumber, itemId, kind, fromDate, toDate, reason, actor, qty, day, createdAt)
SELECT 'close-' || m.id, m.soId, m.soNumber, m.id, 'dispatch', NULL, NULL,
 'Line concluded by repair 0204: ' || CAST(m.qty AS INTEGER) || ' shipped against the amended quantity - nothing left to dispatch.',
 'Repair 0204', m.qty, substr(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1, 10),
 strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM _crm_conclude_lines_0204 m
WHERE NOT EXISTS (SELECT 1 FROM CrmScheduleEvent e WHERE e.id = 'close-' || m.id);

DROP TABLE _crm_conclude_lines_0204;
DROP TABLE _crm_conclude_orders_0204;
