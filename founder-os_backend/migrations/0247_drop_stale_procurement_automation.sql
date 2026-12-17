-- Retire the stale `enquiry-procurement` automation registry row.
--
-- The procurement workspace was hard-renamed to `procurement-panel` on
-- 2026-12-16 (mig 0245); its scope key stayed `procurement`. The old
-- `enquiry-procurement` row ("Sourcing Queue (Pre-Sale Vendor Rates)") was left
-- behind: it has no registry RULES entry and no dashboard renderer, so the
-- /automations console painted it as a dead block with no data provider. The
-- live Sourcing Queue is a tab inside the procurement-panel workspace
-- (served from /api/enquiries?view=procurement); deleting this row does not
-- touch it. No runs exist, but clear any child rows first for safety.
DELETE FROM AutomationRun WHERE automationId IN (SELECT id FROM Automation WHERE slug = 'enquiry-procurement');
DELETE FROM Automation WHERE slug = 'enquiry-procurement';
