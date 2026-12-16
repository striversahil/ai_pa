// enquiry-revision-conclude.test.mjs — Guard: an under-revision enquiry has a
// way OUT, and only a complete one closes.
//
// Founder ask (2026-12-02): "for under revision enquiries, after revision there
// should be a button that should conclude revision". Reopening for revision
// drops a sent row to `finalized` + `sentRevisionAt`, and NOTHING closed it
// again: the only path back to Sent was Management Review, so sales sat on an
// "Under revision" row forever. The trap inside the fix: the enquiry-level
// finalize gate counts EVERY loop item, so a revision that appends one line is
// refused while the lines already decided on the original send are re-counted.
//
// Pinned here: (1) the conclude verb clears the marker and re-sends; (2) a
// revision with an undecided NEW line is refused; (3) an enquiry whose only
// undecided lines predate the revision closes; (4) a row that is not revising
// cannot be concluded; (5) BE and FE agree on what is undecided; (6) the
// sales header actually renders the button and the tracker sends the verb;
// (7) the state chip never reads `finalized` while a revision is open — the
// marker outranks the stored rateStatus; (8) Management Review owns the
// conclude too (the desk that reopens a row must be able to close it).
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

const sentCtx = { storedRateStatus: "sent", storedRevision: "", storedZohoStatus: "sent", privileged: false };
const revisingCtx = { storedRateStatus: "finalized", storedRevision: "2026-12-02T09:00:00.000Z", storedZohoStatus: "sent", privileged: false };

const item = (over = {}) => ({ name: "Line", rates: [{ vendor: "Acme", rate: 100 }], ...over });

describe("conclude revision verb (backend)", () => {
  it("closes an open revision: back to sent, marker cleared, verb never stored", () => {
    const updates = { concludeRevision: true };
    assert.equal(applySentRevision(updates, revisingCtx), null);
    assert.equal(updates.rateStatus, "sent");
    assert.equal(updates.sentRevisionAt, "");
    assert.equal("concludeRevision" in updates, false);
  });

  it("refuses a row that is not under revision", () => {
    const updates = { concludeRevision: true };
    const err = applySentRevision(updates, sentCtx);
    assert.match(String(err), /not under revision/);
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

  it("the header renders Conclude revision only while revising", () => {
    assert.match(header, /s\.revising && onConcludeRevision/);
    assert.match(header, /Conclude revision/);
    assert.match(header, /disabled=\{revisionPending\.length > 0\}/);
  });

  it("the detail screen confirms before concluding and reports the server refusal", () => {
    assert.match(detail, /title="Conclude revision\?"/);
    assert.match(detail, /onConcludeRevision\(selectedEnquiry\.id\)/);
    assert.match(detail, /concludeError/);
  });

  it("the tracker sends the verb and the route re-checks the revision scope", () => {
    assert.match(tracker, /concludeRevision: true/);
    assert.match(route, /\(body as any\)\?\.concludeRevision === true/);
    assert.match(route, /revisionIncomplete\(merged, 'finalized'\).*>= 0/s);
  });

  // Founder report 2026-12-02 ("still not fixed"): the marker WAS present but
  // the chip printed "Finalized · awaiting Zoho send", so an open revision read
  // as a send that never happened. The revising branch must come first.
  it("the state chip reads Under revision, never the finalized label", () => {
    // The revising branch must come FIRST (before accepted/declined/sent).
    assert.match(header, /s\.revising \? "Under revision"/);
    const revisingAt = header.indexOf('s.revising ? "Under revision"');
    const sentAt = header.indexOf("s.sent ?");
    assert.ok(revisingAt >= 0 && sentAt > revisingAt, "Under revision precedes the sent branch");
    assert.match(header, /tone=\{s\.tone\}/, "the badge tone follows the derivation (brand while revising)");
    assert.doesNotMatch(header, /awaiting Zoho send/, "the Zoho-specific finalized wording is retired");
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
    assert.match(review, /<ReviewDrawer[\s\S]*revisePending=\{revisePending\}[\s\S]*onConclude=\{\(\) => void handleConclude\(sel\.id\)\}/);
    assert.match(drawer, /disabled=\{p\.concludeBusy \|\| p\.revisePending\.length > 0\}/);
    assert.match(drawer, /\{p\.concludeBusy \? "Concluding…" : "Conclude revision"\}/);
  });
});
