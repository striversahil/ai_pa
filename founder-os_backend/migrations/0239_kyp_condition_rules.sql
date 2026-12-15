-- 0239_kyp_condition_rules.sql — replace spec nesting with field conditions.
--
-- Founder decision 2026-12-15: "nesting" was never a tree here. A selected
-- value in one spec decides whether ANOTHER spec is required / optional /
-- active / inactive. Nothing is hidden, so every surface (dashboard, rate
-- drawer, stock) renders the same fields and they cannot disagree.
--
-- The rules ride the existing `KypGuide.condition` JSON next to the numeric
-- bounds rules: {whenKey, op, whenValue|whenValues, effect}. No new column.
--
-- The parent/child column added by 0232 is dropped: nothing ever wrote it
-- (the tree UI is removed) and it would only invite the wrong mental model.

DROP INDEX IF EXISTS idx_kypguide_parent;

ALTER TABLE KypGuide DROP COLUMN parentKey;