-- 0224 — Attendance scanner: office site, QR, device pairing, punch evidence.
--
-- The standalone attendance app is retired: HR generates a 6-digit pairing code
-- inside HR → Attendance, the employee's phone (same Pages app) redeems it for a
-- device token and can then check in/out by scanning the office QR *and* proving
-- a high-accuracy GPS fix inside the geofence. Both proofs are required.
--
-- HumanResourcesAttendance stays the single attendance record (status/in/out/
-- notes, HR-editable). AttendancePunch is the EVIDENCE behind it and is never
-- cleared by an HR save: a punch fills a blank time, it never overwrites a time
-- HR typed by hand.
CREATE TABLE IF NOT EXISTS "AttendanceSite" (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL DEFAULT 'Office',
  latitude     REAL NOT NULL,
  longitude    REAL NOT NULL,
  radiusM      INTEGER NOT NULL DEFAULT 150,
  maxAccuracyM INTEGER NOT NULL DEFAULT 60,
  active       INTEGER NOT NULL DEFAULT 1,
  createdBy    TEXT,
  updatedBy    TEXT,
  createdAt    TEXT NOT NULL,
  updatedAt    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "AttendanceQr" (
  id        TEXT PRIMARY KEY,
  siteId    TEXT NOT NULL,
  token     TEXT NOT NULL,
  active    INTEGER NOT NULL DEFAULT 1,
  createdBy TEXT,
  createdAt TEXT NOT NULL,
  rotatedAt TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS "AttendanceQr_token_key" ON "AttendanceQr" (token);
CREATE INDEX IF NOT EXISTS "AttendanceQr_site_active_idx" ON "AttendanceQr" (siteId, active);

CREATE TABLE IF NOT EXISTS "AttendancePairingCode" (
  id        TEXT PRIMARY KEY,
  memberId  TEXT NOT NULL,
  codeHash  TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  usedAt    TEXT,
  deviceId  TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AttendancePairingCode_codeHash_key" ON "AttendancePairingCode" (codeHash);
CREATE INDEX IF NOT EXISTS "AttendancePairingCode_member_idx" ON "AttendancePairingCode" (memberId, createdAt);

CREATE TABLE IF NOT EXISTS "AttendanceDevice" (
  id         TEXT PRIMARY KEY,
  memberId   TEXT NOT NULL,
  tokenHash  TEXT NOT NULL,
  label      TEXT,
  platform   TEXT,
  pairedBy   TEXT,
  createdAt  TEXT NOT NULL,
  lastSeenAt TEXT,
  revokedAt  TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS "AttendanceDevice_tokenHash_key" ON "AttendanceDevice" (tokenHash);
CREATE INDEX IF NOT EXISTS "AttendanceDevice_member_idx" ON "AttendanceDevice" (memberId, revokedAt);

CREATE TABLE IF NOT EXISTS "AttendancePunch" (
  id         TEXT PRIMARY KEY,
  punchId    TEXT NOT NULL,
  memberId   TEXT NOT NULL,
  date       TEXT NOT NULL,
  kind       TEXT NOT NULL,
  latitude   REAL NOT NULL,
  longitude  REAL NOT NULL,
  accuracyM  REAL NOT NULL,
  distanceM  REAL NOT NULL,
  capturedAt TEXT NOT NULL,
  qrId       TEXT,
  siteId     TEXT,
  deviceId   TEXT,
  createdAt  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AttendancePunch_punchId_key" ON "AttendancePunch" (punchId);
CREATE UNIQUE INDEX IF NOT EXISTS "AttendancePunch_member_date_kind_key" ON "AttendancePunch" (memberId, date, kind);
CREATE INDEX IF NOT EXISTS "AttendancePunch_date_idx" ON "AttendancePunch" (date, memberId);

-- Outbox + consumer dedupe for the shared `crm` queue. The producer sends
-- immediately and retries from the every-minute cron flush; the consumer
-- records each eventId so a queue redelivery can never write twice.
CREATE TABLE IF NOT EXISTS "AttendanceQueueOutbox" (
  eventId       TEXT PRIMARY KEY,
  type          TEXT NOT NULL,
  payload       TEXT NOT NULL,
  createdAt     TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  lastAttemptAt TEXT,
  sentAt        TEXT
);
CREATE INDEX IF NOT EXISTS "AttendanceQueueOutbox_pending_idx" ON "AttendanceQueueOutbox" (sentAt, createdAt);

CREATE TABLE IF NOT EXISTS "AttendanceQueueEvent" (
  eventId    TEXT PRIMARY KEY,
  type       TEXT NOT NULL,
  source     TEXT NOT NULL,
  receivedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "AttendanceQueueEvent_received_idx" ON "AttendanceQueueEvent" (receivedAt);
