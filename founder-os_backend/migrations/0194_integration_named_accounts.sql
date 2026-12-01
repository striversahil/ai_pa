-- 0194_integration_named_accounts.sql
-- Accounts are NAMED, not defaulted. An operator can run ten Tally forms: each
-- row is (provider, instanceKey) with its own inbound URL, secrets and activity.
-- The flag that let a payload resolve to an unnamed account is gone; `enabled`
-- is the only on/off switch.

-- The old default-resolver index references the column, so drop it first.
DROP INDEX IF EXISTS "hlp_integration_instance_default";

ALTER TABLE "hlp_integration_instance" DROP COLUMN "isDefault";

-- Rows created before names existed get a human label; the key never moves,
-- so webhook URLs already pasted into a provider keep working.
UPDATE "hlp_integration_instance"
   SET "label" = "provider" || ' ' || "instanceKey"
 WHERE TRIM("label") = '';
