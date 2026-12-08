// dialer-campaigns.test.mjs — Guard: Sales → Campaigns (2026-12-08).
//
// Locks the founder request: timed, repeating dialer campaigns (Lead
// Generation / Payment Follow up / Estimate Follow up) run inside an IST
// window on their repeat days; Lead Generation follows the field-staff route
// (district sequence) or business value; a per-campaign disconnect limit; the
// tab is sales head + team leads only; manual push moved into Campaigns.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from "./_bundle.mjs";

const SRC = join(BACKEND_DIR, "src");
const CAMP = join(SRC, "modules", "campaigns");
const read = (p) => readFileSync(p, "utf8");
const pure = await import(bundleToFile(join(CAMP, "pure.ts")));
const route = await import(bundleToFile(join(CAMP, "route.ts")));

const base = {
  id: "c1", name: "Test", kind: "lead_gen", status: "active", region: "R1", agents: [], clientTypes: [],
  strategy: "route", dailyQuota: 50, maxDisconnects: 3, windowStart: "10:00", windowEnd: "12:00",
  repeatKind: "daily", repeatEvery: 1, weekdays: [], startDate: "2026-12-08", endDate: null, cycle: 1,
};

describe("schedule", () => {
  it("every_n = 2 runs on alternate days from the start date", () => {
    const c = { ...base, repeatKind: "every_n", repeatEvery: 2 };
    assert.equal(pure.isRunDay(c, "2026-12-08"), true);
    assert.equal(pure.isRunDay(c, "2026-12-09"), false);
    assert.equal(pure.isRunDay(c, "2026-12-10"), true);
    assert.equal(pure.isRunDay(c, "2026-12-07"), false);
  });
  it("weekdays and end date", () => {
    const c = { ...base, repeatKind: "weekdays", weekdays: [1], endDate: "2026-12-31" }; // Mondays
    assert.equal(pure.isRunDay(c, "2026-12-14"), true);
    assert.equal(pure.isRunDay(c, "2026-12-15"), false);
    assert.equal(pure.isRunDay(c, "2027-01-04"), false);
  });
  it("the window is IST and half-open", () => {
    assert.equal(pure.isLive(base, new Date("2026-12-08T04:29:00Z")), false); // 09:59 IST
    assert.equal(pure.isLive(base, new Date("2026-12-08T04:30:00Z")), true);  // 10:00
    assert.equal(pure.isLive(base, new Date("2026-12-08T06:30:00Z")), false); // 12:00
    assert.equal(pure.isLive({ ...base, status: "paused" }, new Date("2026-12-08T05:00:00Z")), false);
  });
  it("overlapping windows for a shared agent collide", () => {
    const b = { ...base, id: "c2", windowStart: "11:00", windowEnd: "13:00" };
    assert.equal(pure.schedulesCollide(base, b, ["a1"], ["a1"]), true);
    assert.equal(pure.schedulesCollide(base, b, ["a1"], ["a2"]), false);
    assert.equal(pure.schedulesCollide(base, { ...b, windowStart: "12:00" }, ["a1"], ["a1"]), false);
  });
  it("validation names the field", () => {
    assert.throws(() => pure.normalizeCampaign({ ...base, windowStart: "13:00" }), /end after/);
    assert.throws(() => pure.normalizeCampaign({ ...base, region: "R9" }), /region/);
    assert.throws(() => pure.normalizeCampaign({ ...base, repeatKind: "weekdays", weekdays: [] }), /weekday/);
    assert.equal(pure.normalizeCampaign({ ...base, maxDisconnects: 99 }).maxDisconnects, pure.DISCONNECT_MAX);
    assert.equal(pure.normalizeCampaign({ ...base, kind: "payment", dailyQuota: 80 }).dailyQuota, 0);
  });
  it("a number always lands on the same agent", () => {
    assert.equal(pure.agentForNumber("+91 98765 43210", ["a", "b", "c"]), pure.agentForNumber("9876543210", ["a", "b", "c"]));
  });
});

describe("field route", () => {
  it("the bundled route is the founder's file, byte for byte", () => {
    assert.equal(
      read(join(CAMP, "route-districts.json")),
      read(join(REPO_ROOT, "resources", "json", "field_route_districts_by_region.json")),
    );
  });
  it("ranks by first occurrence and resolves city spellings", () => {
    const north = route.routeFor("North");
    assert.ok(north.length > 0);
    assert.equal(route.routeRank("North", north[0], ""), 0);
    assert.equal(route.routeRank("North", "", "nowhere-town"), Infinity);
  });
});

describe("wiring", () => {
  it("the dialer queue is switched by campaign id", () => {
    const q = read(join(SRC, "modules", "dialer", "queue.ts"));
    assert.match(q, /ensureCampaignMode/);
    assert.match(q, /q\.campaignId = \?/);
    assert.match(q, /campaignAttemptCap/);
    assert.match(q, /liveCampaignByAgent/);
  });
  it("migration 0216 adds the tables and the queue column", () => {
    const sql = read(join(BACKEND_DIR, "migrations", "0216_dialer_campaigns.sql"));
    assert.match(sql, /CREATE TABLE IF NOT EXISTS DialerCampaign /);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS DialerCampaignRun/);
    assert.match(sql, /ALTER TABLE DialerQueue ADD COLUMN campaignId/);
  });
  it("lead generation orders by route rank then business value", () => {
    const s = read(join(CAMP, "select.ts"));
    assert.match(s, /routeRank/);
    assert.match(s, /valuePaise/);
    assert.match(s, /customerTypeBase IN/);
  });
  it("the tab is sales head + team leads; manual push moved out of the Controller", () => {
    assert.match(read(join(FRONTEND_SRC, "sales", "tabs.ts")), /key: "campaigns"/);
    assert.match(read(join(CAMP, "access.ts")), /team_lead/);
    assert.match(read(join(FRONTEND_SRC, "components", "campaigns", "CampaignsPanel.tsx")), /CustomerPushSection/);
    assert.doesNotMatch(read(join(FRONTEND_SRC, "components", "SalesControllerPanel.tsx")), /CustomerPushSection/);
    assert.match(read(join(SRC, "worker.ts")), /registerCampaignRoutes\(app\)/);
  });
});
