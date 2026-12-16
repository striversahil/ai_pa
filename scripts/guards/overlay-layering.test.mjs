// overlay-layering.test.mjs — Guard: overlays always paint above sticky chrome.
//
// Bug this locks (2026-12-16): `.animate-fade-in` runs with `forwards`, so a
// page root using it is a stacking context. A `fixed inset-0 z-50` drawer
// rendered inside that root was painted UNDER the sticky Sales tab bar
// (`z-20`), so the tab bar floated across the open quotation drawer.
//
// Rule: every overlay root portals to <body> through OverlayPortal and paints
// on OVERLAY_Z (above all chrome). Transient menus that open ON an overlay use
// OVERLAY_TOP_Z. Nothing else may use a z-index at or above the overlay layer.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname ?? process.cwd(), "..", "..", "founder-os_frontend", "src");
const OVERLAY = readFileSync(join(SRC, "components", "ui", "Overlay.tsx"), "utf8");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(SRC).map((p) => ({ path: p, rel: p.slice(SRC.length + 1), src: readFileSync(p, "utf8") }));

describe("overlay layering — one portaled layer above all chrome", () => {
  it("OverlayPortal is the only overlay host and owns the top z-index", () => {
    assert.match(OVERLAY, /createPortal\(children, host\)/, "the portal host renders into <body>");
    assert.match(OVERLAY, /useEffect\(\(\) => \{ setHost\(document\.body\); \}, \[\]\)/, "host is document.body");
    assert.match(OVERLAY, /OVERLAY_Z = "z-\[200\]"/);
    assert.match(OVERLAY, /OVERLAY_TOP_Z = "z-\[210\]"/);
  });

  it("every overlay root is portaled (fixed inset-0 never renders inline)", () => {
    const offenders = files
      .filter((f) => f.src.includes("fixed inset-0"))
      .filter((f) => !/OverlayPortal|createPortal/.test(f.src))
      .map((f) => f.rel);
    assert.deepEqual(offenders, [], `port these overlays: ${offenders.join(", ")}`);
  });

  it("blocking overlays paint on OVERLAY_Z, never a bare z-50", () => {
    const offenders = files
      .filter((f) => f.rel !== "components/ui/Overlay.tsx")
      .filter((f) => /className=[^\n]*fixed inset-0[^\n]*z-(?:50|\[(?:[0-9]|[1-9][0-9]|1[0-9][0-9])\])/.test(f.src))
      .map((f) => f.rel);
    assert.deepEqual(offenders, [], `use OVERLAY_Z instead of a low literal: ${offenders.join(", ")}`);
  });

  it("the shared primitives (Drawer, ConfirmDialog, Modal) portal to the overlay layer", () => {
    const drawer = readFileSync(join(SRC, "components", "ui", "Drawer.tsx"), "utf8");
    const confirm = readFileSync(join(SRC, "components", "ui", "ConfirmDialog.tsx"), "utf8");
    const modal = readFileSync(join(SRC, "components", "Modal.tsx"), "utf8");
    assert.ok(drawer.includes("<OverlayPortal>") && drawer.includes("${OVERLAY_Z}"), "Drawer");
    assert.ok(confirm.includes("<OverlayPortal>") && confirm.includes("${OVERLAY_Z}"), "ConfirmDialog");
    assert.ok(modal.includes("createPortal") && modal.includes("${OVERLAY_Z}"), "Modal");
    for (const [name, src] of [["Drawer", drawer], ["ConfirmDialog", confirm], ["Modal", modal]]) {
      assert.doesNotMatch(src, /fixed inset-0 z-50/, `${name} must not use a bare z-50`);
    }
  });

  it("no chrome or menu layer reaches the overlay layer", () => {
    const offenders = files
      .filter((f) => f.rel !== "components/ui/Overlay.tsx")
      .filter((f) => /z-\[(?:2[0-9][0-9]|[3-9][0-9][0-9]|[1-9][0-9]{3,})\]/.test(f.src))
      .map((f) => f.rel);
    assert.deepEqual(offenders, [], `reserve z-[200+] for overlays: ${offenders.join(", ")}`);
  });

  it("the animated page roots that caused the bug stay listed (regression anchor)", () => {
    // EnquiryDetail/EnquiryList use animate-fade-in (forwards) — these are the
    // exact ancestors that trapped the drawer under the Sales tab bar.
    for (const rel of ["components/EnquiryDetail.tsx", "components/EnquiryList.tsx"]) {
      const src = readFileSync(join(SRC, rel), "utf8");
      assert.match(src, /animate-fade-in/, `${rel} keeps the fade`);
      assert.doesNotMatch(src, /fixed inset-0/, `${rel} must not own an overlay root`);
    }
  });
});
