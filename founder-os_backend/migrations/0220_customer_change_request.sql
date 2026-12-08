-- 0220 — telecaller edits to a client wait for a team lead / sales head (2026-12-08).
--
-- Founder request: "individual telecallers … should be able to edit any
-- possible information about a client but only on confirmation from sales head
-- or team lead it should be confirmed and change should propagate in the
-- master data". A non-editor's save becomes a request; approval applies the
-- SAME patch through master-data updateCustomer (re-validated then), so the
-- master changes only on a yes. Every step is a core_log row (mig 0218).
--   status   pending | approved | rejected | superseded
--   region   the client's R1–R4 (zone fallback) — a team lead decides only
--            their own regions; '' (international / unmapped) = sales head only
--   patchJson    the CustomerPatch as sent (applied verbatim on approval)
--   changesJson  {fields, before, after} snapshot shown to the approver
CREATE TABLE IF NOT EXISTS CustomerChangeRequest (
  id              TEXT PRIMARY KEY,
  customerId      TEXT NOT NULL,
  customerName    TEXT NOT NULL DEFAULT '',
  region          TEXT NOT NULL DEFAULT '',
  patchJson       TEXT NOT NULL DEFAULT '{}',
  changesJson     TEXT NOT NULL DEFAULT '{}',
  note            TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending',
  requestedBy     TEXT NOT NULL DEFAULT '',
  requestedByName TEXT NOT NULL DEFAULT '',
  createdAt       TEXT NOT NULL,
  decidedBy       TEXT NOT NULL DEFAULT '',
  decidedByName   TEXT NOT NULL DEFAULT '',
  decisionNote    TEXT NOT NULL DEFAULT '',
  decidedAt       TEXT
);
CREATE INDEX IF NOT EXISTS idx_CustomerChangeRequest_status ON CustomerChangeRequest(status, region);
CREATE INDEX IF NOT EXISTS idx_CustomerChangeRequest_customer ON CustomerChangeRequest(customerId, status);
