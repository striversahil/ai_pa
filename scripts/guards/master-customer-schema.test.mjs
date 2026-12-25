// master-customer-schema.test.mjs — Guard: client types + typed additional
// information (the founder's 2026-12-03 ask).
//
// A customer master row may fall in SEVERAL client types (Flour Mill +
// Conveyor Belt) and records the UNION of those types' Controller-authored
// schemas — one heading per section, typed fields (text/textarea/number+unit,
// single/multi option, date, yes/no, repeatable rows with subfields), required
// flags and min/max. The server is the enforcer; the drawer mirrors the SAME
// rules (modules/master-data/customer-schema.ts ↔ frontend/src/master-data/
// extra.ts) and must never drift.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/modules/master-data/customer-schema.ts"))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, "master-data/extra.ts"))).href);

const read = (rel) => readFileSync(join(BACKEND_DIR, rel), "utf8");
const readFe = (rel) => readFileSync(join(FRONTEND_SRC, rel), "utf8");
// The schema rows moved to their own store file (2026-12-03) to keep store.ts
// under the 400-line cap; read both so the storage contract still holds.
const store = read("src/modules/master-data/store.ts") + read("src/modules/master-data/store-schemas.ts");
const schemaService = read("src/modules/master-data/customer-schema-service.ts");
const typeBases = read("src/modules/master-data/type-bases.ts");
const service = read("src/modules/master-data/service.ts");
const route = read("src/worker/routes/master-data.ts");
const importParse = read("src/modules/master-data/import-parse.ts");
const migration = read("migrations/0201_customer_types_schema.sql");
const feApi = readFe("master-data/api.ts");
const feTypes = readFe("master-data/types.ts");
const feDrawer = readFe("components/master-data/CustomerDrawer.tsx");
const feSections = readFe("components/master-data/customer-drawer/Sections.tsx");
const feExtraFields = readFe("components/master-data/customer-drawer/ExtraFields.tsx");
const fePanel = readFe("components/SalesControllerPanel.tsx");
const feSchemaPanel = readFe("components/telecalling/CustomerSchemaSection.tsx");
const feSchemaEditor = readFe("components/telecalling/customer-schema/SchemaEditor.tsx");
const feFieldEditor = readFe("components/telecalling/customer-schema/FieldEditor.tsx");
const feHelpers = readFe("components/telecalling/customer-schema/helpers.ts");

const FLOUR = {
  typeKey: "Flour Mill",
  label: "Flour Mill",
  sections: [{
    key: "client_factory",
    title: "Client factory details",
    fields: [
      { key: "capacity_per_day", label: "Capacity per day", type: "number", unit: "ton/day", required: false },
      { key: "capacity_per_hour", label: "Capacity per hour", type: "number", unit: "ton/hour", required: false },
      { key: "machines", label: "Machines", type: "rows", required: false, fields: [
        { key: "machine_name", label: "Machine name", type: "text", required: true },
        { key: "manufacturer", label: "Manufacturer", type: "text", required: false },
        { key: "size", label: "Machine size / capacity", type: "text", unit: "mm / m / ft", required: false },
        { key: "maintenance", label: "Maintenance schedule", type: "select", required: false, options: ["As needed", "Every week", "Every month", "Every quarter", "Once in a year"] },
        { key: "year", label: "Year of installation", type: "number", required: false, min: 1900, max: 2100 },
      ] },
    ],
  }],
};

const BELT = {
  typeKey: "Conveyor Belt",
  label: "Conveyor Belt",
  sections: [{
    key: "client_factory",
    title: "Client factory details",
    fields: [
      { key: "belt_type", label: "Belt type", type: "select", required: true, options: ["PU", "PVC"] },
    ],
  }, {
    key: "conveyor",
    title: "Conveyor details",
    fields: [
      { key: "belt_width", label: "Belt width", type: "number", unit: "mm", required: false, min: 100, max: 3000 },
      { key: "installed_on", label: "Installed on", type: "date", required: false },
      { key: "food_grade", label: "Food grade", type: "boolean", required: false },
      { key: "applications", label: "Applications", type: "multiselect", required: false, options: ["Milling", "Packing", "Loading"] },
    ],
  }],
};

describe("customer type schemas — the Controller-authored shape", () => {
  it("normalizes a full flour-mill schema, including repeatable machine rows", () => {
    const r = be.normalizeTypeSchema(FLOUR);
    assert.deepEqual(r.errors, []);
    assert.equal(r.schema.typeKey, "Flour Mill");
    assert.equal(r.schema.sections[0].title, "Client factory details");
    const machines = r.schema.sections[0].fields.find((f) => f.key === "machines");
    assert.equal(machines.type, "rows");
    assert.deepEqual(machines.fields.map((f) => f.key), ["machine_name", "manufacturer", "size", "maintenance", "year"]);
  });

  it("refuses bad keys, missing labels, empty options, bad ranges and nested rows", () => {
    const bad = be.normalizeTypeSchema({
      typeKey: "Flour Mill",
      sections: [{
        key: "Client Factory",
        title: "",
        fields: [
          { key: "9bad", label: "", type: "text", required: false },
          { key: "mode", label: "Mode", type: "select", required: false, options: [] },
          { key: "width", label: "Width", type: "number", required: false, min: 10, max: 5 },
          { key: "nested", label: "Nested", type: "rows", required: false, fields: [{ key: "inner", label: "Inner", type: "rows", required: false, fields: [] }] },
          { key: "dup", label: "One", type: "text", required: false },
          { key: "dup", label: "Two", type: "text", required: false },
        ],
      }],
    });
    assert.equal(bad.schema, null);
    const joined = bad.errors.join(" | ");
    assert.match(joined, /key must look like capacity_per_day/);
    assert.match(joined, /label is required/);
    assert.match(joined, /a select needs at least one option/);
    assert.match(joined, /min cannot exceed max/);
    assert.match(joined, /subfield 1: type must be one of text, textarea, number, select, date, boolean/);
    assert.match(joined, /duplicate field key dup/);
  });

  it("caps sections/fields/options/rows at the same limits on both runtimes", () => {
    for (const k of ["MAX_SCHEMA_SECTIONS", "MAX_SECTION_FIELDS", "MAX_ROW_FIELDS", "MAX_FIELD_OPTIONS", "MAX_ROW_ENTRIES", "MAX_CUSTOMER_TYPES"]) {
      assert.equal(be[k], fe[k], k + " differs between worker and drawer mirror");
    }
  });
});

describe("client types — multi-type selection", () => {
  it("trims, dedupes case-insensitively and keeps the first spelling", () => {
    assert.deepEqual(be.normalizeCustomerTypes(["Flour Mill", " flour mill ", "Conveyor Belt", "", null]), ["Flour Mill", "Conveyor Belt"]);
    assert.deepEqual(be.normalizeCustomerTypes("Flour Mill, Conveyor Belt;Rice Mill"), ["Flour Mill", "Conveyor Belt", "Rice Mill"]);
    assert.deepEqual(be.normalizeCustomerTypes([], "Flour Mill"), ["Flour Mill"]);
  });

  it("caps the selection (a client cannot be everything at once)", () => {
    const many = Array.from({ length: 20 }, (_, i) => "Type " + (i + 1));
    assert.equal(be.normalizeCustomerTypes(many).length, be.MAX_CUSTOMER_TYPES);
  });

  it("reads the stored JSON with the legacy primary type as the fallback", () => {
    assert.deepEqual(be.customerTypesFromRow({ customerTypesJson: "[]", customerTypeBase: "Flour Mill" }), ["Flour Mill"]);
    assert.deepEqual(be.customerTypesFromRow({ customerTypesJson: JSON.stringify(["Flour Mill", "Conveyor Belt"]), customerTypeBase: "Flour Mill" }), ["Flour Mill", "Conveyor Belt"]);
    assert.deepEqual(be.customerTypesFromRow({ customerTypesJson: "not json", customerTypeBase: "Rice Mill" }), ["Rice Mill"]);
  });

  it("composes the legacy display column from every type plus the tag", () => {
    assert.equal(be.customerTypeLabel(["Flour Mill", "Conveyor Belt"], "MP"), "Flour Mill + Conveyor Belt MP");
    assert.equal(be.customerTypeLabel(["Flour Mill"], ""), "Flour Mill");
  });
});

describe("additional information — the UNION of the selected types", () => {
  it("asks every family the client falls in, first type first, shared sections merged", () => {
    const sections = be.sectionsForTypes([FLOUR, BELT], ["Conveyor Belt", "Flour Mill"]);
    assert.deepEqual(sections.map((s) => s.key), ["client_factory", "conveyor"]);
    assert.deepEqual(sections[0].fields.map((f) => f.key), ["belt_type", "capacity_per_day", "capacity_per_hour", "machines"]);
    assert.deepEqual(sections[1].fields.map((f) => f.key), ["belt_width", "installed_on", "food_grade", "applications"]);
  });

  it("never asks the same field twice and ignores unknown types", () => {
    const sections = be.sectionsForTypes([FLOUR, BELT], ["Flour Mill", "Does Not Exist"]);
    assert.deepEqual(sections.map((s) => s.key), ["client_factory"]);
    assert.deepEqual(sections[0].fields.map((f) => f.key), ["capacity_per_day", "capacity_per_hour", "machines"]);
  });
});

describe("additional information — typed answers are checked before storage", () => {
  it("coerces numbers/dates/booleans/multiselect and keeps a valid union answer", () => {
    const sections = be.sectionsForTypes([FLOUR, BELT], ["Flour Mill", "Conveyor Belt"]);
    const r = be.normalizeExtraValues(sections, {
      capacity_per_day: "120",
      capacity_per_hour: "5",
      belt_type: "PU",
      belt_width: "1,200",
      installed_on: "2024-04-01",
      food_grade: "yes",
      applications: "Milling, Packing",
      machines: [{ machine_name: "Pulverizer", year: "2019", maintenance: "Every month" }, { machine_name: "Purifier", year: "2021" }],
    });
    assert.deepEqual(r.errors, []);
    assert.equal(r.values.capacity_per_day, 120);
    assert.equal(r.values.belt_width, 1200);
    assert.equal(r.values.food_grade, true);
    assert.deepEqual(r.values.applications, ["Milling", "Packing"]);
    assert.equal(r.values.machines.length, 2);
    assert.equal(r.values.machines[0].machine_name, "Pulverizer");
    assert.equal(r.values.machines[0].year, 2019);
  });

  it("drops unknown keys and names every violation (never stores junk)", () => {
    const sections = be.sectionsForTypes([FLOUR, BELT], ["Flour Mill", "Conveyor Belt"]);
    const r = be.normalizeExtraValues(sections, {
      belt_type: "Rubber",
      belt_width: "50",
      installed_on: "01-04-2024",
      food_grade: "maybe",
      capacity_per_day: "not a number",
      machines: [{ manufacturer: "nameless" }, { machine_name: "Mill", year: "1850" }],
      hacked: "drop me",
    });
    assert.ok(!Object.prototype.hasOwnProperty.call(r.values, "hacked"));
    const joined = r.errors.join(" | ");
    assert.match(joined, /Belt type: Rubber is not an allowed option/);
    assert.match(joined, /Belt width: must be at least 100 mm/);
    assert.match(joined, /Installed on: must be a valid date/);
    assert.match(joined, /Food grade: must be yes or no/);
    assert.match(joined, /Capacity per day: must be a number/);
    assert.match(joined, /Machines row 1 — Machine name is required/);
    assert.match(joined, /Machines row 2 — Year of installation: must be at least 1900/);
    const empty = be.normalizeExtraValues(sections, {});
    assert.match(empty.errors.join(" | "), /Belt type is required/);
    // Field-staff collection keeps required; Customer Master saves pass
    // enforceRequired:false so tagging a client type never blocks Sales.
    const optional = be.normalizeExtraValues(sections, { belt_width: "50" }, { enforceRequired: false });
    assert.ok(!optional.errors.some((e) => /required/i.test(e)), "required fields are optional in Customer Master mode");
    assert.match(optional.errors.join(" | "), /Belt width: must be at least 100 mm/, "type/range validation still runs");
    const feOptional = fe.normalizeExtraValues(sections, { belt_width: "50" }, { enforceRequired: false });
    assert.deepEqual(feOptional, optional);
  });

  it("refuses more rows than the cap instead of silently truncating", () => {
    const sections = be.sectionsForTypes([FLOUR], ["Flour Mill"]);
    const rows = Array.from({ length: be.MAX_ROW_ENTRIES + 1 }, (_, i) => ({ machine_name: "M" + i }));
    const r = be.normalizeExtraValues(sections, { machines: rows });
    assert.match(r.errors.join(" | "), /Machines: at most 50 rows/);
  });

  it("tolerates a junk stored schema/answers object", () => {
    assert.deepEqual(be.parseStoredSections("Flour Mill", "Flour Mill", "not json").sections, []);
    assert.deepEqual(be.mergeExtraValues(null), {});
    assert.deepEqual(be.mergeExtraValues({ a: "1" }), { a: "1" });
  });
});

describe("worker ↔ drawer mirror (change together)", () => {
  it("asks the same union in the same order", () => {
    const cases = [["Conveyor Belt", "Flour Mill"], ["Flour Mill"], ["Flour Mill", "Conveyor Belt"], []];
    for (const keys of cases) {
      assert.deepEqual(fe.sectionsForTypes([FLOUR, BELT], keys), be.sectionsForTypes([FLOUR, BELT], keys));
    }
  });

  it("typechecks answers byte-identically (same messages as the 400)", () => {
    const fixtures = [
      {},
      { belt_type: "PU", belt_width: "1000", food_grade: "no", installed_on: "2024-01-31", applications: ["Milling"] },
      { belt_type: "x", belt_width: 99, capacity_per_day: "abc", machines: [{ machine_name: "" }] },
      { machines: [{ machine_name: "Mill", year: 1850 }], hacked: 1 },
    ];
    for (const keys of [["Flour Mill"], ["Flour Mill", "Conveyor Belt"]]) {
      const sections = be.sectionsForTypes([FLOUR, BELT], keys);
      for (const raw of fixtures) {
        assert.deepEqual(fe.normalizeExtraValues(sections, raw), be.normalizeExtraValues(sections, raw));
      }
    }
  });

  it("normalizes the selection and the stored JSON identically", () => {
    const fixtures = [
      ["Flour Mill", "flour mill", "Conveyor Belt"],
      "Flour Mill, Conveyor Belt",
      [],
    ];
    for (const raw of fixtures) {
      assert.deepEqual(fe.normalizeCustomerTypes(raw), be.normalizeCustomerTypes(raw));
    }
    const row = { customerTypesJson: JSON.stringify(["Flour Mill", "Conveyor Belt"]), customerTypeBase: "Flour Mill" };
    assert.deepEqual(fe.customerTypesFromRow(row), be.customerTypesFromRow(row));
  });
});

describe("wire + storage", () => {
  it("worker routes expose the schemas (manager writes) and the drawer union", () => {
    assert.match(route, /customer-schema/);
    assert.match(route, /app\.put\(/);
    assert.match(route, /app\.delete\(/);
    assert.match(route, /saveCustomerTypeSchema/);
    assert.match(route, /deleteCustomerTypeSchema/);
    assert.match(route, /requireManager/);
  });

  it("the update path validates extras against the union before writing", () => {
    assert.match(service, /sectionsForTypes\(schemas, effectiveTypes\)/);
    assert.match(service, /normalizeExtraValues\(sections, merged, \{ enforceRequired: false \}\)/);
    assert.ok(service.includes("if (errors.length > 0) throw new MasterDataError(errors.join(' · ')"));
    assert.ok(service.includes("customerTypes") && service.includes("customerTypeTag"));
    assert.match(schemaService, /export async function saveCustomerTypeSchema/);
    assert.match(schemaService, /export async function deleteCustomerTypeSchema/);
    assert.match(service, /const typeTouched = /);
  });

  it("storage keeps one schema row per type, tombstones clients, never row-deletes", () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS "MasterCustomerTypeSchema"/);
    assert.match(migration, /ADD COLUMN "customerTypesJson" TEXT/);
    assert.match(migration, /ADD COLUMN "extraJson" TEXT/);
    assert.match(migration, /json_array\(/);
    assert.match(migration, /"client_factory"/);
    assert.match(migration, /"machines"/);
    assert.match(store, /MasterCustomerTypeSchema/);
    assert.match(store, /upsertCustomerTypeSchemaRow/);
    assert.match(store, /deleteCustomerTypeSchemaRow/);
    assert.match(store, /countCustomersWithType/);
    assert.match(schemaService, /client\(s\) are still of type/);
    assert.match(typeBases, /getAllowedTypeBases/);
    assert.match(typeBases, /listTypeSchemas/);
    assert.ok(!/DELETE\s+FROM\s+core_customer/i.test(store), "clients are tombstoned, never row-deleted");
  });

  it("import reads every export spelling and carries extras only when the file does", () => {
    assert.match(importParse, /Customer Types/);
    assert.match(importParse, /customer-type/);
    assert.match(importParse, /location\?\.state/);
    assert.match(importParse, /addresses\?\.billing/);
    // 2026-12-10: additional information joined the data-transfer fields, but
    // only a file that CARRIES the column may overwrite it (presence map).
    assert.match(importParse, /const EXTRA_KEYS =/);
    assert.match(importParse, /function parseExtraValue/);
    assert.match(importParse, /mark\('extra', has\(raw, EXTRA_KEYS\)\)/);
    assert.match(service, /customer\.present\?\.includes\('extra'\)/);
    assert.match(service, /normalizeExtraValues\(sectionsForTypes\(schemas, customer\.customerTypes\), customer\.extra \?\? \{\}, \{ enforceRequired: false \}\)/);
  });
});

describe("the UI renders what the Controller authored", () => {
  it("the drawer offers every allowed type and fetches the union schema", () => {
    assert.match(feApi, /export async function getExtraSchema/);
    assert.match(feApi, /export async function getTypeSchemas/);
    assert.match(feApi, /export async function saveTypeSchema/);
    assert.match(feApi, /export async function deleteTypeSchema/);
    assert.match(feTypes, /CustomerSchemaConfig/);
    assert.match(feTypes, /CustomerExtraSchema/);
    assert.match(feDrawer, /getExtraSchema/);
    assert.match(feDrawer, /typeBases/);
    assert.match(feSections, /customerTypes/);
    assert.match(feSections, /union of every selected family/);
    assert.match(feExtraFields, /f\.type === "rows"/);
    assert.match(feExtraFields, /multiselect/);
    assert.match(feExtraFields, /title="Industry Details"/, "Customer Master wraps extras under Industry Details");
    assert.match(feDrawer, /normalizeExtraValues\(extraSections, draft\.extra, \{ enforceRequired: false \}\)/);
    assert.match(feFieldEditor, /Required in field staff form/);
  });

  it("the Sales Controller owns per-type authoring (sections, fields, rows, min/max)", () => {
    assert.match(fePanel, /<CustomerSchemaSection \/>/);
    assert.match(feSchemaPanel, /saveTypeSchema/);
    assert.match(feSchemaPanel, /deleteTypeSchema/);
    assert.match(feSchemaPanel, /ConfirmDialog/);
    assert.match(feSchemaEditor, /setSection|setFld/);
    assert.match(feFieldEditor, /FIELD_TYPES/);
    assert.match(feHelpers, /export const FIELD_TYPES/);
    assert.match(feHelpers, /"rows"/);
  });
});
