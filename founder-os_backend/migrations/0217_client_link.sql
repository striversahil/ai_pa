-- 0217 — every enquiry / open estimate names its Customer Master account (2026-12-08).
--
-- Business History, Business Outstanding and the dialer campaigns all key on a
-- Customer Master id, but an enquiry or a Zoho estimate only carried a typed
-- client name. ClientLink is the one link table (kind + refId → customerId) so
-- the Zoho sync, which rewrites Estimate rows, can never wipe a link.
--   kind      'enquiry' | 'estimate'
--   matchKind picked | approved | enquiry | segment | exact | stripped | compact
--             | phone | email | fuzzy | international      (customerId set)
--             suggested | ambiguous | unmatched              (customerId '')
-- A new enquiry must pick an account or request one; ClientAccountRequest holds
-- the request until a team lead of that region or the sales head decides it.
CREATE TABLE IF NOT EXISTS ClientLink (
  kind TEXT NOT NULL,
  refId TEXT NOT NULL,
  customerId TEXT NOT NULL DEFAULT '',
  matchKind TEXT NOT NULL DEFAULT '',
  score REAL NOT NULL DEFAULT 0,
  candidatesJson TEXT NOT NULL DEFAULT '[]',
  linkedBy TEXT NOT NULL DEFAULT '',
  linkedByName TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (kind, refId)
);
CREATE INDEX IF NOT EXISTS idx_ClientLink_customer ON ClientLink(customerId);

CREATE TABLE IF NOT EXISTS ClientAccountRequest (
  id TEXT PRIMARY KEY,
  enquiryId TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  contactName TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  customerType TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  customerId TEXT NOT NULL DEFAULT '',
  requestedBy TEXT NOT NULL DEFAULT '',
  requestedByName TEXT NOT NULL DEFAULT '',
  decidedBy TEXT NOT NULL DEFAULT '',
  decidedByName TEXT NOT NULL DEFAULT '',
  decisionNote TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  decidedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_ClientAccountRequest_status ON ClientAccountRequest(status, region);
CREATE INDEX IF NOT EXISTS idx_ClientAccountRequest_enquiry ON ClientAccountRequest(enquiryId);
