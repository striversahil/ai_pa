-- 0201_customer_types_schema.sql
-- Customer master gets MULTI-TYPE clients and per-type additional information.
--
-- A client may fall in several families (Flour Mill + Conveyor Belt).
-- customerTypesJson keeps the whole selection (customerTypeBase stays the
-- primary one for filters/leaderboards). extraJson keeps the typed answers
-- (validated by modules/master-data/customer-schema.ts before every write).
-- The schema itself is Controller-owned: one row per client type.

ALTER TABLE "core_customer" ADD COLUMN "customerTypesJson" TEXT;
ALTER TABLE "core_customer" ADD COLUMN "extraJson" TEXT;

CREATE TABLE IF NOT EXISTS "MasterCustomerTypeSchema" (
  "typeKey" TEXT NOT NULL PRIMARY KEY,
  "label" TEXT NOT NULL,
  "sectionsJson" TEXT NOT NULL DEFAULT '[]',
  "updatedBy" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Existing rows become single-type (never multi) — no backfill of values.
UPDATE "core_customer"
   SET "customerTypesJson" = CASE
         WHEN TRIM(COALESCE("customerTypeBase", '')) <> '' THEN json_array("customerTypeBase")
         ELSE '[]' END
 WHERE "customerTypesJson" IS NULL OR TRIM("customerTypesJson") = '';

-- Starter schema the founder described: client factory details with a
-- repeating machine group. Fully editable from Sales Controller.
INSERT OR IGNORE INTO "MasterCustomerTypeSchema" ("typeKey", "label", "sectionsJson")
VALUES ('Flour Mill', 'Flour Mill', '{"typeKey":"Flour Mill","label":"Flour Mill","sections":[{"key":"client_factory","title":"Client factory details","fields":[{"key":"capacity_per_day","label":"Capacity per day","type":"number","unit":"ton/day","required":false,"help":"Total milling capacity on a full working day."},{"key":"capacity_per_hour","label":"Capacity per hour","type":"number","unit":"ton/hour","required":false},{"key":"machines","label":"Machines","type":"rows","required":false,"help":"One row per machine on the factory floor.","fields":[{"key":"machine_name","label":"Machine name","type":"text","required":true},{"key":"manufacturer","label":"Manufacturer","type":"text","required":false},{"key":"size","label":"Machine size / capacity","type":"text","unit":"mm / m / ft","required":false},{"key":"maintenance","label":"Maintenance schedule","type":"select","required":false,"options":["As needed","Every week","Every month","Every quarter","Once in a year"]},{"key":"year","label":"Year of installation","type":"number","required":false,"min":1900,"max":2100}]}]}]}');
