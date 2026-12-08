-- 0219 — Zoho estimate line items for the Customer Master (2026-12-08).
--
-- Founder request: while dialing, the agent sees the client's CURRENT estimates
-- with items and prices above Business History, and an estimate that converts
-- or is declined is appended to that history. The Zoho list call carries no
-- line items, so the 15-min runner fetches the detail of open estimates whose
-- Zoho `last_modified_time` moved (and of estimates that closed after this
-- feature started) and posts them here. Its own table — the estimate sync
-- rewrites `Estimate` rows and must never wipe the items.
--   itemsJson          [{name, description, sku, qty, unit, rate, discount, taxPct, amount}]
--   zohoCustomerId     the estimate's Zoho customer id (a direct Customer Master key)
--   historyStatus      'accepted' | 'declined' once appended to business_history
CREATE TABLE IF NOT EXISTS EstimateDetail (
  estimateId        TEXT PRIMARY KEY,
  zohoCustomerId    TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT '',
  modifiedAt        TEXT NOT NULL DEFAULT '',
  currency          TEXT NOT NULL DEFAULT 'INR',
  subTotal          REAL NOT NULL DEFAULT 0,
  total             REAL NOT NULL DEFAULT 0,
  itemsJson         TEXT NOT NULL DEFAULT '[]',
  fetchedAt         TEXT NOT NULL,
  historyStatus     TEXT NOT NULL DEFAULT '',
  historyAppendedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_EstimateDetail_zohoCustomer ON EstimateDetail(zohoCustomerId);
