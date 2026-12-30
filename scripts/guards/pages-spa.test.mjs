// pages-spa.test.mjs — a refresh on ANY route must never 404.
//
// The dashboard is ONE static route: every view (/automations, /leave,
// /session/<slug>, /crm…) is a History-API path pushed by useHashRoute, so the
// browser asks Cloudflare Pages for a file that was never built. Pages serves
// the app shell for those paths only while the artifact has NO 404.html — and
// it stops silently when one slips in. On 2026-11-26 production shipped exactly
// that (a dirty out/ holding two builds): every deep link answered 404 on
// refresh while booting from / still worked, which hides the bug from a deploy
// that only curls the homepage.
//
// The fallback is implicit (Pages serves root index.html when no root
// 404.html exists) — a `/* /index.html 200` rule also answers missing
// /_next/static/* chunks with 200 HTML, which the immutable asset header then
// caches for a year. postbuild still refuses a mixed out/ and writes
// _next/static/404.html so missing assets return a real 404; the deploy script
// proves deep links and missing chunks before it exits 0.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { FRONTEND_SRC } from "./_bundle.mjs";

const FRONTEND_DIR = join(FRONTEND_SRC, "..");
const read = (...p) => readFileSync(join(...p), "utf8");

describe("pages SPA fallback — deep links survive a refresh", () => {
  it("never rewrites missing static assets to the app shell", () => {
    const file = join(FRONTEND_DIR, "public", "_redirects");
    assert.ok(existsSync(file), "public/_redirects must exist");
    const rules = read(file).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    assert.ok(!rules.some((r) => /^\/\*\s+\/index\.html\s+200$/.test(r)), "catch-all turns missing chunks into 200 HTML");
    assert.ok(rules.some((r) => /^\/device\s+\/\s+302$/.test(r)), "the legacy /device redirect is gone");
  });

  it("the static export is explicit, not a NODE_ENV accident", () => {
    assert.ok(read(FRONTEND_DIR, "next.config.ts").includes("output: 'export'"), "next.config.ts must set output: export");
  });

  it("every build starts from a clean out/ and never ships 404.html", () => {
    const pkg = JSON.parse(read(FRONTEND_DIR, "package.json"));
    assert.ok((pkg.scripts.prebuild || "").includes("prebuild.mjs"), "the prebuild script must clear out/");
    assert.ok(pkg.scripts.build.includes("postbuild.mjs"), "build must run postbuild");
    const post = read(FRONTEND_DIR, "scripts", "postbuild.mjs");
    assert.ok(post.includes("survived removal"), "postbuild must FAIL when out/404.html survived");
    assert.ok(post.includes("webpack runtime"), "postbuild must refuse a mixed out/ (two builds)");
    assert.ok(post.includes("out/_next/static/"), "postbuild must write the nested asset 404 page");
  });

  it("the deploy proves the live alias, not just the homepage", () => {
    const deploy = read(FRONTEND_DIR, "scripts", "deploy.mjs");
    assert.ok(deploy.includes('"/leave"'), "deploy must assert a deep link");
    assert.ok(deploy.includes("/session/leaderboard"), "deploy must assert a nested route");
    assert.ok(deploy.includes("/api/status"), "deploy must assert the Pages /api proxy");
    assert.ok(deploy.includes("/_next/static/chunks/"), "deploy must assert missing chunks return 404");
  });
});
