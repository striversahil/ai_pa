// master-customer-types.test.mjs — Guard: Controller-owned client-type registry.
//
// The pickable vocabulary used to be INFERRED (live book + rules + schemas),
// so a brand-new type with zero clients could never be created and no type
// could ever be deleted. The Controller now owns the list outright:
//   MasterCustomerType (mig 0231, one row per allowed type) UNION the live
//   book (primary + JSON, tombstones excluded) UNION rules/schemas.
// Customer Master, the enquiry account picker and the Field Logger phone form
// all read that one vocabulary, so they stay in sync with no per-surface
// wiring. Delete is force-retype: carriers move to a replacement in the same
// call (clients, pending drafts, configured sources, campaign filters).
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..", "..");
const read = (rel) => readFileSync(join(REPO_ROOT, rel), "utf8");

const migration = read("founder-os_backend/migrations/0231_customer_type_registry.sql");
const typeBases = read("founder-os_backend/src/modules/master-data/type-bases.ts");
const service = read("founder-os_backend/src/modules/master-data/customer-types.ts");
const storeSchemas = read("founder-os_backend/src/modules/master-data/store-schemas.ts");
const store = read("founder-os_backend/src/modules/master-data/store.ts");
const routes = read("founder-os_backend/src/worker/routes/customer-types.ts");
const worker = read("founder-os_backend/src/worker.ts");
const catalog = read("founder-os_backend/src/shared/audit-catalog.ts");
const coreLog = read("founder-os_backend/src/shared/core-log.ts");
const feApi = read("founder-os_frontend/src/master-data/api.ts");
const fePanel = read("founder-os_frontend/src/components/telecalling/CustomerSchemaSection.tsx");
const fieldLoggerMe = read("founder-os_backend/src/modules/field-logger/bootstrap.ts");
const visits = read("founder-os_backend/src/modules/field-logger/visits.ts");

describe("registry migration", () => {
  it("creates one case-insensitive row per allowed type and seeds idempotently", () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS "MasterCustomerType"/);
    assert.match(migration, /PRIMARY KEY COLLATE NOCASE/);
    assert.match(migration, /INSERT OR IGNORE INTO "MasterCustomerType"/);
    assert.match(migration, /customerTypeBase/);
    assert.match(migration, /json_each/);
    assert.match(migration, /ClientTypeRule/);
    assert.match(migration, /MasterCustomerTypeSchema/);
    assert.doesNotMatch(migration, /DELETE/i);
  });
});

describe("one shared vocabulary", () => {
  it("the allowed list unions registry, live book, rules and schemas", () => {
    assert.match(typeBases, /MasterCustomerType/);
    assert.match(typeBases, /customerTypeBase/);
    assert.match(typeBases, /json_each/);
    assert.match(typeBases, /ClientTypeRule/);
    assert.match(typeBases, /listTypeSchemas/);
  });

  it("tombstoned clients can never keep a type alive", () => {
    assert.match(typeBases, /<> 'DELETED'/);
    assert.ok(!/DELETE\s+FROM\s+core_customer/i.test(typeBases), "the vocabulary never deletes clients");
  });

  it("type membership checks the primary base as well as the JSON array", () => {
    assert.match(storeSchemas, /countCustomersWithType/);
    assert.match(storeSchemas, /"customerTypeBase" = \? COLLATE NOCASE/);
    assert.match(storeSchemas, /customerTypesJson/);
  });
});

describe("registry writes", () => {
  it("create refuses blanks and duplicates, then audits atomically", () => {
    assert.match(service, /export async function createCustomerType/);
    assert.match(service, /already exists/);
    assert.match(service, /409/);
    assert.match(service, /blank bucket/i);
    assert.match(service, /INSERT INTO MasterCustomerType/);
    assert.match(service, /customer\.client_type_changed/);
    assert.match(service, /commit\(/);
    assert.match(service, /invalidateMasterDataCache/);
  });

  it("delete without a replacement is a 409 that names the count", () => {
    assert.match(service, /export async function deleteCustomerType/);
    assert.match(service, /REPLACEMENT_REQUIRED/);
    assert.match(service, /409/);
    assert.match(service, /choose a replacement/i);
  });

  it("delete retypes every carrier, not just the clients", () => {
    assert.match(service, /customerTypeBase = \?, customerType = \?, customerTypesJson = \?/);
    assert.match(service, /FieldReportDraft/);
    assert.match(service, /FieldReportSource/);
    assert.match(service, /DialerCampaign/);
    assert.match(service, /collectRetypeTargets/);
    assert.match(service, /deleteCustomerTypeSchemaRow|DELETE FROM MasterCustomerTypeSchema/);
    assert.match(service, /DELETE FROM ClientTypeRule/);
    assert.match(service, /DELETE FROM MasterCustomerType/);
  });

  it("the registry write rides the atomic commit helper (core-log log-first)", () => {
    assert.match(coreLog, /export function logStatement\(/);
    assert.match(service, /import \{ commit \} from '\.\.\/\.\.\/shared\/commit'/);
    assert.match(service, /await commit\(\{ env: \{ DB: db \} \}, \[entry\], stmts\)/);
  });

  it("retype clears the same caches a type-rule write clears", () => {
    assert.match(service, /telecalling:dashboard:/);
    assert.match(service, /invalidateMasterDataCache/);
  });
});

describe("routes + audit contract", () => {
  it("registry writes are sales-head/root only on their own route file", () => {
    assert.match(routes, /app\.post\('\/api\/master-data\/customer-types'/);
    assert.match(routes, /app\.delete\('\/api\/master-data\/customer-types\/:type'/);
    assert.match(routes, /isMasterManager/);
    assert.match(routes, /replaceWith/);
    assert.match(routes, /notifyLive/);
    assert.match(worker, /registerCustomerTypeRoutes\(app\)/);
    assert.match(worker, /routes\/customer-types/);
  });

  it("the client-type event is declared covered+atomic and mapped", () => {
    assert.match(catalog, /customer\.client_type_changed/);
    assert.match(catalog, /customer-types\.ts/);
    assert.match(catalog, /status: 'covered', atomic: true/);
    assert.match(store, /'client-type-changed': 'customer\.client_type_changed'/);
  });
});

describe("Controller UI + synced surfaces", () => {
  it("the Controller creates types and deletes them with a replacement picker", () => {
    assert.match(feApi, /export async function createCustomerType/);
    assert.match(feApi, /export async function deleteCustomerType/);
    assert.match(feApi, /requiresReplacement/);
    assert.match(feApi, /inUse/);
    assert.match(fePanel, /createCustomerType/);
    assert.match(fePanel, /deleteCustomerType/);
    assert.match(fePanel, /Create type/);
    assert.match(fePanel, /Move clients to/);
    assert.match(fePanel, /Delete client type/);
  });

  it("Customer Master and the field-staff form read the same vocabulary", () => {
    assert.match(fieldLoggerMe, /getAllowedTypeBases/);
    assert.match(fieldLoggerMe, /clientTypes/);
    assert.match(visits, /getAllowedTypeBases/);
  });
});
