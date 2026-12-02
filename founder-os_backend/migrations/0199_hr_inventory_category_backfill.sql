-- 0199 — finish the 0198 categorization pass.
-- 0198 minted a category per distinct free-text label, so live items ended up
-- in "Kitchen" and "Stationary" while the seeded "Pantry" / "Stationery" rows
-- stayed empty. Fold those labels onto the seeded rows (re-pointing every
-- item), then pin only the categories that actually hold stock so the board
-- opens on the founder's real split instead of eight mostly-empty columns.

UPDATE "HumanResourcesInventoryItem"
SET "categoryId" = 'hrinccat-pantry', "category" = 'Pantry'
WHERE "categoryId" IN (SELECT id FROM "HumanResourcesInventoryCategory" WHERE "nameKey" = 'kitchen');

UPDATE "HumanResourcesInventoryItem"
SET "categoryId" = 'hrinccat-other', "category" = 'Other'
WHERE "categoryId" IN (SELECT id FROM "HumanResourcesInventoryCategory" WHERE "nameKey" = 'kitchen supplies');

UPDATE "HumanResourcesInventoryItem"
SET "categoryId" = 'hrinccat-stationery', "category" = 'Stationery'
WHERE "categoryId" IN (SELECT id FROM "HumanResourcesInventoryCategory" WHERE "nameKey" = 'stationary');

-- Keep the display copy in step with the merge (renames and moves rewrite it too).
UPDATE "HumanResourcesInventoryItem" SET "category" = 'Pantry'
WHERE "categoryId" = 'hrinccat-pantry' AND "category" <> 'Pantry';
UPDATE "HumanResourcesInventoryItem" SET "category" = 'Stationery'
WHERE "categoryId" = 'hrinccat-stationery' AND "category" <> 'Stationery';

DELETE FROM "HumanResourcesInventoryCategory"
WHERE "nameKey" IN ('kitchen', 'kitchen supplies', 'stationary')
  AND NOT EXISTS (
    SELECT 1 FROM "HumanResourcesInventoryItem" i
    WHERE i."categoryId" = "HumanResourcesInventoryCategory"."id"
  );

-- Board opens with the populated split; empty seeded columns stay available but unpinned.
UPDATE "HumanResourcesInventoryCategory" SET "isBoard" = 1
WHERE "id" IN ('hrinccat-pantry', 'hrinccat-stationery');
UPDATE "HumanResourcesInventoryCategory" SET "isBoard" = 0
WHERE "id" IN ('hrinccat-cleaning', 'hrinccat-office-supplies')
  AND NOT EXISTS (
    SELECT 1 FROM "HumanResourcesInventoryItem" i
    WHERE i."categoryId" = "HumanResourcesInventoryCategory"."id"
  );
