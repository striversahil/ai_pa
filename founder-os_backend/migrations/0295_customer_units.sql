-- 0295 — Customer Master units (multi-location clients) + downstream unit links.
--
-- One customer (core_customer) may have several physical units (Hyderabad,
-- Delhi, …). Client types/status stay company-level; contacts, addresses,
-- GSTIN, notes and additional-information answers are nullable overrides
-- (NULL = inherit company default, ''/[]/{} = explicit blank). Unit geography
-- and derived region are unit-owned and required — there is NO company
-- fallback region once a customer has units.
CREATE TABLE IF NOT EXISTS "CustomerUnit" (
  id TEXT PRIMARY KEY,
  customerId TEXT NOT NULL,
  name TEXT NOT NULL,
  nameKey TEXT NOT NULL,
  contactPerson TEXT,
  designation TEXT,
  phonesJson TEXT,
  emailsJson TEXT,
  secondaryContactsJson TEXT,
  gstin TEXT,
  notes TEXT,
  shippingAddress TEXT,
  billingAddress TEXT,
  officeAddress TEXT,
  factoryAddress TEXT,
  extraJson TEXT,
  country TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL DEFAULT '',
  latitude TEXT NOT NULL DEFAULT '',
  longitude TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  zone TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_CustomerUnit_customer_name ON "CustomerUnit"(customerId, nameKey);
CREATE INDEX IF NOT EXISTS idx_CustomerUnit_customer ON "CustomerUnit"(customerId);
CREATE INDEX IF NOT EXISTS idx_CustomerUnit_region ON "CustomerUnit"(region);

ALTER TABLE ClientLink ADD COLUMN unitId TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_ClientLink_unit ON ClientLink(unitId);

ALTER TABLE core_quote ADD COLUMN customerUnitId TEXT NOT NULL DEFAULT '';
ALTER TABLE core_quote ADD COLUMN customerUnitName TEXT NOT NULL DEFAULT '';

ALTER TABLE "CrmSalesOrder" ADD COLUMN customerUnitId TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN customerUnitName TEXT NOT NULL DEFAULT '';

ALTER TABLE "FieldVisitSession" ADD COLUMN unitId TEXT NOT NULL DEFAULT '';
ALTER TABLE "FieldVisitSession" ADD COLUMN unitName TEXT NOT NULL DEFAULT '';

-- Full new-account request payload (company, types, contacts, addresses, units).
ALTER TABLE "ClientAccountRequest" ADD COLUMN payloadJson TEXT NOT NULL DEFAULT '{}';
