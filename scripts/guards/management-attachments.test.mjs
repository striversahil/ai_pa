// management-attachments.test.mjs — Management Review must SHOW client media.
//
// Regression: the review modal rendered requirements text and item cards, but
// enquiry-level client images and each open item's photos/PDFs/videos were
// never mounted (item media only survived on already-decided rows). The
// approving desk therefore approved rates without the client's drawings.
// Rule: Management Review mounts the enquiry-level strip and every actionable
// item state renders item media through the ONE shared EnquiryMediaStrip.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or this file directly.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FRONTEND_SRC } from "./_bundle.mjs";

const read = (...p) => readFileSync(join(FRONTEND_SRC, ...p), "utf8");

describe("management review: client attachments are rendered", () => {
  it("mounts the enquiry-level client image strip in the review modal", () => {
    // The enquiry opens in the side drawer (2026-12-07).
    assert.ok(read("components", "ManagementReview.tsx").includes("<ReviewDrawer"), "review does not mount the drawer");
    const src = read("components", "management-review", "ReviewDrawer.tsx");
    assert.ok(src.includes("import ClientAttachments"), "ClientAttachments is not imported");
    assert.ok(src.includes("<ClientAttachments urls={sel.imageUrls} />"), "review drawer does not mount client images");
    const part = join(FRONTEND_SRC, "components", "management-review", "ClientAttachments.tsx");
    assert.ok(existsSync(part), "ClientAttachments component missing");
    const client = readFileSync(part, "utf8");
    assert.ok(client.includes("<ImageAttachments"), "client images have no renderer");
    assert.ok(client.includes("<Lightbox"), "client image thumbnails cannot be opened");
  });

  it("renders item media for every actionable management item state", () => {
    const src = read("components", "ManagementRatesPanel.tsx");
    const strips = (src.match(/<ItemMediaStrip /g) ?? []).length;
    assert.ok(strips >= 5, `only ${strips} item states render media (closed, not-available, not-available-requested, internal, open expected)`);
    assert.equal((src.match(/<ItemMediaStrip [^>]*media=\{it\.media\}/g) ?? []).length, strips, "an item strip is not fed the item media");
    assert.ok(!src.includes("(it.media ?? []).map"), "management re-inlines an item-media renderer instead of the shared strip");
  });

  it("shared strip keeps every client media type", () => {
    const src = read("components", "EnquiryMediaStrip.tsx");
    for (const t of ["video", "pdf", "image"]) {
      assert.ok(src.includes(`m.type === "${t}"`) || src.includes(`type: "${t}"`), `${t} media is not rendered`);
    }
    assert.ok(src.includes("onOpen"), "images cannot open the lightbox");
    assert.ok(src.includes("download="), "PDF attachments cannot be downloaded");
  });
});
