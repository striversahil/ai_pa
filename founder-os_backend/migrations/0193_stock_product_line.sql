-- 0193_stock_product_line.sql
-- Stock is rebuilt on the Product Line (KYP schema v3) catalogue:
--   * every StockItem is a VARIANT — one ProductItem + validated spec values;
--   * qty lives per location in StockBalance (derived on every movement);
--   * StockItem.onHand / reserved / avgCost are transactional caches so the
--     list can filter and sort at scale (POST /api/stock/recalc rebuilds them);
--   * StockItemSpec is the typed spec index (same idea as VendorRateSpec).
--
-- The 2026-12-01 hardcoded SEFAR book (130 bolting-cloth rows, 4 movements)
-- is preserved verbatim before the reset. Restore:
--   INSERT INTO StockItem SELECT * FROM _backup_stock_item_20261201;
--   INSERT INTO StockMovement SELECT * FROM _backup_stock_movement_20261201;
--   INSERT INTO StockReservation SELECT * FROM _backup_stock_reservation_20261201;

CREATE TABLE IF NOT EXISTS _backup_stock_item_20261201 AS SELECT * FROM StockItem;
CREATE TABLE IF NOT EXISTS _backup_stock_movement_20261201 AS SELECT * FROM StockMovement;
CREATE TABLE IF NOT EXISTS _backup_stock_reservation_20261201 AS SELECT * FROM StockReservation;

DELETE FROM StockReservation;
DELETE FROM StockMovement;
DELETE FROM StockItem;

-- ── Variant identity + KYP specs ────────────────────────────────────────────
ALTER TABLE StockItem ADD COLUMN productItemId TEXT NOT NULL DEFAULT '';
ALTER TABLE StockItem ADD COLUMN productKey TEXT NOT NULL DEFAULT '';
ALTER TABLE StockItem ADD COLUMN attrValues TEXT NOT NULL DEFAULT '{}';
ALTER TABLE StockItem ADD COLUMN specKey TEXT NOT NULL DEFAULT '';
ALTER TABLE StockItem ADD COLUMN specLabel TEXT NOT NULL DEFAULT '';
ALTER TABLE StockItem ADD COLUMN missingSpecs TEXT NOT NULL DEFAULT '[]';
ALTER TABLE StockItem ADD COLUMN notes TEXT NOT NULL DEFAULT '';
-- Transactional balances (rebuilt from movements by /api/stock/recalc).
ALTER TABLE StockItem ADD COLUMN onHand REAL NOT NULL DEFAULT 0;
ALTER TABLE StockItem ADD COLUMN reserved REAL NOT NULL DEFAULT 0;
ALTER TABLE StockItem ADD COLUMN avgCost REAL NOT NULL DEFAULT 0;
ALTER TABLE StockItem ADD COLUMN lastMoveDay TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS ux_StockItem_variant
  ON StockItem(productItemId, specKey) WHERE productItemId <> '';
CREATE INDEX IF NOT EXISTS idx_StockItem_product ON StockItem(productItemId, active);
CREATE INDEX IF NOT EXISTS idx_StockItem_onhand ON StockItem(active, onHand);

CREATE TABLE IF NOT EXISTS StockBalance (
  itemId TEXT NOT NULL,
  locationId TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (itemId, locationId)
);
CREATE INDEX IF NOT EXISTS idx_StockBalance_loc ON StockBalance(locationId);

CREATE TABLE IF NOT EXISTS StockItemSpec (
  itemId TEXT NOT NULL,
  attrKey TEXT NOT NULL,
  valueText TEXT NOT NULL DEFAULT '',
  valueNum REAL,
  updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (itemId, attrKey)
);
CREATE INDEX IF NOT EXISTS idx_StockItemSpec_text ON StockItemSpec(attrKey, valueText);
CREATE INDEX IF NOT EXISTS idx_StockItemSpec_num ON StockItemSpec(attrKey, valueNum);

-- ── Movements: unit snapshot + batch + author id ────────────────────────────
ALTER TABLE StockMovement ADD COLUMN uom TEXT NOT NULL DEFAULT '';
ALTER TABLE StockMovement ADD COLUMN batchNo TEXT NOT NULL DEFAULT '';
ALTER TABLE StockMovement ADD COLUMN createdById TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_StockMovement_kind_day ON StockMovement(kind, day);
CREATE INDEX IF NOT EXISTS idx_StockMovement_status_day ON StockMovement(status, day);

-- ── Locations: human code + kind ───────────────────────────────────────────
ALTER TABLE StockLocation ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE StockLocation ADD COLUMN kind TEXT NOT NULL DEFAULT 'warehouse';
ALTER TABLE StockLocation ADD COLUMN notes TEXT NOT NULL DEFAULT '';
UPDATE StockLocation SET code = name WHERE code = '';
UPDATE StockLocation SET code = 'MAIN', kind = 'warehouse' WHERE id = 'loc-main';
