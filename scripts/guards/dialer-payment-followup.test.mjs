// dialer-payment-followup.test.mjs — Guard: Business outstanding payment
// follow-up in the Auto Dialer (2026-12-08).
//
// Locks the founder request: a daily IST window switches every paired phone
// from pushed leads to its region's overdue debtors (≥3 tries, Disputed
// skipped), the drawer section shows only while grossDue > 0, the call log
// splits Lead vs Payment, and the situation is the Debtors Tracker's store.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from "./_bundle.mjs";

const SRC = join(BACKEND_DIR, "src");
const FE = FRONTEND_SRC;
const read = (p) => readFileSync(p, "utf8");
const pure = await import(bundleToFile(join(SRC, "modules", "dialer", "pure.ts")));

const cfg = pure.normalizeConfig({
  paymentFollowUpEnabled: true,
  paymentFollowUpStart: "16:00",
  paymentFollowUpEnd: "17:00",
  retryMax: 1,
});

describe("payment window", () => {
  it("is IST-only and half-open [start, end)", () => {
    assert.equal(pure.inPaymentWindow(cfg, new Date("2026-12-08T10:29:00Z")), false);
    assert.equal(pure.inPaymentWindow(cfg, new Date("2026-12-08T10:30:00Z")), true);
    assert.equal(pure.inPaymentWindow(cfg, new Date("2026-12-08T11:29:00Z")), true);
    assert.equal(pure.inPaymentWindow(cfg, new Date("2026-12-08T11:30:00Z")), false);
  });

  it("rejects a backwards window", () => {
    assert.throws(() => pure.normalizeConfig({ paymentFollowUpStart: "18:00", paymentFollowUpEnd: "17:00" }));
    assert.throws(() => pure.normalizeConfig({ paymentFollowUpStart: "4pm", paymentFollowUpEnd: "17:00" }));
  });
});

describe("payment attempts", () => {
  it("keeps at least 3 not-connected tries even when retryMax is 1", () => {
    assert.equal(pure.paymentAttemptCap(cfg), 3);
    assert.equal(pure.queueOutcome(cfg, "BUSY", 2, null, 0, 0, 3).status, "pending");
    assert.equal(pure.queueOutcome(cfg, "BUSY", 3, null, 0, 0, 3).status, "unreachable");
    assert.equal(pure.queueOutcome(cfg, "BUSY", 3, null, 0, 0).status, "unreachable");
  });
});

describe("wiring", () => {
  const mig = join(BACKEND_DIR, "migrations", "0211_dialer_payment_followup.sql");
  it("adds the purpose columns, indexes and one-run-per-day marker", () => {
    assert.ok(existsSync(mig));
    const sql = read(mig);
    assert.match(sql, /DialerQueue[\s\S]*purpose/);
    assert.match(sql, /DeviceCall[\s\S]*purpose/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS DialerPaymentRun/);
  });

  it("queue reads/writes purpose and caps payment attempts", () => {
    const q = read(join(SRC, "modules", "dialer", "queue.ts"));
    assert.match(q, /ensurePaymentMode/);
    assert.match(q, /q\.purpose = \?/);
    assert.match(q, /paymentAttemptCap/);
    assert.match(q, /NOT LIKE 'payment:%'/);
    assert.match(q, /DELETE FROM DialerPaymentRun/);
    assert.match(q, /purpose = \?/);
  });

  it("payment rows come from the debtors book, region-scoped and Disputed-free", () => {
    const p = read(join(SRC, "modules", "dialer", "payment-followup.ts"));
    assert.match(p, /grossDue/);
    assert.match(p, /DISPUTED/);
    assert.match(p, /row\.region/);
    assert.match(p, /DialerPaymentRun/);
    assert.match(p, /status = 'recalled'/);
  });

  it("call log gets a purpose from the queue row", () => {
    assert.match(read(join(SRC, "modules", "dialer", "sync.ts")), /qrow\?\.purpose/);
    assert.match(read(join(SRC, "modules", "dialer", "customer-calls.ts")), /purpose/);
  });

  it("master drawer endpoints bridge to the debtors store", () => {
    const r = read(join(SRC, "worker", "routes", "master-data.ts"));
    assert.match(r, /\/customers\/:id\/outstanding/);
    assert.match(r, /\/customers\/:id\/ledger/);
    assert.match(r, /\/customers\/:id\/situation/);
    assert.match(r, /callViewer/);
    assert.match(read(join(SRC, "modules", "master-data", "outstanding.ts")), /updateCustomerSituation/);
  });

  it("new remark clients go through the region mapper, never a raw create", () => {
    const remarks = read(join(SRC, "automations", "debtors-tracker", "remarks.ts"));
    assert.match(remarks, /ensureCustomers/);
    assert.doesNotMatch(remarks, /paymentCustomer\.create/);
  });

  it("drawer section is gated on grossDue and offers ledger + situation", () => {
    const fe = read(join(FE, "components", "master-data", "BusinessOutstanding.tsx"));
    assert.match(fe, /grossDue/);
    assert.match(fe, /getMasterLedger/);
    assert.match(fe, /saveMasterSituation/);
    // Mounted by the record body, directly under the year-wise Business history.
    const sections = read(join(FE, "components", "master-data", "customer-drawer", "Sections.tsx"));
    assert.match(sections, /<BusinessOutstanding customerId=\{detail\.id\}/);
    assert.ok(sections.indexOf("BusinessOutstanding customerId") > sections.indexOf("<BusinessHistorySection"),
      "Business outstanding must sit below Business history");
    const log = read(join(FE, "components", "telecalling", "auto-dialer", "CustomerCallLog.tsx"));
    assert.match(log, /Payment log/);
  });
});