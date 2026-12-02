-- 0198_hr_inventory_categories.sql
-- HR inventory gets its own category board. Expenses stop asking for a
-- category (the founder only wants bifurcation on stock), so the old
-- expense-category rows stay as history and the stock-flavoured ones are
-- bridged so a stock-in expense can still land on a category.

CREATE TABLE IF NOT EXISTS "HumanResourcesInventoryCategory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL,
  "order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  "isBoard" INTEGER NOT NULL DEFAULT 0,
  "createdBy" TEXT,
  "updatedBy" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "HumanResourcesInventoryCategory_nameKey_key" ON "HumanResourcesInventoryCategory"("nameKey");
CREATE INDEX IF NOT EXISTS "HumanResourcesInventoryCategory_active_order_idx" ON "HumanResourcesInventoryCategory"("active", "order");

ALTER TABLE "HumanResourcesInventoryItem" ADD COLUMN "categoryId" TEXT;
CREATE INDEX IF NOT EXISTS "HumanResourcesInventoryItem_categoryId_idx" ON "HumanResourcesInventoryItem"("deleted", "categoryId", "order");
ALTER TABLE "HumanResourcesExpenseCategory" ADD COLUMN "inventoryCategoryId" TEXT;

INSERT OR IGNORE INTO "HumanResourcesInventoryCategory" ("id","name","nameKey","order","active","isBoard") VALUES
  ('hrinccat-pantry','Pantry','pantry',10,1,1),
  ('hrinccat-cleaning','Cleaning','cleaning',20,1,1),
  ('hrinccat-stationery','Stationery','stationery',30,1,1),
  ('hrinccat-office-supplies','Office supplies','office supplies',40,1,1),
  ('hrinccat-electrical','Electrical','electrical',50,1,0),
  ('hrinccat-furniture','Furniture','furniture',60,1,0),
  ('hrinccat-safety','Safety','safety',70,1,0),
  ('hrinccat-other','Other','other',80,1,0);

-- Bridge same-named expense categories, then the three stock styles whose
-- expense wording differs from the inventory wording.
UPDATE "HumanResourcesExpenseCategory" SET "inventoryCategoryId" = (
  SELECT ic."id" FROM "HumanResourcesInventoryCategory" ic
  WHERE ic."nameKey" = "HumanResourcesExpenseCategory"."nameKey"
) WHERE "inventoryCategoryId" IS NULL;
UPDATE "HumanResourcesExpenseCategory" SET "inventoryCategoryId" = 'hrinccat-cleaning'
  WHERE "inventoryCategoryId" IS NULL AND "nameKey" = 'housekeeping';
UPDATE "HumanResourcesExpenseCategory" SET "inventoryCategoryId" = 'hrinccat-stationery'
  WHERE "inventoryCategoryId" IS NULL AND "nameKey" = 'printing';
UPDATE "HumanResourcesExpenseCategory" SET "inventoryCategoryId" = 'hrinccat-pantry'
  WHERE "inventoryCategoryId" IS NULL AND "nameKey" = 'food';

-- Re-home the existing free-text item categories: exact name first, then the
-- expense bridge ("Housekeeping" -> Cleaning), then mint whatever is left.
UPDATE "HumanResourcesInventoryItem" SET "categoryId" = (
  SELECT ic."id" FROM "HumanResourcesInventoryCategory" ic
  WHERE ic."nameKey" = lower(trim("HumanResourcesInventoryItem"."category")) LIMIT 1
) WHERE "categoryId" IS NULL AND "category" IS NOT NULL AND trim("category") <> '';

UPDATE "HumanResourcesInventoryItem" SET "categoryId" = (
  SELECT ec."inventoryCategoryId" FROM "HumanResourcesExpenseCategory" ec
  WHERE ec."nameKey" = lower(trim("HumanResourcesInventoryItem"."category"))
    AND ec."inventoryCategoryId" IS NOT NULL LIMIT 1
) WHERE "categoryId" IS NULL AND "category" IS NOT NULL AND trim("category") <> '';

INSERT OR IGNORE INTO "HumanResourcesInventoryCategory" ("id","name","nameKey","order","active","isBoard")
SELECT 'hrinccat-' || lower(hex(randomblob(6))), min(trim("category")), lower(trim("category")), 100, 1, 0
FROM "HumanResourcesInventoryItem"
WHERE "deleted" = 0 AND "categoryId" IS NULL AND "category" IS NOT NULL AND trim("category") <> ''
GROUP BY lower(trim("category"));

UPDATE "HumanResourcesInventoryItem" SET "categoryId" = (
  SELECT ic."id" FROM "HumanResourcesInventoryCategory" ic
  WHERE ic."nameKey" = lower(trim("HumanResourcesInventoryItem"."category")) LIMIT 1
) WHERE "categoryId" IS NULL AND "category" IS NOT NULL AND trim("category") <> '';

-- An uncategorised item joins the seeded Other board, never a phantom column.
UPDATE "HumanResourcesInventoryItem" SET "categoryId" = 'hrinccat-other' WHERE "categoryId" IS NULL;
UPDATE "HumanResourcesInventoryItem" SET "category" = (
  SELECT ic."name" FROM "HumanResourcesInventoryCategory" ic WHERE ic."id" = "HumanResourcesInventoryItem"."categoryId"
) WHERE "categoryId" IS NOT NULL;
