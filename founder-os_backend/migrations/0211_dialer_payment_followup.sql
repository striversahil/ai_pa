-- Auto Dialer: payment follow-up window (2026-12-08)
-- The server switches an agent's queue from pushed leads to their region's
-- overdue debtors during the configured IST window; a phone needs no update.

ALTER TABLE "DialerQueue" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'lead';
ALTER TABLE "DeviceCall" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'lead';

CREATE INDEX IF NOT EXISTS idx_dialer_queue_purpose ON DialerQueue(telecallerId, purpose, status, dueAt);
CREATE INDEX IF NOT EXISTS idx_device_call_purpose ON DeviceCall(day, purpose);

-- One materialization per agent per day (the queue pull runs every minute).
CREATE TABLE IF NOT EXISTS DialerPaymentRun (
  telecallerId TEXT NOT NULL,
  day          TEXT NOT NULL,
  region       TEXT NOT NULL DEFAULT '',
  queued       INTEGER NOT NULL DEFAULT 0,
  createdAt    TEXT NOT NULL,
  PRIMARY KEY (telecallerId, day)
);