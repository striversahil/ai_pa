// hr-inventory-categories.test.mjs — Guard: HR inventory is split by category.
//
// Founder rule (2026-12-02): "inside HR inventory I want category-based
// horizontally split inventory ... the user should be able to add or remove
// a category as per his choice ... the top KPI should change according to the
// category view we have selected". So: the categories are a Controller list
// of their own, a category is never deleted out from under its items, and the
// summary and every category tab read ONE roll-up helper.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/lookups-parse.ts"))).href);
const summary = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/inventory-summary.ts"))).href);

const lookups = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/lookups.ts"), "utf8");
const inventory = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/inventory.ts"), "utf8");
const route = readFileSync(join(BACKEND_DIR, "src/worker/routes/human-resources-controller.ts"), "utf8");
const migration = readFileSync(join(BACKEND_DIR, "migrations/0198_hr_inventory_categories.sql"), "utf8");
const backfill = readFileSync(join(BACKEND_DIR, "migrations/0199_hr_inventory_category_backfill.sql"), "utf8");

const feApi = readFileSync(join(FRONTEND_SRC, "hr/api.ts"), "utf8");
const feTab = readFileSync(join(FRONTEND_SRC, "components/human-resources/InventoryTab.tsx"), "utf8");
const feBadge = readFileSync(join(FRONTEND_SRC, "components/human-resources/StockBadge.tsx"), "utf8");
const feManage = readFileSync(join(FRONTEND_SRC, "components/human-resources/InventoryCategoriesModal.tsx"), "utf8");
const feMirror = readFileSync(join(FRONTEND_SRC, "hr/inventory.ts"), "utf8");

describe("hr inventory categories", () => {
  it("is a lookup kind the controller can add, rename and remove", () => {
    assert.ok(be.LOOKUP_KINDS.includes("inventory-categories"));
    assert.match(lookups, /"inventory-categories": \(\) => \(prisma as any\)\.humanResourcesInventoryCategory/);
  });

  it("refuses to delete a category that still holds items", () => {
    assert.deepEqual(be.lookupDeletionPlan("inventory-categories", 0), { archival: false });
    assert.throws(
      () => be.lookupDeletionPlan("inventory-categories", 3),
      (err) => err.status === 409 && /3 inventory items are filed under this category/.test(err.message),
    );
    assert.throws(
      () => be.lookupDeletionPlan("inventory-categories", 1),
      (err) => err.status === 409 && /1 inventory item is filed/.test(err.message),
    );
  });

  it("re-homes items before the row goes away", () => {
    assert.match(lookups, /deleteInventoryCategory/);
    assert.match(lookups, /moveItemsBeforeDelete|updateMany/);
    assert.match(lookups, /pick a different category to move these items to/);
    assert.match(route, /moveTo/);
    assert.match(feApi, /removeInventoryCategory/);
    assert.match(feManage, /Move items to…/);
  });

  it("carries the categories on the inventory snapshot, never a second request", () => {
    assert.match(inventory, /categories: categories\.map/);
    assert.match(inventory, /isBoard: !!row\.isBoard/);
    assert.match(inventory, /categoryId: item\.categoryId \? String\(item\.categoryId\) : null/);
    assert.match(feTab, /snapshot\.categories/);
  });

  it("KPI strip and category columns share one roll-up", () => {
    const rows = [
      { stockValue: 100.5, lowStock: false, outOfStock: false, movementCount: 2 },
      { stockValue: 50, lowStock: true, outOfStock: false, movementCount: 1 },
      { stockValue: 0, lowStock: false, outOfStock: true, movementCount: 3 },
    ];
    assert.deepEqual(summary.inventorySummary(rows), {
      itemCount: 3, lowStockCount: 1, outOfStockCount: 1, movementCount: 6, stockValue: 150.5,
    });
    assert.deepEqual(summary.inventorySummary([]), {
      itemCount: 0, lowStockCount: 0, outOfStockCount: 0, movementCount: 0, stockValue: 0,
    });
    assert.match(inventory, /summary: inventorySummary\(list\)/);
    assert.match(feTab, /inventorySummary\(scoped\)/);
    assert.match(feMirror, /mirror: founder-os_backend\/src\/automations\/human-resources\/inventory-summary\.ts/);
  });

  it("the split is one horizontal tab strip, never a card board", () => {
    // Founder rule (2026-12-02 follow-up): categories are filter tabs only -
    // no summary slab, no big per-category panels.
    assert.match(feTab, /TabStrip/);
    assert.match(feTab, /overflow-x-auto/);
    assert.match(feTab, /const tabs = useMemo/);
    assert.match(feTab, /const scoped = useMemo/);
    assert.doesNotMatch(feTab, /InventoryBoard/);
    assert.match(feBadge, /stockTone/);
  });

  it("expenses no longer ask for a category", () => {
    const feForm = readFileSync(join(FRONTEND_SRC, "components/human-resources/ExpenseFormModal.tsx"), "utf8");
    assert.doesNotMatch(feForm, /categoryId/);
    assert.doesNotMatch(feTab, /expenseCategory/);
    const beIo = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/service-parts/io.ts"), "utf8");
    assert.doesNotMatch(beIo, /throw new HrError\('Pick an expense category from the Controller list'\)/);
  });

  it("the backfill folds legacy free-text labels onto the seeded rows", () => {
    assert.match(backfill, /"nameKey" = 'kitchen'/);
    assert.match(backfill, /"nameKey" = 'stationary'/);
    assert.match(backfill, /SET "categoryId" = 'hrinccat-pantry'/);
    assert.match(backfill, /SET "categoryId" = 'hrinccat-stationery'/);
    assert.match(backfill, /DELETE FROM "HumanResourcesInventoryCategory"/);
  });

  it("migration seeds the board and bridges the old expense categories", () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS "HumanResourcesInventoryCategory"/);
    assert.match(migration, /hrinccat-pantry/);
    assert.match(migration, /ALTER TABLE "HumanResourcesInventoryItem" ADD COLUMN "categoryId"/);
    assert.match(migration, /inventoryCategoryId/);
  });
});
