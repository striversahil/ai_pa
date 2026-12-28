-- 0283_hr_leave_types.sql — HR Controller owns the leave types.
--
-- Before this migration leave types were a fixed list in code
-- (casual|sick|earned|unpaid|other). HR can now add, rename, archive and
-- reorder leave types from Controller; Policy allowances, HR leave records and
-- employee applications all read this table. `code` is the stable key stored
-- on HumanResourcesLeave.leaveType and in the policy JSON — a rename changes
-- only `name`. Existing rows keep working because the five legacy codes are
-- seeded with the exact same codes.
CREATE TABLE IF NOT EXISTS "HumanResourcesLeaveType" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL UNIQUE,
  "paidDefault" INTEGER NOT NULL DEFAULT 1,
  "active" INTEGER NOT NULL DEFAULT 1,
  "order" INTEGER NOT NULL DEFAULT 0,
  "createdBy" TEXT,
  "updatedBy" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
  "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "HumanResourcesLeaveType_code_key"
  ON "HumanResourcesLeaveType"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "HumanResourcesLeaveType_nameKey_key"
  ON "HumanResourcesLeaveType"("nameKey");
CREATE INDEX IF NOT EXISTS "HumanResourcesLeaveType_active_order_idx"
  ON "HumanResourcesLeaveType"("active", "order");

INSERT OR IGNORE INTO "HumanResourcesLeaveType"
  ("id", "code", "name", "nameKey", "paidDefault", "active", "order")
VALUES
  ('hr-leave-type-casual', 'casual', 'Casual', 'casual', 1, 1, 1),
  ('hr-leave-type-sick', 'sick', 'Sick', 'sick', 1, 1, 2),
  ('hr-leave-type-earned', 'earned', 'Earned', 'earned', 1, 1, 3),
  ('hr-leave-type-unpaid', 'unpaid', 'Unpaid', 'unpaid', 0, 1, 4),
  ('hr-leave-type-other', 'other', 'Other', 'other', 1, 1, 5);
