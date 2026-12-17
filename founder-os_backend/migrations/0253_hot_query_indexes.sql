-- 0253_hot_query_indexes.sql — indexes for the heaviest full-table scans in
-- D1 query insights (2026-12-17). D1 runs one query at a time, so each scan
-- delayed every other screen.
--
-- MasterCustomer (a view over core_customer): `WHERE displayName = ? OR
-- companyName = ?` (core order / sales / finance copy jobs) read all ~8.7k
-- rows, 24k times a day — 60% of all rows read. An OR uses indexes only when
-- BOTH columns have one; displayName did (idx_master_customer_name), companyName
-- did not.
CREATE INDEX IF NOT EXISTS idx_core_customer_company ON core_customer(companyName);

-- core_log history: `entityId = ? OR refId = ? OR correlationId = ?` read
-- ~17.5k rows per lookup (300 ms). idx_core_log_entity leads with `domain`,
-- so it cannot serve a bare entityId match.
CREATE INDEX IF NOT EXISTS idx_core_log_entity_only ON core_log(entityId, createdAt);
CREATE INDEX IF NOT EXISTS idx_core_log_ref ON core_log(refId, createdAt);

-- Email: `WHERE createdAt = ? ORDER BY id DESC LIMIT 1` read ~11.5k rows.
CREATE INDEX IF NOT EXISTS idx_email_created ON Email(createdAt);
