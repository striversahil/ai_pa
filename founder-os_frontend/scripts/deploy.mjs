/**
 * deploy.mjs — the only way to publish the dashboard.
 *
 * Build → publish to Cloudflare Pages → then PROVE the production alias is
 * healthy before exiting 0. On 2026-11-26 a plain "wrangler pages deploy out"
 * published an out/ that still contained 404.html: Pages then turned off its
 * implicit SPA fallback and EVERY deep link (/leave, /session/<slug>, /crm…)
 * answered 404 on refresh, while the app still booted from /. A deploy that
 * cannot show the assertions below is a failed deploy.
 *
 * Env: CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID (wrangler); PAGES_BRANCH
 * defaults to main, PAGES_PROD_URL to https://founder-os-frontend.pages.dev.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const PROJECT = process.env.PAGES_PROJECT || "founder-os-frontend";
const PROD = process.env.PAGES_PROD_URL || (PROJECT === "founder-os-frontend" ? "https://founder-os-frontend.pages.dev" : `https://${PROJECT}.pages.dev`);
const BRANCH = process.env.PAGES_BRANCH || "main";
const SKIP_BUILD = process.env.PAGES_SKIP_BUILD === "1";

// AI agents must never deploy to production. Production publishing is
// human-only through the Deployment Manager control workflow (GitHub Actions).
if (PROJECT === "founder-os-frontend" && process.env.GITHUB_ACTIONS !== "true") {
  console.error("deploy: production deploys are human-only through Deployment Manager; local production publishing is disabled");
  process.exit(1);
}
// Every view is a History-API path, so each of these must serve the app shell.
const DEEP_LINKS = ["/", "/automations", "/leave", "/session/leaderboard", "/crm"];
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const NPX = process.platform === "win32" ? "npx.cmd" : "npx";

if (!SKIP_BUILD) execFileSync(NPM, ["run", "build"], { stdio: "inherit" });
else if (!existsSync(new URL("../out/index.html", import.meta.url))) {
  console.error("deploy: PAGES_SKIP_BUILD=1 but out/index.html is missing — build artifact was not downloaded");
  process.exit(1);
}
execFileSync(NPX, ["wrangler", "pages", "deploy", "out", "--project-name", PROJECT,
  "--branch", BRANCH, "--commit-dirty=true"], { stdio: "inherit" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHELL_MARK = "app/page-";

const ACCESS_HEADERS = process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET
  ? { "CF-Access-Client-Id": process.env.CF_ACCESS_CLIENT_ID, "CF-Access-Client-Secret": process.env.CF_ACCESS_CLIENT_SECRET }
  : {};

async function get(path) {
  const res = await fetch(PROD + path, { headers: { "cache-control": "no-cache", ...ACCESS_HEADERS } });
  return { status: res.status, body: await res.text() };
}

// Every deep link must serve the SAME app-shell bytes as "/". Never look for a
// "not found" string: the shell legitimately carries that text inside its Next
// payload, so a text test reports a false failure (it did, on 2026-11-26).
async function verify() {
  const failures = [];
  let root = null;
  try {
    root = await get("/");
    if (root.status !== 200 || !root.body.includes(SHELL_MARK)) {
      failures.push("/ → " + root.status + " (not the app shell)");
      root = null;
    }
  } catch (e) { failures.push("/ → " + (e && e.message)); }
  if (root) {
    for (const path of DEEP_LINKS.filter((x) => x !== "/")) {
      try {
        const r = await get(path);
        if (r.status !== 200) failures.push(path + " → " + r.status);
        else if (r.body !== root.body) failures.push(path + " → not the app shell (" + r.body.length + " bytes vs " + root.body.length + ")");
      } catch (e) { failures.push(path + " → " + (e && e.message)); }
    }
    try {
      const nf = await get("/404.html");
      if (nf.body !== root.body) failures.push("/404.html → its own not-found page (SPA fallback is OFF)");
    } catch (e) { failures.push("/404.html → " + (e && e.message)); }
  }
  try {
    const body = await (await fetch(PROD + "/api/status")).text();
    if (!body.includes('"success":true')) failures.push("/api/status → not JSON");
  } catch (e) { failures.push("/api/status → " + (e && e.message)); }
  try {
    const probe = await fetch(PROD + "/_next/static/chunks/__missing_probe__.js?v=" + Date.now(), { headers: ACCESS_HEADERS });
    if (probe.status !== 404) failures.push("missing chunk → " + probe.status + " (must be 404, not the app shell)");
  } catch (e) { failures.push("missing chunk → " + (e && e.message)); }
  return failures;
}

for (let attempt = 1; attempt <= 12; attempt++) {
  const failures = await verify();
  if (failures.length === 0) {
    console.log("deploy: " + PROD + " verified — " + DEEP_LINKS.join(", ") + " + /api/status");
    process.exit(0);
  }
  if (attempt === 12) {
    console.error("deploy: production verification FAILED\n  " + failures.join("\n  "));
    process.exit(1);
  }
  console.log("deploy: waiting for " + PROD + " (" + failures.join("; ") + ")");
  await sleep(5000);
}
