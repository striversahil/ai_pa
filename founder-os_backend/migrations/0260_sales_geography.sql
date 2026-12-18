-- 0260 — India state/city/pincode geography map for the Sales Controller.
--
-- Founder decision 2026-12-18: the Sales Controller pastes a full state →
-- city_hub + pincode_range + region catalog. Uniqueness among regions is
-- computed server-side and stored with each state row. The catalog drives
-- state/city/pincode autopopulation and domestic region resolution.
CREATE TABLE IF NOT EXISTS "SalesGeoState" (
  stateKey TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  rawState TEXT NOT NULL DEFAULT '',
  isUniqueAmongRegion INTEGER NOT NULL DEFAULT 0,
  regions TEXT NOT NULL DEFAULT '[]',
  cityCount INTEGER NOT NULL DEFAULT 0,
  pincodeCount INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL DEFAULT '[]',
  updatedAt TEXT NOT NULL DEFAULT '',
  updatedBy TEXT NOT NULL DEFAULT ''
);

-- New-account requests carry the pincode + default coordinates resolved from
-- the geography map so approving the request creates the account with them.
ALTER TABLE ClientAccountRequest ADD COLUMN pincode TEXT NOT NULL DEFAULT '';
ALTER TABLE ClientAccountRequest ADD COLUMN latitude TEXT NOT NULL DEFAULT '';
ALTER TABLE ClientAccountRequest ADD COLUMN longitude TEXT NOT NULL DEFAULT '';
