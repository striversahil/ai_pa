-- 0226 — Field Logger pairing: device codes, paired phones, city postings.
--
-- Field staff pair a phone like attendance (6-digit numeric code, single-use,
-- 10 minutes, max 2 phones) but the console lives in the Sales Dashboard, not
-- HR: a sales head (or the team lead covering the region) pairs the staffer
-- AND posts them to one region + city. The posting scopes which Customer
-- Master rows the phone may see; drafts/visits come in later migrations.
--
-- Device tokens are namespaced `fl_` so an attendance token (`fc_`) can never
-- authenticate as a field phone and vice versa. Only hashes are stored.
CREATE TABLE IF NOT EXISTS "FieldPairingCode" (
  id        TEXT PRIMARY KEY,
  memberId  TEXT NOT NULL,
  codeHash  TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  usedAt    TEXT,
  deviceId  TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldPairingCode_codeHash_key" ON "FieldPairingCode" (codeHash);
CREATE INDEX IF NOT EXISTS "FieldPairingCode_member_idx" ON "FieldPairingCode" (memberId, createdAt);

CREATE TABLE IF NOT EXISTS "FieldDevice" (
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
CREATE UNIQUE INDEX IF NOT EXISTS "FieldDevice_tokenHash_key" ON "FieldDevice" (tokenHash);
CREATE INDEX IF NOT EXISTS "FieldDevice_member_idx" ON "FieldDevice" (memberId, revokedAt);

-- One posting per field staffer: region (R1–R4) + city (district/City).
CREATE TABLE IF NOT EXISTS "FieldStaffPosting" (
  id         TEXT PRIMARY KEY,
  memberId   TEXT NOT NULL,
  region     TEXT NOT NULL,
  city       TEXT NOT NULL,
  assignedBy TEXT,
  assignedAt TEXT NOT NULL,
  createdAt  TEXT NOT NULL,
  updatedAt  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldStaffPosting_member_key" ON "FieldStaffPosting" (memberId);
CREATE INDEX IF NOT EXISTS "FieldStaffPosting_region_idx" ON "FieldStaffPosting" (region, city);
