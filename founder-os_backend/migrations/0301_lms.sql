-- 0301 — Sales Academy (LMS): versioned curriculum, learner progress and answers.
--
-- Content is imported by root as JSON and normalized into versioned rows. A
-- staged version is fully written before activation, then the active version
-- switches atomically. Progress and answers key on stable content IDs, not the
-- version ID, so re-importing unchanged cards keeps learner progress.
CREATE TABLE IF NOT EXISTS "LmsVersion" (
  id TEXT PRIMARY KEY NOT NULL,
  schemaVersion INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  checksum TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'staging',
  sectionCount INTEGER NOT NULL DEFAULT 0,
  moduleCount INTEGER NOT NULL DEFAULT 0,
  chapterCount INTEGER NOT NULL DEFAULT 0,
  cardCount INTEGER NOT NULL DEFAULT 0,
  questionCount INTEGER NOT NULL DEFAULT 0,
  importedBy TEXT NOT NULL DEFAULT '',
  importedByName TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  activatedAt TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_LmsVersion_status ON "LmsVersion"(status, activatedAt);

CREATE TABLE IF NOT EXISTS "LmsSection" (
  versionId TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT 'indigo',
  estimatedMinutes INTEGER NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (versionId, id)
);

CREATE TABLE IF NOT EXISTS "LmsModule" (
  versionId TEXT NOT NULL,
  id TEXT NOT NULL,
  sectionId TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '',
  estimatedMinutes INTEGER NOT NULL DEFAULT 0,
  quizRequiredForCompletion INTEGER NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (versionId, id)
);
CREATE INDEX IF NOT EXISTS idx_LmsModule_section ON "LmsModule"(versionId, sectionId, sortOrder);

CREATE TABLE IF NOT EXISTS "LmsChapter" (
  versionId TEXT NOT NULL,
  id TEXT NOT NULL,
  moduleId TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sortOrder INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (versionId, id)
);
CREATE INDEX IF NOT EXISTS idx_LmsChapter_module ON "LmsChapter"(versionId, moduleId, sortOrder);

CREATE TABLE IF NOT EXISTS "LmsCard" (
  versionId TEXT NOT NULL,
  id TEXT NOT NULL,
  chapterId TEXT NOT NULL,
  title TEXT NOT NULL,
  eyebrow TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  conversationJson TEXT NOT NULL DEFAULT '[]',
  output TEXT NOT NULL DEFAULT '',
  resourcesJson TEXT NOT NULL DEFAULT '[]',
  estimatedMinutes INTEGER NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  contentHash TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (versionId, id)
);
CREATE INDEX IF NOT EXISTS idx_LmsCard_chapter ON "LmsCard"(versionId, chapterId, sortOrder);

CREATE TABLE IF NOT EXISTS "LmsQuestion" (
  versionId TEXT NOT NULL,
  id TEXT NOT NULL,
  scope TEXT NOT NULL,
  scopeId TEXT NOT NULL,
  type TEXT NOT NULL,
  prompt TEXT NOT NULL,
  optionsJson TEXT NOT NULL DEFAULT '[]',
  answerKeyJson TEXT NOT NULL DEFAULT '{}',
  explanation TEXT NOT NULL DEFAULT '',
  requiredForCompletion INTEGER NOT NULL DEFAULT 0,
  points REAL NOT NULL DEFAULT 1,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  contentHash TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (versionId, id)
);
CREATE INDEX IF NOT EXISTS idx_LmsQuestion_scope ON "LmsQuestion"(versionId, scope, scopeId, sortOrder);

CREATE TABLE IF NOT EXISTS "LmsProgress" (
  userId TEXT NOT NULL,
  cardId TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  startedAt TEXT NOT NULL DEFAULT '',
  completedAt TEXT NOT NULL DEFAULT '',
  lastViewedAt TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, cardId)
);
CREATE INDEX IF NOT EXISTS idx_LmsProgress_card ON "LmsProgress"(cardId, status);

CREATE TABLE IF NOT EXISTS "LmsAnswer" (
  userId TEXT NOT NULL,
  questionId TEXT NOT NULL,
  answerJson TEXT NOT NULL DEFAULT 'null',
  isCorrect INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 1,
  bestScore REAL NOT NULL DEFAULT 0,
  questionHash TEXT NOT NULL DEFAULT '',
  answeredAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, questionId)
);
CREATE INDEX IF NOT EXISTS idx_LmsAnswer_question ON "LmsAnswer"(questionId, questionHash);

-- Generated capture triggers (scripts/event-capture.mjs). Row observations only.
CREATE TRIGGER "fos_capture_LmsVersion_created" AFTER INSERT ON "LmsVersion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsVersion', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsVersion_updated" AFTER UPDATE ON "LmsVersion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsVersion', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsVersion_deleted" AFTER DELETE ON "LmsVersion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsVersion', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsSection_created" AFTER INSERT ON "LmsSection"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsSection', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsSection_updated" AFTER UPDATE ON "LmsSection"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsSection', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsSection_deleted" AFTER DELETE ON "LmsSection"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsSection', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsModule_created" AFTER INSERT ON "LmsModule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsModule', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsModule_updated" AFTER UPDATE ON "LmsModule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsModule', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsModule_deleted" AFTER DELETE ON "LmsModule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsModule', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsChapter_created" AFTER INSERT ON "LmsChapter"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsChapter', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsChapter_updated" AFTER UPDATE ON "LmsChapter"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsChapter', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsChapter_deleted" AFTER DELETE ON "LmsChapter"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsChapter', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsCard_created" AFTER INSERT ON "LmsCard"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsCard', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsCard_updated" AFTER UPDATE ON "LmsCard"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsCard', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsCard_deleted" AFTER DELETE ON "LmsCard"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsCard', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsQuestion_created" AFTER INSERT ON "LmsQuestion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsQuestion', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsQuestion_updated" AFTER UPDATE ON "LmsQuestion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsQuestion', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsQuestion_deleted" AFTER DELETE ON "LmsQuestion"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsQuestion', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsProgress_created" AFTER INSERT ON "LmsProgress"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsProgress', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsProgress_updated" AFTER UPDATE ON "LmsProgress"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsProgress', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsProgress_deleted" AFTER DELETE ON "LmsProgress"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsProgress', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsAnswer_created" AFTER INSERT ON "LmsAnswer"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'LmsAnswer', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsAnswer_updated" AFTER UPDATE ON "LmsAnswer"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'LmsAnswer', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_LmsAnswer_deleted" AFTER DELETE ON "LmsAnswer"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'LmsAnswer', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
