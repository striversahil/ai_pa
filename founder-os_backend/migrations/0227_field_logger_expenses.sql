-- 0227 — Field Logger daily expenses + R2 receipts.
--
-- One report per staffer per day (UNIQUE member + day): the phone submits, a
-- re-submit of the same day updates the pending row, and a settled report
-- (approved/rejected) is never rewritten. Money is paise integers, totaled
-- on the server — the phone's total is display-only. Region/city are
-- snapshotted at submit so a later re-posting never moves history.
CREATE TABLE IF NOT EXISTS "FieldExpenseReport" (
  id             TEXT PRIMARY KEY,
  memberId       TEXT NOT NULL,
  day            TEXT NOT NULL,
  region         TEXT NOT NULL,
  city           TEXT NOT NULL,
  fromPlace      TEXT NOT NULL,
  toPlace        TEXT NOT NULL,
  dealerName     TEXT NOT NULL,
  localPaise     INTEGER NOT NULL DEFAULT 0,
  stationPaise   INTEGER NOT NULL DEFAULT 0,
  hotelPaise     INTEGER NOT NULL DEFAULT 0,
  mealPaise      INTEGER NOT NULL DEFAULT 0,
  totalPaise     INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'pending',
  submittedBy    TEXT,
  submittedAt    TEXT NOT NULL,
  reviewedBy     TEXT,
  reviewedByName TEXT,
  reviewedAt     TEXT,
  reviewNote     TEXT,
  createdAt      TEXT NOT NULL,
  updatedAt      TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldExpenseReport_member_day_key" ON "FieldExpenseReport" (memberId, day);
CREATE INDEX IF NOT EXISTS "FieldExpenseReport_region_idx" ON "FieldExpenseReport" (region, day);

-- Receipt bytes live in R2 (FIELD_RECEIPTS); D1 keeps the metadata. A receipt
-- is never deleted by an edit — history stays auditable.
CREATE TABLE IF NOT EXISTS "FieldExpenseReceipt" (
  id         TEXT PRIMARY KEY,
  expenseId  TEXT NOT NULL,
  r2Key      TEXT NOT NULL,
  name       TEXT NOT NULL,
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL DEFAULT 0,
  uploadedBy TEXT,
  createdAt  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldExpenseReceipt_r2key_key" ON "FieldExpenseReceipt" (r2Key);
CREATE INDEX IF NOT EXISTS "FieldExpenseReceipt_expense_idx" ON "FieldExpenseReceipt" (expenseId);
