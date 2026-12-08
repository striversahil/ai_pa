// dialer-payment-followup.test.mjs — Guard: Business outstanding payment
// follow-up (2026-12-08).
//
// The Controller's daily payment window is RETIRED (same day): a Payment
// Follow up is now a dialer campaign (guard `dialer-campaigns`). This guard
// keeps what stays: who a payment run calls (region overdue, Disputed
// skipped), the drawer section shown only while grossDue > 0, the Lead vs
// Payment call log split, and the situation living in the Debtors store.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from "./_bundle.mjs";

const SRC = join(BACKEND_DIR, "src");
const FE = FRONTEND_SRC;
const read = (p) => readFileSync(p, "utf8");
const pay = await import(bundleToFile(join(SRC, "modules", "dialer", "payment-followup.ts")));

describe("payment picking", () => {
  const row = (over) => ({ customerKey: "k", customerName: "A", phone: "9876543210", region: "R1", grossDue: 100, situation: "", situationRemarks: "", promisedDate: "", ...over });
  it("keeps the region's overdue, non-Disputed clients, one per number, promised first", () => {
    const picked = pay.pickPaymentRows([
      row({ customerKey: "a", phone: "9000000001" }),
      row({ customerKey: "b", phone: "9000000002", promisedDate: "2026-12-08" }),
      row({ customerKey: "c", phone: "9000000003", region: "R2" }),
      row({ customerKey: "d", phone: "9000000004", grossDue: 0 }),
      row({ customerKey: "e", phone: "9000000005", situation: "DISPUTED" }),
      row({ customerKey: "f", phone: "9000000006", situationRemarks: "bill disputed" }),
      row({ customerKey: "g", phone: "+91 90000 00001" }),
    ], "R1", "2026-12-08");
    assert.deepEqual(picked.map((r) => r.customerKey), ["b", "a"]);
  });
});

describe("wiring", () => {
  it("the Controller payment window is gone", () => {
    const pure = read(join(SRC, "modules", "dialer", "pure.ts"));
    const types = read(join(SRC, "modules", "dialer", "types.ts"));
    const queue = read(join(SRC, "modules", "dialer", "queue.ts"));
    for (const src of [pure, types, queue]) {
      assert.doesNotMatch(src, /paymentFollowUp|inPaymentWindow|ensurePaymentMode|DialerPaymentRun/);
    }
    assert.doesNotMatch(read(join(FE, "telecalling", "dialer.ts")), /paymentFollowUp|inPaymentWindow/);
    assert.doesNotMatch(read(join(FE, "components", "telecalling", "auto-dialer", "DialerSettings.tsx")), /paymentFollowUp/);
  });

  it("call log gets a purpose from the queue row only", () => {
    const sync = read(join(SRC, "modules", "dialer", "sync.ts"));
    assert.match(sync, /qrow\?\.purpose/);
    assert.doesNotMatch(sync, /inPaymentWindow/);
    assert.match(read(join(SRC, "modules", "dialer", "customer-calls.ts")), /purpose/);
  });

  it("master drawer endpoints bridge to the debtors store", () => {
    const r = read(join(SRC, "worker", "routes", "master-data.ts"));
    assert.match(r, /\/customers\/:id\/outstanding/);
    assert.match(r, /\/customers\/:id\/ledger/);
    assert.match(r, /\/customers\/:id\/situation/);
    // The live-agent gate lives in the shared record-access helper (core-log, 2026-12-08).
    assert.match(r, /requireRecordView/);
    assert.match(read(join(SRC, "worker", "routes", "master-data-access.ts")), /callViewer/);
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
    const sections = read(join(FE, "components", "master-data", "customer-drawer", "Sections.tsx"));
    assert.match(sections, /<BusinessOutstanding customerId=\{detail\.id\}/);
    assert.ok(sections.indexOf("BusinessOutstanding customerId") > sections.indexOf("<BusinessHistorySection"),
      "Business outstanding must sit below Business history");
    const log = read(join(FE, "components", "telecalling", "auto-dialer", "CustomerCallLog.tsx"));
    assert.match(log, /Payment log/);
  });
});
