-- 0231_customer_type_registry.sql — Controller-owned client-type registry.
--
-- Until now the pickable client-type vocabulary was INFERRED
-- (type-bases.ts: live book bases + ClientTypeRule + authored schemas), so a
-- brand-new type with zero clients could never be created — saving its
-- additional-information schema required the type to already be allowed
-- (chicken-and-egg), and deleting a type was impossible (only its schema
-- could go). The registry makes the Controller the owner: one row per
-- allowed type. getAllowedTypeBases() unions the registry with the live book
-- (so an import can never strand a client on an unpickable type), and the
-- Customer Master pickers + the Field Logger phone form read that same
-- vocabulary — no per-surface wiring.
--
-- Seed is idempotent (INSERT OR IGNORE): every live primary base, every
-- customerTypesJson value, every ClientTypeRule and every authored schema.

CREATE TABLE IF NOT EXISTS "MasterCustomerType" (
  "typeKey" TEXT PRIMARY KEY COLLATE NOCASE,
  "createdBy" TEXT NOT NULL DEFAULT '',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Live primary bases.
INSERT OR IGNORE INTO "MasterCustomerType" ("typeKey")
  SELECT DISTINCT TRIM("customerTypeBase") FROM "core_customer"
  WHERE TRIM(COALESCE("customerTypeBase", '')) <> '';

-- Live secondary types carried only in the JSON array.
INSERT OR IGNORE INTO "MasterCustomerType" ("typeKey")
  SELECT DISTINCT TRIM("j"."value") FROM "core_customer", json_each(COALESCE("customerTypesJson", '[]')) AS "j"
  WHERE TRIM(COALESCE("j"."value", '')) <> '';

-- Sales-head segment rules (keeps a ruled-but-unused type pickable).
INSERT OR IGNORE INTO "MasterCustomerType" ("typeKey")
  SELECT DISTINCT TRIM("typeBase") FROM "ClientTypeRule"
  WHERE TRIM(COALESCE("typeBase", '')) <> '';

-- Authored additional-information schemas.
INSERT OR IGNORE INTO "MasterCustomerType" ("typeKey")
  SELECT DISTINCT TRIM("typeKey") FROM "MasterCustomerTypeSchema"
  WHERE TRIM(COALESCE("typeKey", '')) <> '';
