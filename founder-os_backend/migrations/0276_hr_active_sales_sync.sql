-- 0276 — HR active status is supreme for Sales.
--
-- Deactivating or deleting an employee in HR now clears their sales seat
-- (salesType), region assignment (salesRegions), team-lead link and
-- follow-up flag in code. This forward-only repair applies the same rule to
-- rows that were already inactive/deleted before that code shipped, and
-- detaches staff still pointing at an inactive Team Lead.
UPDATE "HumanResourcesMember"
SET "salesType" = '',
    "salesRegions" = '[]',
    "salesTeamLeadId" = NULL,
    "salesAssignFollowUps" = 0,
    "salesAbsentSince" = NULL
WHERE (coalesce("active", 1) = 0 OR coalesce("deleted", 0) = 1)
  AND (
    coalesce("salesType", '') <> ''
    OR coalesce("salesRegions", '[]') <> '[]'
    OR "salesTeamLeadId" IS NOT NULL
    OR coalesce("salesAssignFollowUps", 1) = 1
    OR "salesAbsentSince" IS NOT NULL
  );

UPDATE "HumanResourcesMember"
SET "salesTeamLeadId" = NULL
WHERE "salesTeamLeadId" IN (
  SELECT "id" FROM "HumanResourcesMember"
  WHERE coalesce("active", 1) = 0 OR coalesce("deleted", 0) = 1
);
