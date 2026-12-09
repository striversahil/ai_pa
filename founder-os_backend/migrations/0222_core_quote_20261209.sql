-- 0222 — Sales → Quotation: the `core_quote` document family
-- (Qutation_Plan.md §4/§11, founder naming 2026-12-09).
--
--   core_quote          one quotation (header + issued snapshot `itemsJson`)
--   core_quote_item     live editable line rows (Items No. · Name · Rate · Qty · GST · Amount)
--   core_quote_comment  daily follow-up notes + status lines
--   core_quote_so_link  quotation → the ONE local Sales Order its Accept created
--
-- Every timestamp is an app-written ISO TEXT (never a SQL default), so the
-- d1-prisma shim, which binds model keys verbatim, can never land a second
-- camel/snake column. Writes go through prisma.coreQuote* (modules/core-quote).
-- CrmSalesOrder.localCreated* marks an order the app created on Accept: the
-- Zoho sync's miss counter / deletion detector skips those rows.
CREATE TABLE IF NOT EXISTS core_quote (
  id               TEXT PRIMARY KEY,
  quoteNo          TEXT NOT NULL UNIQUE,
  enquiryId        TEXT NOT NULL DEFAULT '',
  org              TEXT NOT NULL DEFAULT '',
  clientName       TEXT NOT NULL DEFAULT '',
  contactName      TEXT NOT NULL DEFAULT '',
  contactEmail     TEXT NOT NULL DEFAULT '',
  contactPhone     TEXT NOT NULL DEFAULT '',
  shipAddress      TEXT NOT NULL DEFAULT '',
  currency         TEXT NOT NULL DEFAULT 'INR',
  status           TEXT NOT NULL DEFAULT 'draft',
  source           TEXT NOT NULL DEFAULT 'app',
  itemsJson        TEXT NOT NULL DEFAULT '[]',
  gstPctDefault    REAL NOT NULL DEFAULT 18,
  subTotal         REAL NOT NULL DEFAULT 0,
  gstTotal         REAL NOT NULL DEFAULT 0,
  total            REAL NOT NULL DEFAULT 0,
  issuedAt         TEXT NOT NULL DEFAULT '',
  issuedBy         TEXT NOT NULL DEFAULT '',
  sentAt           TEXT NOT NULL DEFAULT '',
  acceptedAt       TEXT NOT NULL DEFAULT '',
  declinedAt       TEXT NOT NULL DEFAULT '',
  soId             TEXT NOT NULL DEFAULT '',
  soNumber         TEXT NOT NULL DEFAULT '',
  zohoEstimateId   TEXT NOT NULL DEFAULT '',
  zohoStatus       TEXT NOT NULL DEFAULT '',
  region           TEXT NOT NULL DEFAULT '',
  createdBy        TEXT NOT NULL DEFAULT '',
  createdAt        TEXT NOT NULL,
  updatedAt        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_enquiry ON core_quote(enquiryId);
CREATE INDEX IF NOT EXISTS idx_core_quote_status ON core_quote(status, createdAt);
CREATE UNIQUE INDEX IF NOT EXISTS ux_core_quote_zoho ON core_quote(zohoEstimateId) WHERE zohoEstimateId <> '';

CREATE TABLE IF NOT EXISTS core_quote_item (
  id          TEXT PRIMARY KEY,
  quoteId     TEXT NOT NULL,
  no          INTEGER NOT NULL DEFAULT 0,
  itemIndex   INTEGER NOT NULL DEFAULT -1,
  name        TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  qty         REAL NOT NULL DEFAULT 0,
  unit        TEXT NOT NULL DEFAULT '',
  rate        REAL NOT NULL DEFAULT 0,
  gstPct      REAL NOT NULL DEFAULT 18,
  gstAmount   REAL NOT NULL DEFAULT 0,
  amount      REAL NOT NULL DEFAULT 0,
  rateSource  TEXT NOT NULL DEFAULT 'manual',
  createdAt   TEXT NOT NULL,
  updatedAt   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_item_quote ON core_quote_item(quoteId, no);

CREATE TABLE IF NOT EXISTS core_quote_comment (
  id      TEXT PRIMARY KEY,
  quoteId TEXT NOT NULL,
  author  TEXT NOT NULL DEFAULT '',
  text    TEXT NOT NULL,
  kind    TEXT NOT NULL DEFAULT 'note',
  at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_comment_quote ON core_quote_comment(quoteId, at);

CREATE TABLE IF NOT EXISTS core_quote_so_link (
  quoteId   TEXT PRIMARY KEY,
  soId      TEXT NOT NULL,
  soNumber  TEXT NOT NULL,
  createdAt TEXT NOT NULL
);

ALTER TABLE CrmSalesOrder ADD COLUMN localCreatedAt TEXT NOT NULL DEFAULT '';
ALTER TABLE CrmSalesOrder ADD COLUMN localCreatedBy TEXT NOT NULL DEFAULT '';
