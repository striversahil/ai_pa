-- 0216 — Dialer campaigns (2026-12-08).
-- A campaign is a timed, repeating calling plan (Lead Generation / Payment
-- Follow up / Estimate Follow up) for one region's agents. During its IST
-- window the phones dial only rows whose DialerQueue.campaignId names it;
-- '' = the manual-push queue. Replaces the Controller payment window
-- (DialerPaymentRun stays as history, nothing reads it any more).
CREATE TABLE IF NOT EXISTS DialerCampaign (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  region TEXT NOT NULL,
  agentsJson TEXT NOT NULL DEFAULT '[]',
  clientTypesJson TEXT NOT NULL DEFAULT '[]',
  strategy TEXT NOT NULL DEFAULT 'route',
  dailyQuota INTEGER NOT NULL DEFAULT 0,
  maxDisconnects INTEGER NOT NULL DEFAULT 3,
  windowStart TEXT NOT NULL,
  windowEnd TEXT NOT NULL,
  repeatKind TEXT NOT NULL DEFAULT 'daily',
  repeatEvery INTEGER NOT NULL DEFAULT 1,
  weekdaysJson TEXT NOT NULL DEFAULT '[]',
  startDate TEXT NOT NULL,
  endDate TEXT,
  cycle INTEGER NOT NULL DEFAULT 1,
  createdBy TEXT NOT NULL DEFAULT '',
  createdByName TEXT NOT NULL DEFAULT '',
  updatedByName TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_DialerCampaign_status ON DialerCampaign(status);

CREATE TABLE IF NOT EXISTS DialerCampaignRun (
  campaignId TEXT NOT NULL,
  day TEXT NOT NULL,
  cycle INTEGER NOT NULL DEFAULT 1,
  queued INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  PRIMARY KEY (campaignId, day)
);

ALTER TABLE DialerQueue ADD COLUMN campaignId TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_DialerQueue_campaign ON DialerQueue(campaignId, status);
CREATE INDEX IF NOT EXISTS idx_DialerQueue_agent_campaign ON DialerQueue(telecallerId, campaignId, status, dueAt);
