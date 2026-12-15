-- 0236_drop_notification_engine.sql — retire the SQL notification engine (P3-8).
--
-- The old engine authored raw SQL metrics, dispatched `core_notification` rows and
-- kept its own sidecar tables. It is superseded by the `core_log` ledger + the
-- coverage rule engine (0233 / 0235): resolution is now driven by events the
-- application already records, not by a second SQL poller.
--
-- These are `hlp_*` HELPER tables, so dropping them needs no core sign-off (CR-1's
-- reserved 0234 is about CORE tables and is still awaiting the founder).
-- `core_notification` (the inbox) and `core_log` (the ledger) are untouched.
--
-- The founder's palette Setting (`notifications:levels`) STAYS: the bell still
-- colours rows from it. Only engine-only config goes (per-hour dispatch caps,
-- sweep batch size, and the AI rule-authoring prompt).
--
-- Idempotent: safe to re-run (wrangler d1 execute has no migration tracker).

DROP TABLE IF EXISTS hlp_notification_delivery;
DROP TABLE IF EXISTS hlp_notification_rule;
DROP TABLE IF EXISTS hlp_notification_state;

DELETE FROM "Setting" WHERE "key" IN ('notifications:settings', 'notifications:prompt');