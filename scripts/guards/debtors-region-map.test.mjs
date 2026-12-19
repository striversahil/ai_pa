// debtors-region-map.test.mjs — Guard: the debtors book takes its region from
// the Sales Customer Master (2026-12-04).
//
// The founder asked for every debtors client to be mapped to the Sales
// Customer Master with the same fuzzy name matching the enquiry desk uses, and
// for new clients to map automatically. Locks:
//   pure  → zone → regionForZone → R1–R4 (International has no R-key)
//   pure  → phone/email only win with name affinity (shared switchboards
//           never move a client to an unrelated firm)
//   pure  → exact / stripped / compact / fuzzy tiers; fuzzy needs a rare
//           token or a location hit; ambiguous + suggested never apply
//   pure  → international clears the region instead of guessing
//   store → ensureCustomers preloads ONCE, only for rows needing a region,
//           seeds regionSource and never touches a manual row
//   routes→ GET/POST /customers/regions open to any tracker viewer
//   FE    → Region map tab mounts the panel for any tracker viewer + api helpers exist
//   mig   → 0206 provenance columns + 0207 backfill exist
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from "./_bundle.mjs";

const SRC = join(BACKEND_DIR, "src");
const FE = FRONTEND_SRC;
const read = (p) => readFileSync(p, "utf8");

const { buildRegionIndex, resolveRegion } = await import(
  bundleToFile(join(SRC, "automations", "debtors-tracker", "region-map-parts", "pure.ts")),
);
const { regionForZone } = await import(
  bundleToFile(join(SRC, "modules", "customer-push", "pure.ts")),
);

const master = (over = {}) => ({
  id: "m1", companyName: "", displayName: "", region: "", zone: "", state: "", city: "",
  phones: [], emails: [], ...over,
});

describe("zone → region", () => {
  it("maps the five master zones, International has no R-key", () => {
    assert.equal(regionForZone("North"), "R1");
    assert.equal(regionForZone("Central"), "R2");
    assert.equal(regionForZone("East"), "R3");
    assert.equal(regionForZone("West & South"), "R4");
    assert.equal(regionForZone("International"), "");
    assert.equal(regionForZone("north"), "R1");
  });
});

describe("name tiers", () => {
  const idx = buildRegionIndex([
    master({ id: "a", companyName: "Alpha Foods Pvt Ltd", region: "R1", zone: "North" }),
    master({ id: "b", companyName: "Realgrain Foods", region: "R2", zone: "Central" }),
    master({ id: "c", companyName: "Donthi Roller Flour Mills (KA) Mysore", region: "R4", zone: "West & South", state: "Karnataka", city: "Mysore" }),
    master({ id: "d", companyName: "MANGALA AGRO FOODS", region: "R2", zone: "Central" }),
  ]);

  it("maps an exact normalized name", () => {
    const identical = resolveRegion({ customerName: "Alpha Foods Pvt Ltd" }, idx);
    assert.equal(identical.kind, "exact");
    assert.equal(identical.region, "R1");
    const short = resolveRegion({ customerName: "Alpha Foods" }, idx);
    assert.equal(short.kind, "stripped");
    assert.equal(short.region, "R1");
  });

  it("maps a spacing variant (compact tier)", () => {
    const m = resolveRegion({ customerName: "Real Grain Foods" }, idx);
    assert.equal(m.kind, "compact");
    assert.equal(m.region, "R2");
  });

  it("maps a fuzzy name when the shared tokens/trigrams are strong", () => {
    const m = resolveRegion({ customerName: "DONTHI ROLLER FLOUR MILL" }, idx);
    assert.equal(m.kind, "fuzzy");
    assert.equal(m.region, "R4");
    assert.ok(m.score >= 0.75, `score ${m.score}`);
  });

  it("keeps a weak variant as a suggestion, never a region", () => {
    const m = resolveRegion({ customerName: "Mangla Agro Foods" }, idx);
    assert.equal(m.kind, "suggested");
    assert.equal(m.region, "");
    assert.ok(m.candidates.length > 0);
    assert.equal(m.candidates[0].region, "R2");
  });
});

describe("phone/email need name affinity", () => {
  const idx = buildRegionIndex([
    master({ id: "s", companyName: "Beta Corp", region: "R3", zone: "East", phones: ["+919876543210"] }),
  ]);

  it("maps a shared number only when the name agrees", () => {
    const hit = resolveRegion({ customerName: "Beta Corp", phone: "9876543210" }, idx);
    assert.equal(hit.kind, "phone");
    assert.equal(hit.region, "R3");
  });

  it("never moves an unrelated firm on a shared switchboard number", () => {
    const miss = resolveRegion({ customerName: "Gamma Traders", phone: "9876543210" }, idx);
    assert.equal(miss.region, "");
    assert.notEqual(miss.kind, "phone");
  });
});

describe("unanimity and international", () => {
  it("refuses to guess when two masters disagree on the region", () => {
    const idx = buildRegionIndex([
      master({ id: "n", companyName: "Same Name Co", region: "R1", zone: "North" }),
      master({ id: "k", companyName: "Same Name Co", region: "R2", zone: "Central" }),
    ]);
    const m = resolveRegion({ customerName: "Same Name Co" }, idx);
    assert.equal(m.kind, "ambiguous");
    assert.equal(m.region, "");
  });

  it("clears the region for an International-only client", () => {
    const idx = buildRegionIndex([
      master({ id: "i", companyName: "Overseas Buyer", zone: "International" }),
    ]);
    const m = resolveRegion({ customerName: "Overseas Buyer" }, idx);
    assert.equal(m.kind, "international");
    assert.equal(m.region, "");
  });

  it("prefers the regional row when the same name is also International", () => {
    // The international row has no R-key, so only the regional row is a
    // region vote — the client still resolves to that region, never guessed
    // from the International seat.
    const idx = buildRegionIndex([
      master({ id: "i", companyName: "Mixed Buyer", zone: "International" }),
      master({ id: "r", companyName: "Mixed Buyer", region: "R1", zone: "North" }),
    ]);
    const m = resolveRegion({ customerName: "Mixed Buyer" }, idx);
    assert.equal(m.kind, "exact");
    assert.equal(m.region, "R1");
  });
});

describe("wiring", () => {
  const customers = read(join(SRC, "automations", "debtors-tracker", "customers.ts"));
  const routes = read(join(SRC, "worker", "routes", "debtors-tracker.ts"));
  const store = read(join(SRC, "automations", "debtors-tracker", "region-map-parts", "store.ts"));
  const feApi = read(join(FE, "debtors-tracker", "api.ts"));
  const fePanel = join(FE, "components", "debtors-tracker", "RegionMapPanel.tsx");
  const feDashboard = read(join(FE, "components", "DebtorsTrackerDashboard.tsx"));

  it("ensureCustomers preloads the master once, only for rows needing a region", () => {
    assert.ok(/needsRegion/.test(customers), "needsRegion gate missing");
    assert.ok(/loadMasterRegionIndex\(\)/.test(customers), "master preload missing");
    assert.ok(/regionSource !== .manual./.test(customers), "manual rows must be preserved");
    assert.equal((customers.match(/loadMasterRegionIndex\(\)/g) ?? []).length, 1, "preload must run once per call");
  });

  it("resolution never overwrites a manual row unless asked", () => {
    assert.ok(/includeManual/.test(store), "includeManual escape missing");
    assert.ok(/isConfidentKind/.test(store), "confidence gate missing");
  });

  it("opens region review + remap to every tracker viewer", () => {
    assert.ok(/customers\/regions/.test(routes), "review route missing");
    assert.ok(/customers\/regions\/remap/.test(routes), "remap route missing");
    assert.ok(/regionMapState/.test(routes) && /remapDebtorRegions/.test(routes), "route handlers missing");
    const start = routes.indexOf("customers/regions");
    const end = routes.indexOf("CRM situation", start);
    const block = routes.slice(start, end > start ? end : undefined);
    assert.ok(/requireTrackerRead/.test(block), "tracker viewer gate missing");
    assert.ok(!/requireAccountsScope/.test(block), "region endpoints must not stay accounts-only");
    assert.ok(/TRACKER_EDITABLE_FIELDS/.test(routes), "tracker viewers must be able to edit the region field");
    const contactBlock = routes.slice(routes.indexOf("customers/contact"), start);
    assert.ok(/\['phone', 'email', 'region', 'notes'\]/.test(contactBlock), "contact region must be open to tracker viewers");
  });

  it("frontend api + panel are wired for every tracker viewer", () => {
    assert.ok(/getRegionMap|remapDebtorRegions/.test(feApi), "api helpers missing");
    assert.ok(/TRACKER_EDITABLE_FIELDS/.test(feApi), "tracker editable fields mirror missing");
    assert.ok(existsSync(fePanel), "RegionMapPanel.tsx missing");
    assert.ok(/RegionMapPanel/.test(feDashboard), "panel not mounted in the dashboard");
    assert.ok(/key: "regions"/.test(feDashboard), "Region map tab missing");
  });

  it("migrations add the provenance and the backfill", () => {
    const m206 = read(join(BACKEND_DIR, "migrations", "0206_debtors_region_provenance.sql"));
    for (const col of ["regionSource", "regionMatchKind", "regionScore", "masterCustomerId", "masterName", "regionCandidatesJson", "regionMatchedAt"]) {
      assert.ok(m206.includes(`"${col}"`), `${col} missing from 0206`);
    }
    assert.ok(existsSync(join(BACKEND_DIR, "migrations", "0207_debtors_region_backfill_20261204.sql")), "0207 backfill missing");
  });
});
