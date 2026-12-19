-- 0264_hr_utility.sql — HR Utility tab: contact directory + daily cleaning checklist.
--
-- Contact rows are a simple address book (name / purpose / phone). Cleaning
-- tasks recur every day; each tick is one HumanResourcesCleaningCheck row keyed
-- by (taskId, date) so today's checklist starts fresh every morning while past
-- days stay readable.

CREATE TABLE IF NOT EXISTS "HumanResourcesUtilityContact" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL DEFAULT '',
  "order" INTEGER NOT NULL DEFAULT 0,
  "deleted" BOOLEAN NOT NULL DEFAULT 0,
  "createdBy" TEXT,
  "updatedBy" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
  "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS "HumanResourcesUtilityContact_deleted_order_idx"
  ON "HumanResourcesUtilityContact"("deleted", "order");

CREATE TABLE IF NOT EXISTS "HumanResourcesCleaningTask" (
  "id" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "order" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT 1,
  "deleted" BOOLEAN NOT NULL DEFAULT 0,
  "createdBy" TEXT,
  "updatedBy" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
  "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS "HumanResourcesCleaningTask_deleted_order_idx"
  ON "HumanResourcesCleaningTask"("deleted", "order");

CREATE TABLE IF NOT EXISTS "HumanResourcesCleaningCheck" (
  "id" TEXT PRIMARY KEY,
  "taskId" TEXT NOT NULL REFERENCES "HumanResourcesCleaningTask"("id") ON DELETE CASCADE,
  "date" TEXT NOT NULL,
  "done" BOOLEAN NOT NULL DEFAULT 0,
  "markedBy" TEXT,
  "markedAt" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
  "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "HumanResourcesCleaningCheck_taskId_date_key"
  ON "HumanResourcesCleaningCheck"("taskId", "date");
CREATE INDEX IF NOT EXISTS "HumanResourcesCleaningCheck_date_idx"
  ON "HumanResourcesCleaningCheck"("date");
