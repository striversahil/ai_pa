-- 0290 — Quote follow-up analysis (replaces the retired Zoho Sent Analyzer).
--
-- One row per quotation, holding the verdict for the LATEST kind='note'
-- comment (noteId) plus a short full-history summary. A failed attempt keeps
-- noteId unchanged and records attemptNoteId/nextRetryAt for the cron retry;
-- a new comment always queues fresh work even while an old note is retrying.
-- Sibling non-core table (core_quote is locked): raw SQL lives only in
-- modules/core-quote/analysis-store.ts.
CREATE TABLE IF NOT EXISTS "QuoteAnalysis" (
  "quoteId" TEXT PRIMARY KEY NOT NULL,
  "noteId" TEXT NOT NULL DEFAULT '',
  "attemptNoteId" TEXT NOT NULL DEFAULT '',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextRetryAt" TEXT NOT NULL DEFAULT '',
  "error" TEXT NOT NULL DEFAULT '',
  "analyzedAt" TEXT NOT NULL DEFAULT '',
  "updatedAt" TEXT NOT NULL DEFAULT '',
  "model" TEXT NOT NULL DEFAULT '',
  "meaningfulUpdate" INTEGER NOT NULL DEFAULT 0,
  "notAnswering" INTEGER NOT NULL DEFAULT 0,
  "underDiscussion" INTEGER NOT NULL DEFAULT 0,
  "confirm" INTEGER NOT NULL DEFAULT 0,
  "confirmDate" TEXT NOT NULL DEFAULT '',
  "reasoning" TEXT NOT NULL DEFAULT '',
  "summary" TEXT NOT NULL DEFAULT '',
  "intentScore" INTEGER NOT NULL DEFAULT 0,
  "salesAgent" TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS "QuoteAnalysis_retry_idx"
  ON "QuoteAnalysis"("nextRetryAt");

-- Generated capture triggers (row observations only).
CREATE TRIGGER IF NOT EXISTS "fos_capture_QuoteAnalysis_created" AFTER INSERT ON "QuoteAnalysis"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'QuoteAnalysis', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;

CREATE TRIGGER IF NOT EXISTS "fos_capture_QuoteAnalysis_updated" AFTER UPDATE ON "QuoteAnalysis"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'QuoteAnalysis', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."quoteId" IS NOT NEW."quoteId" THEN '"quoteId":true,' ELSE '' END || CASE WHEN OLD."noteId" IS NOT NEW."noteId" THEN '"noteId":true,' ELSE '' END || CASE WHEN OLD."attemptNoteId" IS NOT NEW."attemptNoteId" THEN '"attemptNoteId":true,' ELSE '' END || CASE WHEN OLD."attempts" IS NOT NEW."attempts" THEN '"attempts":true,' ELSE '' END || CASE WHEN OLD."nextRetryAt" IS NOT NEW."nextRetryAt" THEN '"nextRetryAt":true,' ELSE '' END || CASE WHEN OLD."error" IS NOT NEW."error" THEN '"error":true,' ELSE '' END || CASE WHEN OLD."analyzedAt" IS NOT NEW."analyzedAt" THEN '"analyzedAt":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END || CASE WHEN OLD."model" IS NOT NEW."model" THEN '"model":true,' ELSE '' END || CASE WHEN OLD."meaningfulUpdate" IS NOT NEW."meaningfulUpdate" THEN '"meaningfulUpdate":true,' ELSE '' END || CASE WHEN OLD."notAnswering" IS NOT NEW."notAnswering" THEN '"notAnswering":true,' ELSE '' END || CASE WHEN OLD."underDiscussion" IS NOT NEW."underDiscussion" THEN '"underDiscussion":true,' ELSE '' END || CASE WHEN OLD."confirm" IS NOT NEW."confirm" THEN '"confirm":true,' ELSE '' END || CASE WHEN OLD."confirmDate" IS NOT NEW."confirmDate" THEN '"confirmDate":true,' ELSE '' END || CASE WHEN OLD."reasoning" IS NOT NEW."reasoning" THEN '"reasoning":true,' ELSE '' END || CASE WHEN OLD."summary" IS NOT NEW."summary" THEN '"summary":true,' ELSE '' END || CASE WHEN OLD."intentScore" IS NOT NEW."intentScore" THEN '"intentScore":true,' ELSE '' END || CASE WHEN OLD."salesAgent" IS NOT NEW."salesAgent" THEN '"salesAgent":true,' ELSE '' END, ',') || '}');
END;

CREATE TRIGGER IF NOT EXISTS "fos_capture_QuoteAnalysis_deleted" AFTER DELETE ON "QuoteAnalysis"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'QuoteAnalysis', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
