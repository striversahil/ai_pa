// client-link.test.mjs — Guard: enquiries + open estimates name their Customer
// Master account (2026-12-08, mig 0217).
//
// Founder request: every new enquiry must map to a Customer Master account, or
// request a new one that a team lead / the sales head approves; open Zoho
// estimates (sent + draft) are mapped automatically with the global matcher,
// concluded ones (accepted / declined) are never back-mapped; campaigns read
// that link (phone + Business History / Outstanding); team leads get Manual
// push for their regions; team leads and the sales head can be campaign callers.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const SRC = join(BACKEND_DIR, "src");
const read = (...p) => readFileSync(join(...p), "utf8");

describe("schema", () => {
  it("0217 keeps links outside the Zoho-synced Estimate row", () => {
    const sql = read(BACKEND_DIR, "migrations", "0217_client_link.sql");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS ClientLink/);
    assert.match(sql, /PRIMARY KEY \(kind, refId\)/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS ClientAccountRequest/);
    assert.doesNotMatch(sql, /ALTER TABLE Estimate/);
  });
});

describe("new enquiry must name its account", () => {
  const route = read(SRC, "worker", "routes", "enquiries.ts");
  it("the link is validated BEFORE the enquiry is created and applied after", () => {
    const plan = route.indexOf("planClientLink(c.env.DB, body?.clientLink)");
    const create = route.indexOf("EnquiryRoutes.enquiryCreate(createEnquiryStore(c.env, auditActor(me)), me, body)");
    const apply = route.indexOf("applyClientLink(c.env.DB, newId, linkPlan, me)");
    assert.ok(plan > 0 && create > plan && apply > create);
  });
  it("a request needs the mandatory contact facts and never duplicates an existing account", () => {
    const svc = read(SRC, "modules", "client-link", "service.ts");
    assert.match(svc, /Pick the client's account from Customer Master, or request a new account/);
    assert.match(svc, /validateAccountMandatory/);
    assert.match(svc, /is already in Customer Master — pick it/);
    assert.match(svc, /=== 'team_lead'/);
  });
  it("approval is the region's team lead or the sales head; reject needs a note", () => {
    const svc = read(SRC, "modules", "client-link", "service.ts");
    assert.match(svc, /canManageRegion\(access, req\.region\)/);
    assert.match(svc, /createCustomer\(/);
    assert.match(svc, /Say why — the agent sees this note/);
  });
  it("the form blocks a create with no account", () => {
    const modal = read(FRONTEND_SRC, "components", "EnquiryModal.tsx");
    assert.match(modal, /<ClientAccountPicker/);
    assert.match(modal, /clientLinkError\(clientLink\)/);
    const view = read(FRONTEND_SRC, "components", "master-data", "MasterDataView.tsx");
    assert.match(view, /<RequestsTab/);
    assert.match(view, /<TabBar/);
    assert.match(view, /useMasterRequests/);
    const requestsTab = read(FRONTEND_SRC, "components", "master-data", "master-data-view", "RequestsTab.tsx");
    assert.match(requestsTab, /<AccountRequestsPanel/);
    assert.match(requestsTab, /<ChangeRequestsPanel/);
  });
});

describe("open estimates are mapped; concluded ones are not", () => {
  const est = read(SRC, "modules", "client-link", "estimates.ts");
  it("scans sent + draft only", () => {
    assert.match(est, /e\.status IN \('sent','draft'\)/);
    assert.doesNotMatch(est, /status IN \([^)]*(accepted|declined)/);
  });
  it("evidence ladder: enquiry link → segment decision → global matcher", () => {
    const a = est.indexOf("matchKind: 'enquiry'");
    const b = est.indexOf("matchKind: 'segment'");
    const c = est.indexOf("resolveRegion(");
    assert.ok(a > 0 && b > a && c > b);
  });
  it("the Zoho sync maps new estimates off the response path", () => {
    const route = read(SRC, "worker", "routes", "estimates.ts");
    assert.match(route, /mapOpenEstimates\(c\.env\.DB\)/);
  });
});

describe("campaigns use the link", () => {
  it("estimate follow up reads estimateId (not e.id), open statuses and the master phone", () => {
    const sel = read(SRC, "modules", "campaigns", "select.ts");
    assert.match(sel, /m\.estimateId = e\.estimateId/);
    assert.doesNotMatch(sel, /SELECT e\.id,/);
    assert.match(sel, /LEFT JOIN ClientLink l ON l\.kind = 'estimate'/);
    assert.match(sel, /e\.status IN \('sent','draft'\)/);
  });
  it("payment follow up falls back to the Customer Master phone", () => {
    const eng = read(SRC, "modules", "campaigns", "engine.ts");
    assert.match(eng, /masterPhonesFor\(db, phoneless\)/);
  });
  it("team leads and the sales head can be callers", () => {
    const store = read(SRC, "modules", "campaigns", "store.ts");
    assert.match(store, /role: 'team_lead'/);
    assert.match(store, /role: 'sales_head'/);
    const svc = read(SRC, "modules", "campaigns", "service.ts");
    assert.match(svc, /regionCallers\(db, c\.region\)/);
  });
});

describe("manual push for team leads", () => {
  it("the push routes gate by region, not sales-manager only", () => {
    const route = read(SRC, "worker", "routes", "customer-push.ts");
    assert.doesNotMatch(route, /requireSalesManager/);
    assert.match(route, /canManageRegion\(access/);
    const panel = read(FRONTEND_SRC, "components", "campaigns", "CampaignsPanel.tsx");
    assert.match(panel, /canCreate \? \[\{ key: "push", label: "Manual push" \}\]/);
    assert.match(panel, /<CustomerPushSection regions=/);
  });
});
