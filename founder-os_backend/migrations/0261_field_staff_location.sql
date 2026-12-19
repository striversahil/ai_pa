-- 0261 — latest paired-phone location per field staffer.
--
-- The phone shares foreground GPS while the Field Logger app is open; the
-- dashboard maps the latest fix and "next best visit" uses it as the road
-- routing origin. Only the latest point is kept (one row per memberId).
CREATE TABLE IF NOT EXISTS "FieldStaffLocation" (
  memberId   TEXT PRIMARY KEY,
  lat        REAL NOT NULL,
  lon        REAL NOT NULL,
  accuracy   REAL NOT NULL DEFAULT 0,
  capturedAt TEXT NOT NULL,
  updatedAt  TEXT NOT NULL,
  deviceId   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS "FieldStaffLocation_updated_idx" ON "FieldStaffLocation" (updatedAt);
