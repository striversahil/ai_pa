-- 0245_sales_panels_product_line.sql — Sales panel consolidation + Product Line.
--
-- 1. Product CONCLUSION (management-owned). Management marks a product
--    "concluded" in their Product Line panel; from then on the whole product
--    DEFINITION (name/aliases/category/specs/conditions) is read-only to
--    procurement, who must raise a PriceRequest instead. Vendor rates stay
--    editable/deletable by procurement (founder decision 2026-12-16).
-- 2. PriceRequest — procurement's "change this spec" / "add this product" ask,
--    actioned by management in Product Line › Requests.
-- 3. SellingRate — the management-authored final SELLING price per product
--    spec ("Sales Rate"), the price shown to the sales team. Distinct from
--    VendorRate (a vendor quote, never a selling price).
-- 4. RateBatch.kind — the existing paste-trace table also records selling-rate
--    batches ('vendor' | 'selling') so the Sales Rate paste/undo reuses it.
--
-- ADDITIVE ONLY. Tables are re-runnable; the ALTERs run once (repo convention,
-- same as 0240/0241). D1 rolls the file back on a failure.

ALTER TABLE "ProductItem" ADD COLUMN "concluded" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ProductItem" ADD COLUMN "concludedAt" DATETIME;
ALTER TABLE "ProductItem" ADD COLUMN "concludedBy" TEXT NOT NULL DEFAULT '';

ALTER TABLE "RateBatch" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'vendor';

CREATE TABLE IF NOT EXISTS "SellingRate" (
  "id"           TEXT NOT NULL PRIMARY KEY,
  "productId"    TEXT,
  "attrKey"      TEXT NOT NULL DEFAULT '',
  "attrValues"   TEXT,
  "pricePerUnit" REAL,
  "unit"         TEXT NOT NULL DEFAULT '',
  "notes"        TEXT,
  "batchId"      TEXT,
  "source"       TEXT NOT NULL DEFAULT 'manual',
  "active"       INTEGER NOT NULL DEFAULT 1,
  "createdBy"    TEXT NOT NULL DEFAULT '',
  "updatedBy"    TEXT NOT NULL DEFAULT '',
  "createdAt"    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "SellingRate_product_idx" ON "SellingRate"("productId", "attrKey");
CREATE INDEX IF NOT EXISTS "SellingRate_batch_idx" ON "SellingRate"("batchId");

CREATE TABLE IF NOT EXISTS "PriceRequest" (
  "id"           TEXT NOT NULL PRIMARY KEY,
  "kind"         TEXT NOT NULL DEFAULT 'modify_spec',
  "productId"    TEXT,
  "productName"  TEXT NOT NULL DEFAULT '',
  "requestedBy"  TEXT NOT NULL DEFAULT '',
  "note"         TEXT NOT NULL DEFAULT '',
  "payload"      TEXT NOT NULL DEFAULT '{}',
  "status"       TEXT NOT NULL DEFAULT 'open',
  "decidedBy"    TEXT NOT NULL DEFAULT '',
  "decidedAt"    DATETIME,
  "decisionNote" TEXT NOT NULL DEFAULT '',
  "createdAt"    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "PriceRequest_status_idx" ON "PriceRequest"("status", "createdAt");