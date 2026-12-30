// enquiry-revision-conclude.test.mjs — Guard: a quoted enquiry back in Lead
// Stage for revision has a way back to Quote Stage, and only a complete one
// returns.
//
// Founder ask (2026-12-02): "for under revision enquiries, after revision there
// should be a button that should conclude revision". A revision moves a quoted
// row back to Lead Stage (`sentRevisionAt` marker + `finalized`), and the
// revision scope only counts the lines it opened. Under the 2026-12-24 meaning
// there is no separate "Under revision" status: the row sits in Lead Stage with
// its normal derived status, and the action returns it to Quote Stage.
//
// Pinned here: (1) the conclude verb clears the marker and returns the row to
// Quote Stage; (2) a revision with an undecided NEW line is refused; (3) an
// enquiry whose only undecided lines predate the revision closes; (4) a row
// that has no open revision cannot be concluded; (5) BE and FE agree on what is
// undecided; (6) the sales header actually renders the action and the tracker
// sends the verb; (7) a revised row derives the normal Lead Stage status, never
// an "Under revision" chip, and is never shown as overdue; (8) Management
// Review owns the action too (the desk that reopens a row must be able to
// return it).
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-revision-conclude.test.mjs`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from "./_bundle.mjs";

const { applySentRevision, revisionIncomplete } = await import(
  bundleToFile(join(BACKEND_DIR, "src", "modules", "enquiries", "update-parts", "pure.ts")),
);
const revise = await import(bundleToFile(join(FRONTEND_SRC, "enquiry", "revise.ts"), { alias: { "@": FRONTEND_SRC } }));
const rateState = await import(bundleToFile(join(FRONTEND_SRC, "enquiry", "rate-state.ts"), { alias: { "@": FRONTEND_SRC } }));

const sentCtx = { storedRateStatus: "sent", storedRevision: "", privileged: false };
const revisingCtx = { storedRateStatus: "finalized", storedRevision: "2026-12-02T09:00:00.000Z", privileged: false };

const item = (over = {}) => ({ name: "Line", rates: [{ vendor: "Acme", rate: 100 }], ...over });

describe("conclude revision verb (backend)", () => {
  it("closes an open revision: back to sent, marker cleared, verb never stored", () => {
    const updates = { concludeRevision: true };
    assert.equal(applySentRevision(updates, revisingCtx), null);
    assert.equal(updates.rateStatus, "sent");
    assert.equal(updates.sentRevisionAt, "");
    assert.equal("concludeRevision" in updates, false);
  });

  it("refuses a row that has no open revision", () => {
    const updates = { concludeRevision: true };
    const err = applySentRevision(updates, sentCtx);
    assert.match(String(err), /no open revision/);
    assert.equal(updates.rateStatus, undefined);
  });

  it("reopen still works and neither verb leaks into the stored patch", () => {
    const updates = { reviseSent: true };
    assert.equal(applySentRevision(updates, sentCtx), null);
    assert.equal(updates.rateStatus, "finalized");
    assert.ok(String(updates.sentRevisionAt).length > 0);
    assert.equal("reviseSent" in updates, false);
    assert.equal("concludeRevision" in updates, false);
  });
});

describe("revision scope — only the lines the revision opened must be decided", () => {
  it("refuses while a new, still-unquoted line waits", () => {
    const items = [item({ finalRate: 140 }), item({ finalRate: undefined }), item({ notAvailable: true })];
    assert.equal(revisionIncomplete(items, "finalized"), 1);
  });

  it("closes once every revision line is decided — old partials do not block", () => {
    // The decided line keeps its rate; the new lines are decided by final rate,
    // a quote awaiting no decision is not part of the count, not-available
    // bypasses it, and an open spec ask is a hold the revision cannot clear.
    const items = [
      item({ finalRate: 140 }),
      item({ finalRate: 0 }),
      item({ notAvailable: true }),
      item({ rateAvailable: true }),
      item({ finalRate: 99, loops: [{ id: "l1", kind: "spec", text: "width?", openedBy: "procurement", openedAt: "2026-12-02T00:00:00.000Z", status: "open" }] }),
    ];
    assert.equal(revisionIncomplete(items, "finalized"), -1);
  });

  it("is scoped to a finalize — sent / rates_received keep their own gates", () => {
    const items = [item({ finalRate: undefined })];
    assert.equal(revisionIncomplete(items, "sent"), -1);
    assert.equal(revisionIncomplete(items, "rates_received"), -1);
  });
});

describe("BE ↔ FE mirror (revise.ts ↔ update-parts/pure.ts)", () => {
  const shapes = [
    [item({ finalRate: 140 }), item({ finalRate: undefined })],
    [item({ finalRate: 140 }), item({ notAvailable: true })],
    [item({ rateAvailable: true }), item({ finalRate: 0 })],
    [item({ finalRate: 5, loops: [{ id: "x", kind: "spec", text: "t", openedBy: "procurement", openedAt: "2026-12-02T00:00:00.000Z", status: "open" }] })],
    [item({ finalRate: Number.NaN })],
  ];
  for (const [i, items] of shapes.entries()) {
    it(`agrees on shape #${i}`, () => {
      assert.equal(revise.revisionIncomplete(items), revisionIncomplete(items, "finalized") >= 0);
    });
  }

  it("isUnderRevision reads the marker, not the derived status", () => {
    assert.equal(revise.isUnderRevision({ sentRevisionAt: "2026-12-02T09:00:00.000Z", rateStatus: "finalized" }), true);
    assert.equal(revise.isUnderRevision({ rateStatus: "sent" }), false);
    assert.equal(revise.isUnderRevision(null), false);
  });
});

describe("sales UI exposes the conclusion", () => {
  const header = readFileSync(join(FRONTEND_SRC, "components", "enquiry-detail", "DetailHeader.tsx"), "utf8");
  const detail = readFileSync(join(FRONTEND_SRC, "components", "EnquiryDetail.tsx"), "utf8");
  const tracker = readFileSync(join(FRONTEND_SRC, "components", "EnquiryTracker.tsx"), "utf8");
  const route = readFileSync(join(BACKEND_DIR, "src", "modules", "enquiries", "routes-parts", "io.ts"), "utf8");

  it("the header renders Return to Quote Stage only while revising", () => {
    assert.match(header, /s\.revising && onConcludeRevision/);
    assert.match(header, /Return to Quote Stage/);
    assert.match(header, /disabled=\{revisionPending\.length > 0\}/);
  });

  it("the detail screen confirms before returning and reports the server refusal", () => {
    assert.match(detail, /title="Return to Quote Stage\?"/);
    assert.match(detail, /onConcludeRevision\(selectedEnquiry\.id\)/);
    assert.match(detail, /concludeError/);
    assert.doesNotMatch(detail, /Under revision/);
  });

  it("the tracker sends the verb and the route re-checks the revision scope", () => {
    assert.match(tracker, /concludeRevision: true/);
    assert.match(route, /\(body as any\)\?\.concludeRevision === true/);
    assert.match(route, /revisionIncomplete\(merged, 'finalized'\).*>= 0/s);
  });

  it("a revised row derives the normal Lead Stage status, never an Under revision chip", () => {
    const stateSrc = readFileSync(join(FRONTEND_SRC, "enquiry", "rate-state.ts"), "utf8");
    assert.doesNotMatch(stateSrc, /Under revision/);
    assert.doesNotMatch(header, /Under revision/);
    assert.match(header, /s\.revising \? s\.label/);
    assert.match(header, /tone=\{s\.tone\}/);
    assert.doesNotMatch(header, /awaiting Zoho send/);
    const old = "2026-12-20T00:00:00.000Z";
    const revising = (items) => rateState.enquiryRateState({
      rateStatus: "finalized", quoteStatus: "sent", sentRevisionAt: "2026-12-24T00:00:00.000Z",
      createdAt: old, items,
    });
    const ready = revising([{ name: "A", finalRate: 100 }]);
    assert.equal(ready.revising, true);
    assert.equal(ready.sent, false);
    assert.equal(ready.label, "Rates Ready");
    assert.equal(ready.overdue, null, "a revised row is not overdue since creation");
    assert.equal(revising([{ name: "B", rates: [{ vendor: "V", rate: 5 }] }]).label, "Rating…");
    assert.equal(revising([{ name: "C", rates: [], finalRate: null }]).label, "Awaiting rates");
    assert.equal(revising([{ name: "D", loops: [{ id: "l", kind: "spec", text: "?", openedBy: "procurement", holder: "sales", status: "open", openedAt: old }] }]).label, "Fix Spec");
  });
});

describe("management desk exposes the conclusion", () => {
  const review = readFileSync(join(FRONTEND_SRC, "components", "ManagementReview.tsx"), "utf8");

  it("Management Review closes the revision it opened", () => {
    assert.match(review, /import \{ revisionUndecidedItems \} from "@\/enquiry\/revise"/);
    assert.match(review, /updateEnquiry\(id, \{ concludeRevision: true \} as any\)/);
    assert.match(review, /const revisePending = sel \? revisionUndecidedItems\(sel\.items\) : \[\]/);
    // The enquiry opens in the side drawer (2026-12-07): the button lives there.
    const drawer = readFileSync(join(FRONTEND_SRC, "components", "management-review", "ReviewDrawer.tsx"), "utf8");
    assert.match(review, /<ReviewDrawer[\s\S]*revisePending=\{revisePending\}[\s\S]*onConclude=\{\(\) => \{/);
    assert.match(review, /setReturnReviewQuoteId\(quoteId\)/);
    assert.match(review, /<QuoteReturnReviewDrawer/);
    assert.match(drawer, /disabled=\{p\.concludeBusy \|\| p\.revisePending\.length > 0\}/);
    assert.match(drawer, /\{p\.concludeBusy \? "Returning…" : "Return to Quote Stage"\}/);
    assert.doesNotMatch(drawer, /Under revision/);
  });
});
