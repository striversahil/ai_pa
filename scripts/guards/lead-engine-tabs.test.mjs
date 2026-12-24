// Guard: Sales Lead Engine horizontal lenses + the rates-ready / markup fixes
// (founder asks 2026-12-17).
//  - The pending list splits into All · Fix Spec (red item count) · Rates Ready
//    · Queries; the old Queries pane is gone.
//  - "Rates Ready" uses the SAME gate as the "Create quotation" button, so a
//    finalized row with a ₹0 / undecided line can never claim ready; a quoted
//    row back in Lead Stage for revision is ready once every revision line is
//    decided (Sales can then return it to Quote Stage).
//  - Itemwise pending chips render on the row; the "not available" badge no
//    longer masks Fix Spec.
//  - The management query context prints the markup PERCENT (derived from the
//    stored rupee amount), not the amount with a % sign.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FRONTEND_SRC, bundleToFile } from "./_bundle.mjs";

const lf = await import(bundleToFile(join(FRONTEND_SRC, "enquiry", "lead-filter.ts"), { alias: { "@": FRONTEND_SRC } }));
const read = (p) => readFileSync(join(FRONTEND_SRC, p), "utf8");

const specLoop = { id: "l1", kind: "spec", text: "wrong size", openedBy: "procurement", holder: "sales", status: "open", openedAt: "2026-12-17T05:00:00.000Z" };
const openThreadItem = { name: "Belt" };
const queryMap = new Map([["q", 3]]);

describe("lead engine filters", () => {
  it("Fix Spec counts the pending ITEMS on open spec loops", () => {
    const row = { items: [{ loops: [specLoop] }, { loops: [] }, { loops: [specLoop] }] };
    assert.equal(lf.hasFixSpec(row), true);
    assert.equal(lf.fixSpecItemCount(row), 2);
    assert.equal(lf.hasFixSpec({ items: [openThreadItem] }), false);
  });

  it("a stranded spec loop on a bypassed item is NOT Fix Spec", () => {
    // Live 2026-12-18: No 5 - 16 DEC TL (all rateAvailable) and No 3 - 17 DEC
    // TL (notAvailable) sat in Fix Spec with no visibly flagged item.
    const bypassed = { items: [
      { loops: [specLoop], rateAvailable: true },
      { loops: [specLoop], notAvailable: true },
      { loops: [specLoop], internalRates: true },
    ] };
    assert.equal(lf.hasFixSpec(bypassed), false);
    assert.equal(lf.fixSpecItemCount(bypassed), 0);
    const mixed = { items: [{ loops: [specLoop], rateAvailable: true }, { loops: [specLoop] }] };
    assert.equal(lf.fixSpecItemCount(mixed), 1, "only the non-bypassed line counts");
  });

  it("Rates Ready is the Create-quotation gate, not the finalized header flag", () => {
    assert.equal(lf.isRatesReady({ rateStatus: "finalized", items: [{ finalRate: 100 }] }), true);
    // ₹0 decided line: header says finalized, but nothing can be quoted.
    assert.equal(lf.isRatesReady({ rateStatus: "finalized", items: [{ finalRate: 0, rates: [{ rate: 0 }] }] }), false);
    // Already has a local quote: the affordance hides.
    assert.equal(lf.isRatesReady({ rateStatus: "finalized", quoteStatus: "sent", items: [{ finalRate: 100 }] }), false);
    // Quoted row back in Lead Stage for revision: ready only when every
    // revision line is decided.
    const rev = { rateStatus: "finalized", quoteStatus: "sent", sentRevisionAt: "2026-12-24T00:00:00.000Z" };
    assert.equal(lf.isRatesReady({ ...rev, items: [{ finalRate: 100 }] }), true);
    assert.equal(lf.isRatesReady({ ...rev, items: [{ rates: [{ vendor: "V", rate: 5 }], finalRate: null }] }), false);
    assert.equal(lf.isRatesReady({ ...rev, items: [] }), false);
  });

  it("filters rows and counts each lens", () => {
    const rows = [
      { id: "a", items: [{ finalRate: 100 }], rateStatus: "finalized" },
      { id: "b", items: [{ loops: [specLoop] }] },
      { id: "q", items: [] },
    ];
    assert.equal(lf.rowMatchesLeadFilter(rows[1], "fixspec", queryMap), true);
    assert.equal(lf.rowMatchesLeadFilter(rows[0], "ratesready", queryMap), true);
    assert.equal(lf.rowMatchesLeadFilter(rows[2], "queries", queryMap), true);
    assert.equal(lf.filterLeadRows(rows, "queries", queryMap).length, 1);
    const counts = lf.leadFilterCounts(rows, queryMap);
    assert.equal(counts.all, 3);
    assert.equal(counts.fixspec, 1);
    assert.equal(counts.ratesready, 1);
    assert.equal(counts.queries, 3);
  });
});

describe("lead engine UI wiring", () => {
  it("the panel no longer mounts a Queries inbox", () => {
    const panel = read("components/lead-engine/LeadEnginePanel.tsx");
    assert.doesNotMatch(panel, /ThreadInbox/);
    assert.doesNotMatch(panel, /useDeskInbox/);
    assert.match(panel, /label: "Enquiries"/);
    assert.match(panel, /label: "Quick Capture"/);
  });

  it("the list renders the four lenses and the detail uses the shared gate", () => {
    const list = read("components/EnquiryList.tsx");
    assert.match(list, /label: "All"/);
    assert.match(list, /label: "Fix Spec"[^\n]*tone: "danger"/);
    assert.match(list, /label: "Rates Ready"/);
    assert.match(list, /label: "Queries"/);
    assert.match(read("components/EnquiryDetail.tsx"), /canCreateQuote\(selectedEnquiry\)/);
  });

  it("the not-available badge was removed and Fix Spec outranks Not Available", () => {
    assert.doesNotMatch(read("components/EnquiryRowItem.tsx"), /notAvailableCount/);
    const st = read("enquiry/rate-state.ts");
    assert.ok(st.indexOf('["Fix Spec"') < st.indexOf('["Not Available"'), "Fix Spec must be checked first");
    assert.match(st, /finalized \? \["Needs rate"/);
  });

  it("the management query context derives the markup percentage", () => {
    const facts = read("components/management-rates-panel/ItemPriceFacts.tsx");
    assert.match(facts, /marginFromFinal\(/);
    assert.match(facts, /round2\(markupPct\)/);
    assert.doesNotMatch(facts, /it\.markup\}%/);
  });

  it("management prices a no-rate line directly (no vendor-rate block)", () => {
    const panel = read("components/ManagementRatesPanel.tsx");
    assert.doesNotMatch(panel, /Or add a vendor rate here to finalize against a quote instead/);
    // The "no procurement rates" branch no longer offers to add/finalize a
    // vendor rate; management uses the direct final-price input. The separate
    // internal-rate path ("Add internal rate") stays.
    assert.doesNotMatch(panel, /submitLabel="Add rate & finalize"/);
    assert.doesNotMatch(panel, /Adds a vendor rate as your final source/);
    // Markup/discount editor only when a POSITIVE vendor rate exists (a ₹0
    // row has nothing to mark up → direct final price instead).
    assert.match(panel, /const hasVendorRate = vendorRates\.length > 0/);
    assert.match(panel, /\{!hasVendorRate \? \(/);
    // The bottom markup/discount editor is also gated on a positive vendor
    // rate (or a locked/committed item) — no markup controls on a no-rate line.
    assert.match(panel, /\(hasVendorRate \|\| isItemLocked\) &&/);
    assert.match(panel, /!isItemLocked && hasVendorRate && <StepLabel n=\{2\}/);
  });
});