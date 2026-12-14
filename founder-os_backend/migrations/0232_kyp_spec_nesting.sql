-- 0232_kyp_spec_nesting.sql — nested specs + conditional gates (read path).
--
-- `parentKey` places a spec under another spec of the SAME product (tree
-- placement only). Storage stays flat: every answer still lives in
-- `VendorRate.attrValues[childKey]`, so the typed spec index, `?spec=`
-- queries, the matcher and the KYP `additionalProperties:false` contract are
-- untouched.
--
-- Gate rules live in the existing `KypGuide.condition` JSON array alongside
-- the bounds rules (no new table). A gate is `{key, whenKey, op, whenValue?,
-- hide?, require?}` with op in (eq|has|notempty|neq). Bounds rules
-- (`{whenKey, whenValue, key, min?, max?}`) keep working unchanged.
--
-- Write-path validation (same product, parent exists, no self/cycle, gate
-- shape, child-delete refusal) and the dashboard tree land in step 2. This
-- migration only adds the column so the read path can expose it.

ALTER TABLE KypGuide ADD COLUMN parentKey TEXT;

CREATE INDEX IF NOT EXISTS idx_kypguide_parent ON KypGuide(productId, parentKey);
