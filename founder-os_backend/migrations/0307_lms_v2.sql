-- 0307 — LMS v2: optional coaching fields on cards (expectedCapture, rule).
-- Both default to empty so existing v1 cards and their content hashes stay
-- identical and learner progress is preserved.
ALTER TABLE "LmsCard" ADD COLUMN expectedCapture TEXT NOT NULL DEFAULT '';
ALTER TABLE "LmsCard" ADD COLUMN ruleNote TEXT NOT NULL DEFAULT '';
