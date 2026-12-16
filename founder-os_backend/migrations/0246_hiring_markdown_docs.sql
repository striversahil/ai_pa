-- 0246_hiring_markdown_docs.sql — one editable markdown document per kind.
--
-- Each hiring position holds exactly one JD, one SOP and one questionnaire
-- document, edited inline in the dashboard (rendered as markdown). Legacy
-- PDF rows (HumanResourcesPositionDoc) are drained by the one-off backfill
-- script scripts/backfill-hiring-pdfs-to-markdown.mjs and then deleted — this
-- migration only ADDS the new table and never removes PDF data.

CREATE TABLE IF NOT EXISTS "HumanResourcesHiringDoc" (
  "id" TEXT PRIMARY KEY,
  "positionId" TEXT NOT NULL REFERENCES "HumanResourcesHiringPosition"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL DEFAULT 'jd',
  "content" TEXT NOT NULL DEFAULT '',
  "updatedBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
  "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "HumanResourcesHiringDoc_positionId_kind_key"
  ON "HumanResourcesHiringDoc"("positionId", "kind");
CREATE INDEX IF NOT EXISTS "HumanResourcesHiringDoc_positionId_idx"
  ON "HumanResourcesHiringDoc"("positionId");
