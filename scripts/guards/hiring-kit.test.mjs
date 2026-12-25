// hiring-kit.test.mjs — Guard: one editable markdown doc per kind + video.
//
// A hiring position holds exactly one markdown JD, one SOP and one
// questionnaire (edited inline, rendered through the escaping Markdown
// component) plus one http(s) video link. Legacy PDF rows stay readable until
// the backfill converts and deletes them. Backend and frontend mirrors must
// validate identically and expose the same kinds.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/hiring-positions-parse.ts"))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, "hr/hiring-positions.ts"), { alias: { "@": FRONTEND_SRC } })).href);
const feTypes = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, "hr/types.ts"), { alias: { "@": FRONTEND_SRC } })).href);

const URLS = [
  "https://youtu.be/abc123",
  "youtu.be/abc123",
  "www.loom.com/share/example",
  "https://drive.google.com/file/d/xyz/view",
  "  https://example.com/walkthrough?t=10  ",
  "",
  "   ",
];

const pos = (docs, videoUrl = "https://youtu.be/x", legacyPdfs = { jd: [], sop: [], questionnaire: [] }) => ({
  id: "p1", name: "Sales", videoUrl, docs, legacyPdfs,
});

describe("hiring kit: markdown documents + video walkthrough", () => {
  it("document kinds match on both mirrors", () => {
    assert.deepEqual([...be.HIRING_DOC_KINDS], ["jd", "sop", "questionnaire"]);
    assert.deepEqual([...feTypes.HIRING_DOC_KINDS], [...be.HIRING_DOC_KINDS]);
    for (const kind of be.HIRING_DOC_KINDS) assert.equal(be.isHiringDocKind(kind), true);
    assert.equal(be.isHiringDocKind("resume"), false);
  });

  it("normalises http(s) links identically and keeps bare hosts", () => {
    for (const url of URLS) {
      assert.equal(fe.cleanVideoUrl(url), be.cleanVideoUrl(url), url);
    }
    assert.equal(be.cleanVideoUrl("youtu.be/abc123"), "https://youtu.be/abc123");
    assert.equal(be.cleanVideoUrl("   "), null);
  });

  it("rejects non-http(s) protocols and garbage", () => {
    for (const url of ["javascript://alert(1)", "data://text/html,x", "ftp://example.com/x", "not a url"]) {
      assert.throws(() => be.cleanVideoUrl(url), /valid video|http/i, url);
      assert.throws(() => fe.cleanVideoUrl(url), /valid video|http/i, url);
    }
  });

  it("markdown content is CRLF-normalised, capped and blank-aware", () => {
    assert.equal(be.cleanHiringDocContent("a\r\nb"), "a\nb");
    assert.equal(be.cleanHiringDocContent("  \n\t\n "), "");
    assert.equal(be.hiringDocIsEmpty("   "), true);
    assert.equal(be.hiringDocIsEmpty("# Hello"), false);
    const big = "x".repeat(be.MAX_HIRING_DOC_CHARS + 100);
    assert.equal(be.cleanHiringDocContent(big).length, be.MAX_HIRING_DOC_CHARS);
  });

  it("completeness needs all three markdown documents and the link", () => {
    const md = (content) => ({ id: "d", kind: "jd", content, updatedBy: "", createdAt: null, updatedAt: null });
    const full = pos({ jd: md("# JD"), sop: md("# SOP"), questionnaire: md("# Q") });
    assert.equal(fe.isComplete(full), true);
    assert.deepEqual(fe.missingDocs(full), []);
    assert.equal(fe.isComplete({ ...full, videoUrl: null }), false);
    assert.equal(
      fe.isComplete(pos({ jd: md("# JD"), sop: md("  "), questionnaire: md("# Q") })),
      false,
    );
    // A legacy PDF counts until the backfill drains it.
    const withPdf = pos(
      { jd: null, sop: md("# SOP"), questionnaire: md("# Q") },
      "https://youtu.be/x",
      { jd: [{ id: "p" }], sop: [], questionnaire: [] },
    );
    assert.equal(fe.hasDoc(withPdf, "jd"), true);
    assert.equal(fe.isComplete(withPdf), true);
    assert.deepEqual(
      fe.missingDocs(pos({ jd: null, sop: md("# SOP"), questionnaire: null })),
      ["jd", "questionnaire"],
    );
  });

  it("store JSON carries markdown docs plus legacy PDF slots", () => {
    const store = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/hiring-positions.ts"), "utf8");
    assert.match(store, /videoUrl:/);
    assert.match(store, /= \{ jd: null, sop: null, questionnaire: null \}/);
    assert.match(store, /legacyPdfs: slots/);
    assert.match(store, /saveHiringDoc/);
  });

  it("migration 0246 adds the unique markdown table without touching PDFs", () => {
    const sql = readFileSync(join(BACKEND_DIR, "migrations/0246_hiring_markdown_docs.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "HumanResourcesHiringDoc"/);
    assert.match(sql, /UNIQUE.*positionId.*kind/s);
    assert.doesNotMatch(sql, /(DROP TABLE|DELETE FROM|ALTER TABLE)\s+"?HumanResourcesPositionDoc/i);
  });

  it("PDF upload is retired; the markdown save route is HR-gated", () => {
    const route = readFileSync(join(BACKEND_DIR, "src/worker/routes/human-resources.ts"), "utf8");
    assert.match(route, /hiring-positions\/:id\/docs\/:kind/);
    assert.match(route, /saveHiringDoc/);
    assert.match(route, /PDF uploads are retired/);
    // The retired hiring upload route never reads a multipart body (the policy
    // PDF upload is a different endpoint and may use formData).
    assert.doesNotMatch(route, /hiring-positions\/:id\/docs[\s\S]{0,400}c\.req\.formData/);
  });

  it("editor renders through the escaping Markdown component with explicit save", () => {
    const editor = readFileSync(join(FRONTEND_SRC, "components/human-resources/PositionDocEditor.tsx"), "utf8");
    assert.match(editor, /from "\.\.\/Markdown"/);
    assert.match(editor, /Ctrl\/⌘\+S/);
    assert.match(editor, /ConfirmDialog/);
    assert.doesNotMatch(editor, /dangerouslySetInnerHTML/);
  });

  it("backfill converts before it deletes and keeps failures", () => {
    const script = readFileSync(join(BACKEND_DIR, "scripts/backfill-hiring-pdfs-to-markdown.mjs"), "utf8");
    assert.match(script, /DELETE FROM HumanResourcesPositionDoc WHERE id/);
    assert.match(script, /KV read failed|PDF parse failed/);
    assert.match(script, /no extractable text/);
    assert.match(script, /HR markdown already exists/);
    // Deletes run only for converted rows, after the markdown write.
    const delPos = script.indexOf("DELETE FROM HumanResourcesPositionDoc");
    const writePos = script.indexOf("INSERT INTO HumanResourcesHiringDoc");
    assert.ok(writePos !== -1 && delPos > writePos);
  });

  it("migration 0280 loads all 17 BUI positions and overwrites all three docs", () => {
    const sql = readFileSync(join(BACKEND_DIR, "migrations/0280_hr_hiring_kit_bui_positions.sql"), "utf8");
    assert.equal((sql.match(/INSERT OR IGNORE INTO "HumanResourcesHiringPosition"/g) ?? []).length, 1);
    assert.equal((sql.match(/'hr-hiring-position-\d{4}'/g) ?? []).length, 17);
    assert.equal((sql.match(/INSERT INTO "HumanResourcesHiringDoc"/g) ?? []).length, 51);
    assert.equal((sql.match(/ON CONFLICT\("positionId", "kind"\) DO UPDATE SET/g) ?? []).length, 51);
    for (const name of [
      "Peon / Office Assistant", "Sales Coordinator / Executive", "Store & Dispatch Manager",
      "E-Commerce Marketing Executive", "Customer Care Representative", "Purchase Manager",
      "Senior Accountant", "Junior Accountant", "Operations Manager", "M" + "IS Executive",
      "Field Sales Executive", "AI Automation Specialist", "Sales Head", "Digital Marketing Head",
      "Digital Marketing Executive", "HR Manager", "Sales Team Leader",
    ]) assert.ok(sql.includes(`'${name}'`), name);
    // Old hiring-kit titles map to the canonical JSON positions without losing
    // the row id; unchanged exact matches and 5 new roles are inserted safely.
    assert.match(sql, /SET "name" = 'Sales Coordinator \/ Executive', "nameKey" = 'salescoordinatorexecutive'[\s\S]*?"nameKey" = 'telecaller'/);
    assert.match(sql, /SET "name" = 'Sales Head', "nameKey" = 'saleshead'[\s\S]*?"nameKey" = 'headsales'/);
    assert.doesNotMatch(sql, /\b(DELETE FROM|DROP TABLE)\b/);
  });
});
