-- 0303_crm_dispatch_invoice_qr.sql — verified GST e-invoice QR data for dispatch invoices.
--
-- One row per uploaded invoice PDF (SoAttachment kind='invoice'). The signed QR
-- is verified and decoded on upload; dispatch links the row to its
-- CrmDispatchProof (proofId) and that proof's `items` snapshot records every lot
-- covered by the invoice. `irn` is unique across every uploaded invoice so the
-- same e-invoice can never be attached to two dispatches.
CREATE TABLE IF NOT EXISTS "CrmDispatchInvoice" (
  "id"           TEXT PRIMARY KEY NOT NULL,
  "invoiceId"    TEXT NOT NULL UNIQUE,
  "soId"         TEXT NOT NULL DEFAULT '',
  "soNumber"     TEXT NOT NULL DEFAULT '',
  "sellerGstin"  TEXT NOT NULL,
  "buyerGstin"   TEXT NOT NULL,
  "docNo"        TEXT NOT NULL,
  "docTyp"       TEXT NOT NULL,
  "docDt"        TEXT NOT NULL,
  "totInvVal"    REAL NOT NULL,
  "itemCnt"      INTEGER NOT NULL,
  "mainHsnCode"  TEXT NOT NULL,
  "irn"          TEXT NOT NULL UNIQUE,
  "irnDt"        TEXT NOT NULL,
  "qrToken"      TEXT NOT NULL,
  "keyId"        TEXT NOT NULL,
  "pdfSha256"    TEXT NOT NULL,
  "proofId"      TEXT UNIQUE,
  "uploadedBy"   TEXT NOT NULL DEFAULT '',
  "createdAt"    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "usedAt"       TEXT
);
CREATE INDEX IF NOT EXISTS "CrmDispatchInvoice_so_idx" ON "CrmDispatchInvoice" ("soId");
CREATE INDEX IF NOT EXISTS "CrmDispatchInvoice_proof_idx" ON "CrmDispatchInvoice" ("proofId");

-- Generated capture triggers (architecture §12).
CREATE TRIGGER IF NOT EXISTS "fos_capture_CrmDispatchInvoice_created" AFTER INSERT ON "CrmDispatchInvoice"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'CrmDispatchInvoice', COALESCE(CAST(NEW."id" AS TEXT), 'row:' || NEW._rowid_),
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_CrmDispatchInvoice_updated" AFTER UPDATE ON "CrmDispatchInvoice"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'CrmDispatchInvoice', COALESCE(CAST(NEW."id" AS TEXT), 'row:' || NEW._rowid_),
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."proofId" IS NOT NEW."proofId" THEN '"proofId":true,' ELSE '' END || CASE WHEN OLD."usedAt" IS NOT NEW."usedAt" THEN '"usedAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_CrmDispatchInvoice_deleted" AFTER DELETE ON "CrmDispatchInvoice"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'CrmDispatchInvoice', COALESCE(CAST(OLD."id" AS TEXT), 'row:' || OLD._rowid_),
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
