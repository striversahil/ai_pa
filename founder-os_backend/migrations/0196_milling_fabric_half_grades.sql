-- 0196_milling_fabric_half_grades.sql
-- SEFAR Nytal bolting cloth is stocked in HALF grades (8.5XXX, 9.5XXX, 10.5XXX,
-- 14.5XXX...). The KYP v3 contract had grade_number as an integer, so those
-- variants could not satisfy the schema at all (8.5 rejected as 'not a whole
-- number') and their stock would have had to be rounded into the wrong grade.
-- The founder schema JSON now says `number` (same 1..300 bounds and the same
-- GG/XXX/MF/N if/then limits); the regenerated 0192 seed carries it for a fresh
-- DB, and this updates the ALREADY-APPLIED live catalogue row.
UPDATE KypGuide
   SET type = 'number',
       updatedAt = '2026-12-01T00:00:00.000Z'
 WHERE productId = 'pi_milling_fabric'
   AND attrKey = 'grade_number';
