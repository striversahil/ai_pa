-- 0256 — a new-account request names the client's district (route-synced district).
--
-- Client Master district is the canonical district (core_customer.district,
-- the route-synced value). A request without a district can no longer become
-- a customer; the column keeps the district picked with the request and the
-- approve path copies it onto the customer.
ALTER TABLE ClientAccountRequest ADD COLUMN district TEXT NOT NULL DEFAULT '';
