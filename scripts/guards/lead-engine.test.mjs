// lead-engine.test.mjs — Guard: Sales Lead Engine (Quick Capture pipeline).
//
// The Sales tab "Lead Engine" owns the starting point of every enquiry:
//   Quick Capture pane  New / Qualified / Unqualified (only three stages)
//   Enquiries pane       the tracker (maximized view quotes when rates-ready)
//   Queries pane         the sales thread inbox
// A New lead links to an enquiry (create prefilled, or link existing) and
// becomes Qualified; unqualify needs a mandatory remark and is terminal.
// Every new enquiry auto-captures its own qualified lead with the EXACT
// description as rawText; Management Review shows the lead id with that text
// behind a closed disclosure instead of printing it openly.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const captureMod = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/modules/core/lead-capture.ts"))).href);
const { CAPTURE_COLS, captureValues, insertCaptureRow, insertCaptureRowIgnore } = captureMod;

const REPO_ROOT = join(import.meta.dirname ?? process.cwd(), "..", "..");
const read = (rel) => readFileSync(join(REPO_ROOT, rel), "utf8");

const migration = read("founder-os_backend/migrations/0238_lead_engine.sql");
const core = read("founder-os_backend/src/modules/core/leads.ts");
const prisma = read("founder-os_backend/prisma/core/08-leads.prisma");
const routes = read("founder-os_backend/src/worker/routes/leads.ts");
const captureAccess = read("founder-os_backend/src/modules/lead-followups/access.ts");
const enqRoutes = read("founder-os_backend/src/worker/routes/enquiries.ts");
const tabs = read("founder-os_frontend/src/sales/tabs.ts");
const panel = read("founder-os_frontend/src/components/lead-engine/LeadEnginePanel.tsx");
const capturePane = read("founder-os_frontend/src/components/lead-engine/QuickCapturePane.tsx");
const leadDetail = read("founder-os_frontend/src/components/lead-engine/LeadDetailModal.tsx");
const feApi = read("founder-os_frontend/src/lead-engine/api.ts");
const drawer = read("founder-os_frontend/src/components/core-quote/CreateQuoteDrawer.tsx");
const detail = read("founder-os_frontend/src/components/EnquiryDetail.tsx");
const reviewDrawer = read("founder-os_frontend/src/components/management-review/ReviewDrawer.tsx");
const disclosure = read("founder-os_frontend/src/components/management-review/CaptureDisclosure.tsx");
const tracker = read("founder-os_frontend/src/components/EnquiryTracker.tsx");
const modal = read("founder-os_frontend/src/components/EnquiryModal.tsx");

describe("lead-engine — layout and quotation move", () => {
  it("the tab is Lead Engine with the lightning icon, key unchanged", () => {
    assert.match(tabs, /label: "Lead Engine"/);
    assert.match(tabs, /"quick-capture":|"quick-capture"/);
    assert.match(tabs, /icon: "⚡"/);
    assert.doesNotMatch(tabs, /label: "Quick Capture"/);
  });

  it("one bar with two panes — enquiries and quick capture; Queries is a list lens", () => {
    assert.match(panel, /Quick Capture/);
    assert.match(panel, /Enquiries/);
    assert.match(panel, /QuickCapturePane/);
    assert.doesNotMatch(panel, /ThreadInbox/);
    const list = read("founder-os_frontend/src/components/EnquiryList.tsx");
    assert.match(list, /label: "Fix Spec"/);
    assert.match(list, /label: "Rates Ready"/);
    assert.match(list, /label: "Queries"/);
  });

  it("rates-ready enquiries quote from the maximized view, no Ready pane", () => {
    assert.match(detail, /canCreateQuote\(selectedEnquiry\)/);
    assert.match(detail, /CreateQuoteDrawer/);
    assert.match(drawer, /fetchPrefill/);
    assert.match(drawer, /createQuote/);
    assert.ok(!read("founder-os_frontend/src/components/SalesWorkspace.tsx").includes("core-quote/QuickCapturePanel"),
      "workspace must mount the Lead Engine panel, not Quick Capture");
  });
});

describe("lead-engine — capture registry", () => {
  it("migration adds stage + rawText, indexes, and backfills one qualified row per enquiry", () => {
    assert.match(migration, /ADD COLUMN "stage"/);
    assert.match(migration, /ADD COLUMN "rawText"/);
    assert.match(migration, /ux_core_lead_no/);
    assert.match(migration, /FROM "Enquiry"/);
    assert.match(migration, /'qualified'/);
    assert.match(migration, /COALESCE\(e\."description", ''\)/);
    assert.doesNotMatch(migration, /DELETE/i);
  });

  it("core owns the pipeline: create / edit-new / link / unqualify / counts", () => {
    for (const fn of ["createCaptureLead", "updateCaptureLead", "linkCaptureLead", "unqualifyCaptureLead", "captureLeadForNewEnquiry", "captureLeadForEnquiry", "listCaptureLeads", "captureCounts", "allocateLeadNo"]) {
      assert.ok(core.includes(`export async function ${fn}`), `${fn} must exist in core/leads.ts`);
    }
    assert.match(core, /LEAD-/);
    assert.match(core, /lead:daily:/);
    assert.match(core, /CAPTURE_UNQUALIFY_MIN_REMARK/);
    assert.ok(core.includes(`"stage" = 'qualified'`) && core.includes(`"stage" = 'unqualified'`), "terminal transitions must be explicit");
  });

  it("the manual lead id is a daily LEAD-YYMMDD-NN series", () => {
    assert.match(core, /LEAD-\$\{day\.slice\(2\)\.replace/);
  });

  it("legacy mirror rows never leak into the pipeline or its gates", () => {
    assert.match(routes, /String\(r\.stage \?\? ''\) !== ''\) return false/);
    assert.ok((routes.match(/stage.*!== ''/g) ?? []).length >= 2, "unqualified + losses must both exclude capture rows");
  });

  it("capture routes exist with the right gates", () => {
    for (const p of ["/api/leads/capture", "/api/leads/capture/counts", "/by-enquiry/", "/unqualify", "/link"]) {
      assert.ok(routes.includes(p), `missing route fragment ${p}`);
    }
    assert.ok(routes.includes("app.patch('/api/leads/capture/:id'"), "new-lead edit must exist");
    assert.match(routes, /createdAt: String\(r\.createdAt \?\? ''\)/, "capture rows carry exact createdAt for the pending timer");
  });

  it("Quick Capture is a shared sales desk, visible to non-root sales viewers", () => {
    assert.match(routes, /canUseCaptureDesk/);
    assert.match(captureAccess, /scopes\.includes\('telecalling'\) \|\| scopes\.includes\('enquiry-tracker'\)/);
    assert.match(routes, /captureScoped = \(me: any, rows: any\[\]\) => \(canUseCaptureDesk\(me\) \? rows\.filter\(isCapture\) : \[\]\)/);
    assert.match(tabs, /canView\(me, "enquiry-tracker"\) \|\| canView\(me, "telecalling"\)/);
  });
});

describe("lead-engine — enquiry wiring", () => {
  it("every new enquiry auto-captures a qualified lead; a capture lead links instead", () => {
    assert.match(enqRoutes, /captureLeadForNewEnquiry/);
    assert.match(enqRoutes, /linkCaptureLead/);
    assert.match(enqRoutes, /captureLeadId/);
  });

  it("the modal prefills from the lead and carries the lead id through save", () => {
    assert.match(modal, /LeadPrefill/);
    assert.match(modal, /captureLeadId/);
    assert.match(modal, /pre\?\.sourceName/, "the enquiry source initialises from the lead source");
    assert.match(tracker, /createTrigger/);
    assert.match(tracker, /externalOpenId/);
  });

  it("rawText travels the list (sales desk) but stays closed in Management Review", () => {
    assert.ok(feApi.includes("rawText"), "the capture list carries the raw language");
    const search = core.slice(core.indexOf("listCaptureLeads"), core.indexOf("captureCounts"));
    assert.ok(search.includes("rawText"), "server search covers the raw language");
    // Collapsed toggle (restyled 2026-12-17): closed until clicked.
    assert.ok(/useState\(false\)/.test(disclosure) && disclosure.includes("aria-expanded"), "management review keeps it behind a closed disclosure");
  });
});

describe("lead-engine — management review disclosure", () => {
  it("the drawer shows the lead id with the capture closed, never the open description", () => {
    assert.match(reviewDrawer, /CaptureLeadBlock/);
    assert.match(reviewDrawer, /fetchCaptureByEnquiry/);
    assert.doesNotMatch(reviewDrawer, /\{sel\.description && \(/, "the open description paragraph must be gone");
    assert.match(disclosure, /const \[open, setOpen\] = useState\(false\)/);
    assert.match(disclosure, /\{open && text && \(/, "the capture text renders only once opened");
    assert.match(disclosure, /Original enquiry text/);
  });

  it("raw aiPending item specs collapse behind the lead id in management review", () => {
    const rates = read("founder-os_frontend/src/components/ManagementRatesPanel.tsx");
    assert.match(rates, /SpecPara/);
    assert.match(rates, /aiPending/);
    assert.match(rates, /captureLeadNo/);
    assert.ok(!/<p className="text-xs text-\[var\(--text-secondary\)\] font-medium whitespace-pre-wrap leading-relaxed">\{it\.spec\}<\/p>/.test(rates),
      "no raw spec paragraph may remain unguarded");
  });
});

describe("lead-engine — capture inserts cannot drift (D1 binding regression)", () => {
  const fakeDb = () => {
    const calls = [];
    return {
      calls,
      prepare: (sql) => ({
        bind: (...args) => ({
          run: async () => { calls.push({ sql, args }); return {}; },
        }),
      }),
    };
  };
  const fullRow = (over = {}) => Object.assign(
    Object.fromEntries(CAPTURE_COLS.map((c) => [c, `${c}-v`])),
    { id: "lead-cap:x", stage: "new", rawText: "exact words", ...over },
  );

  it("placeholders, columns and values agree, and stage/rawText land by name", async () => {
    for (const fn of [insertCaptureRow, insertCaptureRowIgnore]) {
      const db = fakeDb();
      await fn(db, fullRow());
      assert.equal(db.calls.length, 1);
      const { sql, args } = db.calls[0];
      const placeholders = (sql.match(/\?/g) ?? []).length;
      assert.equal(placeholders, CAPTURE_COLS.length, "one placeholder per column");
      assert.equal(args.length, CAPTURE_COLS.length, "one bind per column");
      assert.equal(args[CAPTURE_COLS.indexOf("stage")], "new");
      assert.equal(args[CAPTURE_COLS.indexOf("rawText")], "exact words");
      assert.equal(args[CAPTURE_COLS.indexOf("id")], "lead-cap:x");
    }
  });

  it("captureValues reads by column name — order changes cannot misplace a field", () => {
    const vals = captureValues(fullRow({ stage: "qualified" }));
    assert.equal(vals.length, CAPTURE_COLS.length);
    assert.equal(vals[CAPTURE_COLS.indexOf("stage")], "qualified");
  });

  it("every capture write in leads.ts goes through the builders (no inline VALUES)", () => {
    const afterPhase8 = core.slice(core.indexOf("Phase 8"));
    assert.ok(!/INSERT[^;]*\?[^;]*core_lead|core_lead[^;]*VALUES\s*\(/.test(afterPhase8.replace(/insertCaptureRow(Ignore)?/g, "")),
      "capture inserts must use insertCaptureRow(_Ignore)");
    assert.ok(afterPhase8.includes("insertCaptureRow(db, row"), "manual create uses the builder");
    assert.ok(afterPhase8.includes("insertCaptureRowIgnore(db,"), "auto-capture uses the builder");
  });
});

describe("lead-engine — intake is source + raw language", () => {
  it("New Lead is a source picker and one raw textarea, no structured fields", () => {
    const form = read("founder-os_frontend/src/components/lead-engine/NewLeadModal.tsx");
    assert.match(form, /SourcePicker/);
    assert.match(form, /Lead \/ original request/);
    assert.doesNotMatch(form, /Expected rate|productText\?/, "no structured product/rate fields on intake");
    assert.ok(core.includes("write the lead as it came in"), "raw text is server-required");
    assert.ok(core.includes("source is required"), "source is server-required");
  });

  it("create-enquiry prefill carries the raw language as description + source", () => {
    const panel = read("founder-os_frontend/src/components/lead-engine/LeadEnginePanel.tsx");
    assert.ok(panel.includes("rawText") && panel.includes("sourceName"), "prefill hands raw text + source");
  });
});

describe("lead-engine — quotation from the enquiry header", () => {
  it("Create quotation sits next to Add items, not in a banner", () => {
    const header = read("founder-os_frontend/src/components/enquiry-detail/DetailHeader.tsx");
    assert.match(header, /onCreateQuote/);
    assert.match(header, /Create quotation/);
    assert.ok(header.indexOf("Create quotation") > header.indexOf("Add items"), "the button follows Add items");
    assert.doesNotMatch(detail, /ready to quote/i, "no separate ready banner in the detail body");
  });

  it("the quotation drawer renders one totals footer", () => {
    const editor = read("founder-os_frontend/src/components/core-quote/QuoteItemEditor.tsx");
    assert.match(editor, /showSummary/);
    const preview = read("founder-os_frontend/src/components/core-quote/CreateQuoteDrawer.tsx");
    assert.match(read("founder-os_frontend/src/components/core-quote/QuoteDraftEditor.tsx"), /showSummary=\{false\}/);
    assert.match(preview, /QuoteDraftEditor/);
    assert.doesNotMatch(preview, /Sub total.*GST.*Total[\s\S]*Sub total/, "totals must appear once");
  });
});

describe("lead-engine — quick capture ui", () => {
  it("three stages only, counts, search, paging, and the four New actions", () => {
    assert.match(capturePane, /"new"/);
    assert.match(capturePane, /"qualified"/);
    assert.match(capturePane, /"unqualified"/);
    assert.match(capturePane, /Pager/);
    assert.match(panel, /fetchCaptureCounts/);
    assert.match(panel, /count: newCount[\s\S]{0,120}tone: "danger"/);
    assert.match(capturePane, /count: counts\?\.new[\s\S]{0,120}tone: "danger"/);
    assert.match(leadDetail, /Create enquiry/);
    assert.match(leadDetail, /Link existing/);
    assert.match(leadDetail, /Mark unqualified/);
    assert.match(leadDetail, /Open enquiry/);
  });

  it("Quick Capture always lands on New and a row opens the full lead popup", () => {
    assert.match(capturePane, /useState<Filter>\("new"\)/);
    assert.match(panel, /next === "capture"\) setCaptureSession/);
    assert.match(panel, /openCaptureSignal/);
    const sales = read("founder-os_frontend/src/components/SalesWorkspace.tsx");
    assert.match(sales, /setLeadCaptureSignal\(\(n\) => n \+ 1\)/);
    const row = read("founder-os_frontend/src/components/lead-engine/LeadRow.tsx");
    assert.match(capturePane, /onOpen=\{setSelected\}/);
    assert.match(row, /onClick=\{\(\) => onOpen\(lead\)\}/);
    assert.match(capturePane, /LeadDetailModal/);
    assert.match(leadDetail, /Modal wide/);
    assert.match(leadDetail, /whitespace-pre-wrap/);
    assert.doesNotMatch(leadDetail, /line-clamp/, "the popup never truncates the lead text");
  });

  it("the popup carries quotation actions once the linked enquiry is rates-ready", () => {
    assert.match(leadDetail, /fetchPrefill/);
    assert.match(leadDetail, /CreateQuoteDrawer/);
    assert.match(leadDetail, /QuotationDrawer/);
    assert.match(leadDetail, /Create quotation/);
    assert.match(leadDetail, /Open quotation/);
    assert.match(leadDetail, /pre\.data\?\.ready/);
  });

  it("New rows carry a highlighted per-second stopwatch until actioned", () => {
    const row = read("founder-os_frontend/src/components/lead-engine/LeadRow.tsx");
    assert.match(row, /formatElapsed\(lead\.createdAt, nowMs\)/);
    assert.match(row, /isNew \? formatElapsed/);
    assert.match(row, /role="timer"/);
    assert.match(row, /tabular-nums/);
    assert.match(capturePane, /setInterval\(\(\) => setNowMs\(Date\.now\(\)\), 1000\)/);
    assert.match(capturePane, /nowMs=\{nowMs\}/);
  });

  it("elapsed formatter prints HH:MM:SS and clamps bad timestamps", async () => {
    const elapsed = await import(bundleToFile(join(FRONTEND_SRC, "lead-engine", "elapsed.ts")));
    const start = "2026-01-01T00:00:00.000Z";
    assert.equal(elapsed.formatElapsed(start, Date.parse("2026-01-01T01:02:03.000Z")), "01:02:03");
    assert.equal(elapsed.formatElapsed(start, Date.parse("2025-12-31T23:59:59.000Z")), "00:00:00");
    assert.equal(elapsed.formatElapsed("not-a-date", Date.parse(start)), "");
    assert.equal(elapsed.formatElapsed(start, Date.parse("2026-01-02T02:00:00.000Z")), "26:00:00");
  });

  it("unqualify demands a remark and warns it is terminal; edit is New-only", () => {
    const dlg = read("founder-os_frontend/src/components/lead-engine/UnqualifyDialog.tsx");
    assert.match(dlg, /Terminal/);
    assert.match(dlg, /disabled=\{busy \|\| !remark\.trim\(\)\}/);
    assert.match(core, /at least/);
  });
});
