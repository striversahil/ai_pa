-- 0303 — fix LMS audit capture update triggers (mig 0301 generated empty
-- change maps). Forward-only; generated from scripts/event-capture.mjs.
DROP TRIGGER IF EXISTS "fos_capture_LmsAnswer_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsAnswer_updated" AFTER UPDATE ON "LmsAnswer"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsAnswer', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."userId" IS NOT NEW."userId" THEN '"userId":true,' ELSE '' END || CASE WHEN OLD."questionId" IS NOT NEW."questionId" THEN '"questionId":true,' ELSE '' END || CASE WHEN OLD."answerJson" IS NOT NEW."answerJson" THEN '"answerJson":true,' ELSE '' END || CASE WHEN OLD."isCorrect" IS NOT NEW."isCorrect" THEN '"isCorrect":true,' ELSE '' END || CASE WHEN OLD."score" IS NOT NEW."score" THEN '"score":true,' ELSE '' END || CASE WHEN OLD."attempts" IS NOT NEW."attempts" THEN '"attempts":true,' ELSE '' END || CASE WHEN OLD."bestScore" IS NOT NEW."bestScore" THEN '"bestScore":true,' ELSE '' END || CASE WHEN OLD."questionHash" IS NOT NEW."questionHash" THEN '"questionHash":true,' ELSE '' END || CASE WHEN OLD."answeredAt" IS NOT NEW."answeredAt" THEN '"answeredAt":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsCard_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsCard_updated" AFTER UPDATE ON "LmsCard"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsCard', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."versionId" IS NOT NEW."versionId" THEN '"versionId":true,' ELSE '' END || CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."chapterId" IS NOT NEW."chapterId" THEN '"chapterId":true,' ELSE '' END || CASE WHEN OLD."title" IS NOT NEW."title" THEN '"title":true,' ELSE '' END || CASE WHEN OLD."eyebrow" IS NOT NEW."eyebrow" THEN '"eyebrow":true,' ELSE '' END || CASE WHEN OLD."description" IS NOT NEW."description" THEN '"description":true,' ELSE '' END || CASE WHEN OLD."conversationJson" IS NOT NEW."conversationJson" THEN '"conversationJson":true,' ELSE '' END || CASE WHEN OLD."output" IS NOT NEW."output" THEN '"output":true,' ELSE '' END || CASE WHEN OLD."resourcesJson" IS NOT NEW."resourcesJson" THEN '"resourcesJson":true,' ELSE '' END || CASE WHEN OLD."estimatedMinutes" IS NOT NEW."estimatedMinutes" THEN '"estimatedMinutes":true,' ELSE '' END || CASE WHEN OLD."sortOrder" IS NOT NEW."sortOrder" THEN '"sortOrder":true,' ELSE '' END || CASE WHEN OLD."contentHash" IS NOT NEW."contentHash" THEN '"contentHash":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsChapter_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsChapter_updated" AFTER UPDATE ON "LmsChapter"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsChapter', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."versionId" IS NOT NEW."versionId" THEN '"versionId":true,' ELSE '' END || CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."moduleId" IS NOT NEW."moduleId" THEN '"moduleId":true,' ELSE '' END || CASE WHEN OLD."title" IS NOT NEW."title" THEN '"title":true,' ELSE '' END || CASE WHEN OLD."description" IS NOT NEW."description" THEN '"description":true,' ELSE '' END || CASE WHEN OLD."sortOrder" IS NOT NEW."sortOrder" THEN '"sortOrder":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsModule_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsModule_updated" AFTER UPDATE ON "LmsModule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsModule', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."versionId" IS NOT NEW."versionId" THEN '"versionId":true,' ELSE '' END || CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."sectionId" IS NOT NEW."sectionId" THEN '"sectionId":true,' ELSE '' END || CASE WHEN OLD."title" IS NOT NEW."title" THEN '"title":true,' ELSE '' END || CASE WHEN OLD."description" IS NOT NEW."description" THEN '"description":true,' ELSE '' END || CASE WHEN OLD."accent" IS NOT NEW."accent" THEN '"accent":true,' ELSE '' END || CASE WHEN OLD."estimatedMinutes" IS NOT NEW."estimatedMinutes" THEN '"estimatedMinutes":true,' ELSE '' END || CASE WHEN OLD."quizRequiredForCompletion" IS NOT NEW."quizRequiredForCompletion" THEN '"quizRequiredForCompletion":true,' ELSE '' END || CASE WHEN OLD."sortOrder" IS NOT NEW."sortOrder" THEN '"sortOrder":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsProgress_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsProgress_updated" AFTER UPDATE ON "LmsProgress"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsProgress', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."userId" IS NOT NEW."userId" THEN '"userId":true,' ELSE '' END || CASE WHEN OLD."cardId" IS NOT NEW."cardId" THEN '"cardId":true,' ELSE '' END || CASE WHEN OLD."status" IS NOT NEW."status" THEN '"status":true,' ELSE '' END || CASE WHEN OLD."startedAt" IS NOT NEW."startedAt" THEN '"startedAt":true,' ELSE '' END || CASE WHEN OLD."completedAt" IS NOT NEW."completedAt" THEN '"completedAt":true,' ELSE '' END || CASE WHEN OLD."lastViewedAt" IS NOT NEW."lastViewedAt" THEN '"lastViewedAt":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsQuestion_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsQuestion_updated" AFTER UPDATE ON "LmsQuestion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsQuestion', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."versionId" IS NOT NEW."versionId" THEN '"versionId":true,' ELSE '' END || CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."scope" IS NOT NEW."scope" THEN '"scope":true,' ELSE '' END || CASE WHEN OLD."scopeId" IS NOT NEW."scopeId" THEN '"scopeId":true,' ELSE '' END || CASE WHEN OLD."type" IS NOT NEW."type" THEN '"type":true,' ELSE '' END || CASE WHEN OLD."prompt" IS NOT NEW."prompt" THEN '"prompt":true,' ELSE '' END || CASE WHEN OLD."optionsJson" IS NOT NEW."optionsJson" THEN '"optionsJson":true,' ELSE '' END || CASE WHEN OLD."answerKeyJson" IS NOT NEW."answerKeyJson" THEN '"answerKeyJson":true,' ELSE '' END || CASE WHEN OLD."explanation" IS NOT NEW."explanation" THEN '"explanation":true,' ELSE '' END || CASE WHEN OLD."requiredForCompletion" IS NOT NEW."requiredForCompletion" THEN '"requiredForCompletion":true,' ELSE '' END || CASE WHEN OLD."points" IS NOT NEW."points" THEN '"points":true,' ELSE '' END || CASE WHEN OLD."sortOrder" IS NOT NEW."sortOrder" THEN '"sortOrder":true,' ELSE '' END || CASE WHEN OLD."contentHash" IS NOT NEW."contentHash" THEN '"contentHash":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsSection_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsSection_updated" AFTER UPDATE ON "LmsSection"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsSection', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."versionId" IS NOT NEW."versionId" THEN '"versionId":true,' ELSE '' END || CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."title" IS NOT NEW."title" THEN '"title":true,' ELSE '' END || CASE WHEN OLD."description" IS NOT NEW."description" THEN '"description":true,' ELSE '' END || CASE WHEN OLD."accent" IS NOT NEW."accent" THEN '"accent":true,' ELSE '' END || CASE WHEN OLD."estimatedMinutes" IS NOT NEW."estimatedMinutes" THEN '"estimatedMinutes":true,' ELSE '' END || CASE WHEN OLD."sortOrder" IS NOT NEW."sortOrder" THEN '"sortOrder":true,' ELSE '' END, ',') || '}');
END;
DROP TRIGGER IF EXISTS "fos_capture_LmsVersion_updated";
CREATE TRIGGER IF NOT EXISTS "fos_capture_LmsVersion_updated" AFTER UPDATE ON "LmsVersion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsVersion', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."schemaVersion" IS NOT NEW."schemaVersion" THEN '"schemaVersion":true,' ELSE '' END || CASE WHEN OLD."title" IS NOT NEW."title" THEN '"title":true,' ELSE '' END || CASE WHEN OLD."description" IS NOT NEW."description" THEN '"description":true,' ELSE '' END || CASE WHEN OLD."checksum" IS NOT NEW."checksum" THEN '"checksum":true,' ELSE '' END || CASE WHEN OLD."status" IS NOT NEW."status" THEN '"status":true,' ELSE '' END || CASE WHEN OLD."sectionCount" IS NOT NEW."sectionCount" THEN '"sectionCount":true,' ELSE '' END || CASE WHEN OLD."moduleCount" IS NOT NEW."moduleCount" THEN '"moduleCount":true,' ELSE '' END || CASE WHEN OLD."chapterCount" IS NOT NEW."chapterCount" THEN '"chapterCount":true,' ELSE '' END || CASE WHEN OLD."cardCount" IS NOT NEW."cardCount" THEN '"cardCount":true,' ELSE '' END || CASE WHEN OLD."questionCount" IS NOT NEW."questionCount" THEN '"questionCount":true,' ELSE '' END || CASE WHEN OLD."importedBy" IS NOT NEW."importedBy" THEN '"importedBy":true,' ELSE '' END || CASE WHEN OLD."importedByName" IS NOT NEW."importedByName" THEN '"importedByName":true,' ELSE '' END || CASE WHEN OLD."createdAt" IS NOT NEW."createdAt" THEN '"createdAt":true,' ELSE '' END || CASE WHEN OLD."activatedAt" IS NOT NEW."activatedAt" THEN '"activatedAt":true,' ELSE '' END, ',') || '}');
END;
