-- 0240_hr_display_name_mode.sql — per-employee dashboard display choice.
--
-- HR picks one display source per employee: 'legal' (Full name), 'character'
-- (character/working name ALONE, no brackets, no legal name) or 'designation'
-- (job title ALONE). The legal `name` column is never overwritten.
-- Existing opt-in rows (useCharacterName = 1 with a character name) become
-- character mode; everything else defaults to legal. Salary slips and
-- statutory documents always use the legal `name`, never this mode.
--
ALTER TABLE "HumanResourcesMember" ADD COLUMN "displayNameMode" TEXT NOT NULL DEFAULT 'legal';

UPDATE "HumanResourcesMember"
SET "displayNameMode" = 'character'
WHERE coalesce("useCharacterName", 0) = 1
  AND "characterName" IS NOT NULL
  AND trim("characterName") <> '';
