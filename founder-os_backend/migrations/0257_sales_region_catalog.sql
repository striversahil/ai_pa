-- 0257 — the region catalog belongs to Sales, not HR (renamed table).
--
-- Migration 0175 created the R1–R4 catalog as "HumanResourcesRegion", but the
-- Sales Controller owns it (/api/sales/regions, requireSalesManager): its
-- `states` list now defines every client's region (customer-derived region,
-- 2026-12-17). Rename the table to "SalesRegion" and recreate the Telecaller
-- projection so nothing points at the HR name. No data changes.
ALTER TABLE "HumanResourcesRegion" RENAME TO "SalesRegion";

DROP VIEW IF EXISTS "Telecaller";
CREATE VIEW "Telecaller" AS
SELECT
  m.id AS id,
  m.name AS name,
  m.email AS email,
  coalesce(m.salesAssignFollowUps, 1) AS assignEstimateFollowUps,
  coalesce(m.salesOrder, 0) AS "order",
  m.createdAt AS createdAt,
  m.neodoveUserId AS neodoveUserId,
  m.neodoveUserName AS neodoveUserName,
  coalesce(m.deleted, 0) AS deleted,
  m.phone AS phone,
  m.whatsapp AS whatsapp,
  m.salesAbsentSince AS absentSince,
  coalesce((SELECT r.tlLevel FROM "SalesRegion" r WHERE r.code = json_extract(m.salesRegions, '$[0]')), '') AS tlLevel,
  coalesce(json_extract(m.salesRegions, '$[0]'), '') AS region,
  m.salesType AS type,
  coalesce(json_extract(m.salesRegions, '$[1]'), '') AS region2,
  m.salesRegions AS regions,
  m.salesTeamLeadId AS teamLeadId,
  m.active AS active
FROM "HumanResourcesMember" m
WHERE m.salesType <> '' AND coalesce(m.deleted, 0) = 0;
