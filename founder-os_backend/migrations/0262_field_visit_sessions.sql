-- 0262_field_visit_sessions.sql — client check-in / check-out ledger.
--
-- A field visit is now a gated session: check in at the client (GPS point
-- required) → file the visit report while checked in → check out to close it.
-- The phone generates the session id so offline replay is idempotent. The
-- check-in/out points are also copied into the visit draft as collected data.

CREATE TABLE IF NOT EXISTS "FieldVisitSession" (
  "id" TEXT PRIMARY KEY,
  "memberId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL DEFAULT '',
  "region" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "clientId" TEXT NOT NULL DEFAULT '',
  "clientName" TEXT NOT NULL,
  "clientType" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'active'
    CHECK ("status" IN ('active', 'completed', 'cancelled')),
  "checkinAt" TEXT NOT NULL,
  "checkinReceivedAt" TEXT NOT NULL,
  "checkinLat" REAL NOT NULL,
  "checkinLon" REAL NOT NULL,
  "checkinAccuracy" REAL NOT NULL DEFAULT 0,
  "checkoutAt" TEXT NOT NULL DEFAULT '',
  "checkoutReceivedAt" TEXT NOT NULL DEFAULT '',
  "checkoutLat" REAL,
  "checkoutLon" REAL,
  "checkoutAccuracy" REAL,
  "checkoutGps" TEXT NOT NULL DEFAULT '',
  "visitId" TEXT NOT NULL DEFAULT '',
  "visitFiledAt" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "ix_FieldVisitSession_member"
  ON "FieldVisitSession" ("memberId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "ix_FieldVisitSession_region"
  ON "FieldVisitSession" ("region", "createdAt" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "ux_FieldVisitSession_active_member"
  ON "FieldVisitSession" ("memberId") WHERE "status" = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS "ux_FieldVisitSession_visit"
  ON "FieldVisitSession" ("visitId") WHERE "visitId" <> '';
