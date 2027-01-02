// field-logger-pairing.test.mjs — Guard: Field Logger pairing (mig 0228).
//
// Field staff pair a phone like attendance (6-digit numeric code, single-use,
// 10 minutes, max 2 phones) but the console lives in the Sales Dashboard and
// the pairing binds region + city. Invariants:
//   1. three tables with no FKs, unique code/token hashes, one posting/member;
//   2. pairing + shim + routes exist and the phone door is token-auth (exempt);
//   3. `fl_` tokens can never pass as attendance `fc_` tokens and vice versa;
//   4. only field_staff seats pair; the city must sit on the region's route;
//   5. the console gates on sales-head-everywhere / team-lead-own-regions
//      (campaigns/access), never on HR or a plain session check.
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';
const routeGeo = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'field-logger', 'route-geo.ts'))).href);

const be = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
const web = (p) => readFileSync(join(REPO_ROOT, 'web/field-logger/frontend', p), 'utf8');
const mig = readFileSync(join(BACKEND_DIR, 'migrations/0228_field_logger_pairing.sql'), 'utf8');
const schema = readFileSync(join(BACKEND_DIR, 'prisma/schema.prisma'), 'utf8');

describe('field pairing tables (mig 0228)', () => {
  it('creates codes, devices and one posting per member', () => {
    for (const table of ['"FieldPairingCode"', '"FieldDevice"', '"FieldStaffPosting"']) {
      assert.ok(mig.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `${table} missing`);
    }
    assert.ok(mig.includes('"FieldPairingCode_codeHash_key"'), 'code hash uniqueness missing');
    assert.ok(mig.includes('"FieldDevice_tokenHash_key"'), 'token hash uniqueness missing');
    assert.ok(mig.includes('"FieldStaffPosting_member_key"'), 'one posting per member missing');
  });

  it('prisma models mint uuids (no NULL id on create read-back)', () => {
    for (const model of ['FieldPairingCode', 'FieldDevice', 'FieldStaffPosting']) {
      assert.match(schema, new RegExp(`model ${model} \\{[\\s\\S]*?@id @default\\(uuid\\(\\)\\)`));
    }
    const shim = be('shared/d1-prisma.ts');
    for (const model of ['FieldPairingCode', 'FieldDevice', 'FieldStaffPosting']) {
      assert.match(shim, new RegExp(`${model}: 'id'`), `${model} missing from ID_FIELDS`);
    }
    assert.ok(shim.includes("FieldDevice: ['revokedAt']"), 'revokedAt null-check missing (BOOL_FIELDS)');
    assert.ok(shim.includes("FieldDevice: ['tokenHash']"), 'token lookup missing (UNIQUE_FIELDS)');
    assert.ok(shim.includes("FieldStaffPosting: ['memberId']"), 'posting lookup missing (UNIQUE_FIELDS)');
  });
});

describe('pairing rules live in one module', () => {
  const pairing = be('modules/field-logger/pairing.ts');

  it('mints fl_ tokens and refuses every other namespace', () => {
    assert.ok(pairing.includes("FIELD_TOKEN_PREFIX = 'fl_'"), 'field token namespace renamed');
    assert.ok(pairing.includes("startsWith(FIELD_TOKEN_PREFIX)"), 'non-fl_ tokens are not refused');
  });

  it('codes are digits-only, short-lived, and phones are capped', () => {
    assert.ok(pairing.includes('randomDigitCode(6)'), 'codes are not 6 digits');
    assert.ok(pairing.includes('PAIR_CODE_TTL_MS = 10 * 60 * 1000'), 'code TTL drifted');
    assert.ok(pairing.includes('MAX_FIELD_DEVICES_PER_MEMBER = 2'), 'phone cap drifted');
    assert.ok(pairing.includes('usedAt: null'), 'code claim is not a single-use race');
  });

  it('only field_staff seats pair, and the city must sit on the route', () => {
    assert.ok(pairing.includes("!== 'field_staff'"), 'non-field seats can pair');
    assert.ok(pairing.includes('routeFor(zoneForRegion('), 'city is not validated against the route');
  });
});

describe('console and phone door are wired like the attendance split', () => {
  it('registers both halves and exempts only the phone door', () => {
    assert.ok(be('worker.ts').includes('registerFieldLoggerRoutes(app)'), 'routes not registered');
    const ctx = be('worker/context.ts');
    assert.ok(ctx.includes("'/api/field-logger/'"), 'phone door is not AUTH_EXEMPT');
    assert.ok(!ctx.includes("'/api/sales/field/'"), 'the console must stay behind the session');
  });

  it('the console gates on own-regions, the door on the Bearer token', () => {
    const routes = be('worker/routes/field-logger.ts');
    assert.ok(routes.includes('campaignAccess') && routes.includes('canManageRegion'), 'TL region gate missing');
    assert.ok(!routes.includes("requireSalesManager"), 'sales-head-only gate would lock out team leads');
    assert.ok(routes.includes('/api/sales/field/route'), 'city picker has no route endpoint');
    for (const path of ['/api/field-logger/visits', '/api/field-logger/customers/search']) {
      assert.ok(routes.includes(`"${path}"`), `${path} missing`);
    }
    const door = routes.slice(routes.indexOf('Phone door (AUTH_EXEMPT'));
    assert.ok(door.includes('authenticateFieldDevice'), 'door does not verify the device token');
    assert.ok(!door.includes('getViewerMe'), 'door must not read the session');
  });

  it('visits reuse the draft pipeline with session-detected region/city', () => {
    const visits = be('modules/field-logger/visits.ts');
    assert.ok(visits.includes('createDraftFromSubmission'), 'visits bypass the draft pipeline');
    assert.ok(visits.includes('session.region') && visits.includes('session.city'), 'region/city must come from the detected check-in session');
    assert.ok(!visits.includes('body?.region') && !visits.includes('input?.region'), 'the phone can smuggle a region');
    assert.ok(visits.includes('buildVisitMapping'), 'no identity mapping for phone keys');
    assert.ok(visits.includes('getAllowedTypeBases'), 'client type is not validated');
  });

  it('the phone is its own website, not dashboard field mode', () => {
    assert.throws(() => fe('field-logger/FieldGate.tsx'), /ENOENT/, 'dashboard field mode is back');
    assert.throws(() => fe('field-logger/storage.ts'), /ENOENT/, 'dashboard field-mode flag is back');
    const page = fe('app/page.tsx');
    assert.ok(!page.includes('FieldGate'), 'the shell still mounts the field gate');
    assert.ok(!fe('components/LoginScreen.tsx').includes('Field Logger on this phone'), 'sign-in still offers field mode');
    assert.ok(web('src/App.tsx').includes('FieldApp'), 'the web app has no phone surface');
    assert.ok(web('src/lib/api.ts').includes('/api/field-logger/pair'), 'the web app cannot pair');
    assert.ok(!web('src/lib/api.ts').includes('VITE_'), 'the web app bakes an API host');
    assert.ok(web('functions/api/[[path]].ts').includes('API_WORKER_URL'), 'the proxy has no worker override');
  });
});

describe('daily expenses (mig 0229)', () => {
  const mig = readFileSync(join(BACKEND_DIR, 'migrations/0229_field_logger_expenses.sql'), 'utf8');

  it('keeps one report per staffer per day and metadata for R2 receipts', () => {
    for (const table of ['"FieldExpenseReport"', '"FieldExpenseReceipt"']) {
      assert.ok(mig.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `${table} missing`);
    }
    assert.ok(mig.includes('"FieldExpenseReport_member_day_key"'), 'one report per day missing');
    assert.ok(mig.includes('"FieldExpenseReceipt_r2key_key"'), 'receipt key uniqueness missing');
    const shim = be('shared/d1-prisma.ts');
    for (const model of ['FieldExpenseReport', 'FieldExpenseReceipt']) {
      assert.match(schema, new RegExp(`model ${model} \\{[\\s\\S]*?@id @default\\(uuid\\(\\)\\)`));
      assert.match(shim, new RegExp(`${model}: 'id'`), `${model} missing from ID_FIELDS`);
    }
  });

  it('binds a private R2 bucket for receipts', () => {
    const toml = readFileSync(join(BACKEND_DIR, 'wrangler.toml'), 'utf8');
    assert.ok(toml.includes('binding = "FIELD_RECEIPTS"'), 'FIELD_RECEIPTS binding missing');
    assert.ok(toml.includes('bucket_name = "founder-os-field-receipts"'), 'receipt bucket name missing');
    assert.ok(be('worker/context.ts').includes('FIELD_RECEIPTS?: R2Bucket'), 'Bindings missing FIELD_RECEIPTS');
  });

  it('totals on the server and never rewrites a settled report', () => {
    const expenses = be('modules/field-logger/expenses.ts');
    assert.ok(expenses.includes('totalPaise: faresPaise + hotelPaise + mealPaise'), 'total is not server-computed');
    assert.ok(!expenses.includes('input?.total'), 'the phone can smuggle a total');
    assert.ok(expenses.includes('already ${existing.status}'), 'settled reports are rewritable');
    assert.ok(expenses.includes('A reject needs a note'), 'reject without a note is allowed');
    assert.ok(expenses.includes('MAX_RECEIPT_BYTES'), 'receipt size is unbounded');
    assert.ok(expenses.includes('Proof required for:'), 'mandatory proof per non-zero head missing');
    assert.ok(expenses.includes("'draft'"), 'report draft stage for proof uploads missing');
    assert.ok(expenses.includes('EXPENSE_HEADS') && expenses.includes('fares'), 'fares/hotel/meal heads missing');
  });

  it('expense proofs are head-tagged and multi-proof per head', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations/0282_field_logger_district_and_proofs.sql'), 'utf8');
    assert.match(sql, /ALTER TABLE "FieldExpenseReport" ADD COLUMN faresPaise/);
    assert.match(sql, /ALTER TABLE "FieldExpenseReceipt" ADD COLUMN head/);
    const expenses = be('modules/field-logger/expenses.ts');
    assert.match(expenses, /finalizeExpense/);
    assert.match(expenses, /x-expense-head|rawHead/);
    const routes = be('worker/routes/field-logger-expenses.ts');
    assert.match(routes, /app\.post\("\/api\/field-logger\/expenses\/:id\/submit"/);
    assert.match(routes, /x-expense-head/);
    const tab = web('src/components/field/ExpenseTab.tsx');
    assert.match(tab, /multiple/);
    assert.match(tab, /finalizeExpense/);
    assert.match(tab, /Local \+ station/);
    assert.match(tab, /proof-btn/);
    assert.match(tab, /proof-chip/);
    assert.match(tab, /proof-count/);
    assert.ok(!tab.includes('ExpenseHistoryCard'), 'duplicate My expenses section still mounted');
    assert.ok(!tab.includes('Submit for review'), 'duplicate draft submit action still on the phone');
    assert.ok(!existsSync(join(REPO_ROOT, 'web/field-logger/frontend/src/components/field/ExpenseHistoryCard.tsx')));
    const days = fe('components/field-logger/FieldExpenseDays.tsx');
    assert.match(days, /Fares \{money\(e\.fares\)\}/);
    assert.match(days, /Hotel \{money\(e\.hotelStay\)\}/);
    assert.match(days, /Meal \{money\(e\.outstationMeal\)\}/);
    assert.match(days, /Lightbox/);
    assert.match(days, /type="date"/);
    assert.match(days, /byDay/);
  });

  it('expense routes register beside pairing', () => {
    assert.ok(be('worker.ts').includes('registerFieldLoggerExpenseRoutes(app)'), 'expense routes not registered');
  });
});

describe('expense surfaces (web phone tab + console review)', () => {
  it('the web phone mounts both tabs and the expense form totals live', () => {
    assert.ok(web('src/components/field/FieldApp.tsx').includes('ExpenseTab'), 'Expense tab is not mounted');
    const tab = web('src/components/field/ExpenseTab.tsx');
    assert.ok(tab.includes('Total expense'), 'no live total on the expense form');
    assert.ok(tab.includes('uploadReceipt'), 'receipts cannot be attached');
    assert.ok(!tab.includes('input?.total'), 'the phone can smuggle a total');
  });

  it('the console reviews with own-region scoping through the shared day-wise monitor', () => {
    assert.ok(fe('components/SalesControllerPanel.tsx').includes('<ExpenseReview'), 'review queue is not mounted');
    const review = fe('components/field-logger/ExpenseReview.tsx');
    assert.ok(review.includes('FieldExpenseDays'), 'review queue does not reuse the shared day-wise monitor');
    const days = fe('components/field-logger/FieldExpenseDays.tsx');
    assert.ok(days.includes('reviewConsoleExpense'), 'no approve/reject action');
    assert.ok(days.includes('A reject needs a note'), 'reject without a note is allowed');
    assert.ok(days.includes('/api/sales/field/receipts/'), 'receipts are not readable in review');
    assert.match(be('worker/routes/field-logger-expenses.ts'), /memberName/);
  });
});

describe('field dashboard (region tabs + per-staff activity)', () => {
  it('retires the legacy visit book and composes the logger pipeline', () => {
    const panel = fe('components/FieldStaffPanel.tsx');
    assert.ok(!panel.includes('field-staff-panel/'), 'legacy visit cards are still mounted');
    assert.ok(!panel.includes('<FieldExpenseCalendar'), 'legacy expense calendar is still mounted');
    assert.ok(!panel.includes('fetchFieldStaff'), 'legacy check-in book is still read');
    assert.ok(panel.includes('fetchFieldRegions'), 'region tabs are not catalog-driven');
    assert.ok(!panel.includes('"R1"') && !panel.includes("'R1'"), 'region codes are hardcoded');
    assert.ok(panel.includes('StaffActivityCard'), 'no per-staff activity sections');
    assert.ok(panel.includes('DraftInbox'), 'visit review does not reuse DraftInbox');
    assert.ok(panel.includes('RouteMap'), 'the tour map is not on the dashboard');
    assert.ok(panel.includes('DistrictSequence'), 'district sequence is not a separate section');
    assert.ok(panel.includes('FieldExpenseDays'), 'day-wise expenses are not on the dashboard');
    assert.ok(panel.includes('VisitSessionsCard'), 'check-ins are not on the dashboard');
    assert.ok(panel.includes('CheckInDrawer'), 'check-in detail drawer is not wired');
    assert.match(panel, /lg:grid-cols-2/);
  });

  it('per-staff cards count cheaply and review lazily', () => {
    const card = fe('components/field-logger/StaffActivityCard.tsx');
    assert.ok(card.includes('fetchDraftList'), 'visit counts do not come from the draft queue');
    assert.ok(card.includes('limit: 1'), 'counts fetch full lists instead of a limit-1 read');
    assert.ok(card.includes('DraftInbox'), 'report review does not reuse DraftInbox');
    assert.ok(card.includes('fetchConsoleExpenses'), 'expenses are not tracked per staffer');
  });

  it('the console expenses list filters to one staffer', () => {
    assert.ok(be('worker/routes/field-logger-expenses.ts').includes('staffId'), 'no per-staff expense filter');
    assert.ok(fe('field-logger/api.ts').includes('staffId'), 'console fetcher cannot ask for one staffer');
  });
});

describe('tour map (Leaflet + OpenStreetMap)', () => {
  it('renders numbered stops with hub start/end and no keys', () => {
    const map = fe('components/field-logger/RouteMap.tsx');
    assert.ok(map.includes('tile.openstreetmap.org'), 'tiles are not OpenStreetMap');
    assert.ok(!map.includes('apiKey') && !map.includes('API_KEY') && !map.includes('token'), 'the map needs no keys');
    assert.ok(map.includes('HUB'), 'no hub start marker');
    assert.ok(map.includes('fitBounds'), 'the tour is not framed on region switch');
    assert.ok(map.includes('scrollWheelZoom'), 'page scroll is hijacked by the map');
    const stops = fe('components/field-logger/route-stops.ts');
    assert.ok(stops.includes('resolveStop'), 'stops do not resolve through the geo index');
    assert.ok(map.includes('buildRouteStops'), 'map does not use the shared stop resolver');
  });

  it('every visiting-order stop lands on the geo index', () => {
    const geo = readFileSync(join(FRONTEND_SRC, 'field-logger/route-geo.ts'), 'utf8');
    assert.ok(geo.includes('GENERATED from resources/json/india_route_districts_by_region.json'), 'geo source untracked');
    const route = JSON.parse(readFileSync(join(BACKEND_DIR, 'src/modules/campaigns/route-districts.json'), 'utf8'));
    const names = new Set();
    for (const zone of Object.keys(route)) for (const d of route[zone]) names.add(JSON.stringify(d));
    const missing = [...names].filter((q) => !geo.includes(q));
    assert.deepEqual(missing, [], `stops off the geo index: ${missing.slice(0, 5).join(', ')}`);
  });

  it('duplicate district names resolve by active region (Bilaspur HP/CG, Pratapgarh RJ/UP)', () => {
    const bilR1 = routeGeo.resolveStop('Bilaspur', 'R1');
    const bilR2 = routeGeo.resolveStop('Bilaspur', 'R2');
    assert.deepEqual([bilR1.lat, bilR1.lon], [31.34, 76.76]);
    assert.deepEqual([bilR2.lat, bilR2.lon], [22.08, 82.15], 'R2 Bilaspur must map to Chhattisgarh, not Himachal/J&K');
    const pratR2 = routeGeo.resolveStop('Pratapgarh', 'R2');
    const pratR3 = routeGeo.resolveStop('Pratapgarh', 'R3');
    assert.deepEqual([pratR2.lat, pratR2.lon], [24.03, 74.78]);
    assert.deepEqual([pratR3.lat, pratR3.lon], [25.9, 81.99]);
    assert.equal(routeGeo.resolveStop('Bilaspur', ''), null, 'ambiguous name without region must not guess');
    assert.equal(routeGeo.resolveStop('Mumbai', 'R4').district, 'Mumbai City');
    assert.equal(routeGeo.resolveStop('Aurangabad', 'R3').lat, 24.75, 'Bihar Aurangabad stays in R3');
  });

  it('map shows live pins + focus without road geometry and sequence lives in its own section', () => {
    const map = fe('components/field-logger/RouteMap.tsx');
    assert.ok(!map.includes('fetchFieldRouteGeometry'), 'road geometry must be removed from the field dashboard');
    assert.ok(!map.includes('roadLegend'), 'road legend must be removed');
    assert.ok(!map.includes('Road route unavailable'), 'road route error copy must be removed');
    assert.ok(!/L\.polyline/.test(map), 'route/straight-line connector returned');
    assert.match(map, /Currently here/);
    assert.match(map, /staffLocations/);
    assert.match(map, /focus/);
    const seq = fe('components/field-logger/DistrictSequence.tsx');
    assert.match(seq, /You are here/);
    assert.match(seq, /Next/);
    assert.match(seq, /Start/);
    assert.match(seq, /End/);
    assert.match(seq, /buildRouteStops/);
    // Leaflet is same-origin vendored + RouteMap is statically imported: no CDN
    // or hashed lazy chunk can leave the map container blank.
    assert.match(map, /\/vendor\/leaflet\/leaflet\.js/);
    assert.ok(!map.includes('unpkg.com'), 'Leaflet still depends on the unpkg CDN');
    assert.ok(existsSync(join(REPO_ROOT, 'founder-os_frontend/public/vendor/leaflet/leaflet.js')));
    assert.ok(existsSync(join(REPO_ROOT, 'founder-os_frontend/public/vendor/leaflet/leaflet.css')));
    const panel = fe('components/FieldStaffPanel.tsx');
    assert.ok(!panel.includes('next/dynamic'), 'RouteMap is still a lazy chunk');
    assert.match(panel, /import RouteMap from "@\/components\/field-logger\/RouteMap"/);
  });
});

describe('auto-detected district + live field location (mig 0282)', () => {
  it('stores latest location with detected district/area and exposes phone/console routes', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations/0282_field_logger_district_and_proofs.sql'), 'utf8');
    for (const col of ['district', 'region', 'state', 'area']) {
      assert.match(sql, new RegExp(`ALTER TABLE "FieldStaffLocation" ADD COLUMN ${col}`), `${col} missing`);
    }
    const loc = be('modules/field-logger/location.ts');
    assert.match(loc, /ON CONFLICT\(memberId\) DO UPDATE/);
    assert.match(loc, /detectFieldLocation/);
    assert.match(loc, /reverseGeocodePlace/);
    const detect = be('modules/field-logger/district-detect.ts');
    assert.match(detect, /allDistrictStops/);
    assert.match(detect, /stateChoices/);
    assert.match(detect, /detectNearestDistrict/);
    assert.match(detect, /resolveStateName/);
    assert.match(detect, /reverseGeocodePlace/);
    const route = be('worker/routes/field-logger.ts');
    assert.match(route, /app\.post\("\/api\/field-logger\/location"/);
    assert.match(route, /app\.get\("\/api\/field-logger\/clients"/);
    assert.match(route, /app\.get\("\/api\/sales\/field\/locations"/);
    assert.match(route, /app\.get\("\/api\/sales\/field\/regions"/);
    assert.ok(!route.includes('/api/field-logger/next-visit'), 'next-visit retired');
    assert.ok(!route.includes('/api/sales/field/route/geometry'), 'road geometry retired');
    assert.match(fe('field-logger/api.ts'), /fetchFieldLocations/);
    assert.match(fe('field-logger/api.ts'), /fetchFieldRegions/);
    const panel = fe('components/FieldStaffPanel.tsx');
    assert.match(panel, /fetchFieldLocations/);
    assert.match(panel, /staffLocations=/);
  });

  it('pairing is staffer-scoped (no city posting) and district detection scopes client search', () => {
    const routes = be('worker/routes/field-logger.ts');
    assert.ok(!routes.includes('/api/sales/field/postings'), 'city posting route retired');
    const pairing = be('modules/field-logger/pairing.ts');
    assert.ok(pairing.includes('listActiveFieldStaff'));
    const sessions = be('modules/field-logger/sessions.ts') + '\n' + be('modules/field-logger/session-place.ts');
    assert.match(sessions, /detectFieldLocation/);
    assert.doesNotMatch(sessions, /outside your assigned region/);
    const route = be('worker/routes/field-logger.ts');
    assert.match(route, /listCustomerChoicesForState/);
    assert.doesNotMatch(route, /outside your assigned regions/);
    const visits = be('modules/field-logger/visits.ts');
    assert.match(visits, /session\.region/);
    const customers = be('modules/field-reporting/customers.ts');
    assert.match(customers, /listCustomerChoicesForState/);
    assert.match(customers, /customerTypesFromRow/);
    const consoleUi = fe('components/field-logger/PairingConsole.tsx');
    assert.match(consoleUi, /Pair phone/);
    assert.ok(!consoleUi.includes('saveFieldPosting'), 'pairing still saves a city posting');
    assert.ok(!consoleUi.includes('cityDraft'), 'city picker still present');
  });

  it('phone shares foreground GPS and detects the district without the on-demand route UI', () => {
    const app = web('src/components/field/FieldApp.tsx');
    assert.match(app, /watchPosition/);
    assert.match(app, /updateLocation/);
    assert.ok(!app.includes('LiveVisitTools'), 'on-demand route card still mounted');
    assert.ok(!existsSync(join(REPO_ROOT, 'web/field-logger/frontend/src/components/field/LiveVisitTools.tsx')));
    assert.match(web('src/lib/api.ts'), /\/api\/field-logger\/location/);
    assert.ok(!web('src/lib/api.ts').includes('/api/field-logger/next-visit'), 'next-visit call still in phone api');
    assert.match(web('src/lib/api.ts'), /fetchStateClients/);
    const checkin = web('src/components/field/CheckInCard.tsx');
    assert.match(checkin, /clientsByState/);
    assert.match(checkin, /activeState/);
    assert.doesNotMatch(checkin, /getFreshFix/, 'check-in must not wait for a fresh GPS fix');
    const store = web('src/hooks/useFieldStore.ts');
    assert.match(store, /detectLocalDistrict/);
    assert.match(store, /clientsByState/);
    assert.match(store, /setActiveState/);
    const geo = web('src/lib/geo.ts');
    assert.match(geo, /detectLocalDistrict/);
  });

  it('removes the discarded road-route and optimizer modules', () => {
    assert.ok(!existsSync(join(BACKEND_DIR, 'src/modules/field-logger/route-geometry.ts')));
    assert.ok(!existsSync(join(BACKEND_DIR, 'src/modules/field-logger/routing.ts')));
    assert.ok(!existsSync(join(BACKEND_DIR, 'src/modules/field-logger/next-visit.ts')));
    assert.ok(!existsSync(join(REPO_ROOT, 'deploy/optimizer')));
    assert.ok(!existsSync(join(REPO_ROOT, 'deploy/osrm')));
  });
});

describe('field visit sessions + offline phone + routing failover (mig 0262)', () => {
  it('creates a check-in/check-out ledger with one active session per staffer', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations/0262_field_visit_sessions.sql'), 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "FieldVisitSession"/);
    assert.match(sql, /UNIQUE INDEX IF NOT EXISTS "ux_FieldVisitSession_active_member"[\s\S]*WHERE "status" = 'active'/);
    assert.match(sql, /"checkinLat" REAL NOT NULL/);
    assert.match(sql, /"checkoutLat" REAL/);
    assert.match(sql, /"visitId" TEXT NOT NULL DEFAULT ''/);
  });

  it('gates visit filing on check-in and stores GPS as visit data', () => {
    const sessions = be('modules/field-logger/sessions.ts');
    assert.match(sessions, /startVisitSession/);
    assert.match(sessions, /finishVisitSession/);
    assert.doesNotMatch(sessions, /File the visit before checking out/, 'check-out must not block on a filed visit');
    assert.match(sessions, /checkoutVisitFields/);
    assert.match(sessions, /checkinVisitFields/);
    assert.match(sessions, /appendCheckoutToDraft/);
    const visits = be('modules/field-logger/visits.ts');
    assert.match(visits, /Check in at the client before filing this visit/);
    assert.match(visits, /checkinVisitFields\(session\)/);
    assert.match(visits, /linkVisitToSession/);
    const routes = be('worker/routes/field-logger.ts') + '\n' + be('worker/routes/field-logger-sessions.ts');
    for (const path of [
      '/api/field-logger/bootstrap', '/api/field-logger/active-visit',
      '/api/field-logger/checkin', '/api/field-logger/checkout',
      '/api/field-logger/visit-session/cancel', '/api/field-logger/visit-sessions',
      '/api/sales/field/visit-sessions',
    ]) assert.ok(routes.includes(path), `${path} missing`);
    const bootstrap = be('modules/field-logger/bootstrap.ts');
    assert.match(bootstrap, /listCustomerChoicesForCity/);
    assert.match(bootstrap, /schemas/);
    assert.match(readFileSync(join(BACKEND_DIR, 'src/shared/audit-catalog.ts'), 'utf8'), /fieldvisit\.checked_in/);
  });

  it('bootstrap carries all districts/states/location so the phone can scope clients offline per state', () => {
    const bootstrap = be('modules/field-logger/bootstrap.ts');
    assert.match(bootstrap, /allDistrictStops/);
    assert.match(bootstrap, /stateChoices/);
    assert.match(bootstrap, /regions: memberRegions/);
    assert.match(bootstrap, /getFieldLocation/);
    assert.match(bootstrap, /location,/);
    assert.match(bootstrap, /pendingVisits/);
    const store = web('src/hooks/useFieldStore.ts');
    assert.match(store, /clientsByState/);
    assert.match(store, /loadStateClients/);
  });

  it('makes the phone offline-first: shell cache, IDB queue, ordered sync, check-in gate', () => {
    assert.ok(existsSync(join(REPO_ROOT, 'web/field-logger/frontend/scripts/build-sw.mjs')));
    assert.match(web('package.json'), /build-sw\.mjs/);
    assert.match(web('src/main.tsx'), /serviceWorker\.register\("\/sw\.js"\)/);
    assert.match(web('public/_headers'), /\/sw\.js[\s\S]*no-cache/);
    const offline = web('src/lib/offline.ts');
    assert.match(offline, /indexedDB\.open/);
    assert.match(offline, /type QueueKind = "checkin" \| "visit" \| "visit-update" \| "checkout" \| "cancel" \| "attachment" \| "attachment-delete"/);
    const store = web('src/hooks/useFieldStore.ts');
    assert.match(store, /readQueue/);
    assert.match(store, /if \(item\.error\)/);
    assert.match(store, /navigator\.onLine/);
    assert.match(store, /checkInVisit/);
    assert.match(store, /checkOutVisit/);
    assert.match(web('src/components/field/FieldApp.tsx'), /useFieldStore/);
    const visitTab = web('src/components/field/VisitTab.tsx');
    assert.match(visitTab, /!session && <CheckInCard/);
    assert.match(visitTab, /visitEditable &&/);
    assert.match(visitTab, /<VisitForm/);
    assert.match(visitTab, /wakeLock/);
    const geo = web('src/lib/geo.ts');
    assert.match(geo, /enableHighAccuracy: true/);
    assert.match(geo, /maximumAge: 0/);
    assert.match(geo, /getBestEffortFix/);
  });

  it('shows compact check-ins that open a full detail drawer with report actions', () => {
    assert.match(fe('field-logger/api.ts'), /fetchFieldVisitSessions/);
    assert.match(fe('field-logger/api.ts'), /fetchFieldVisitSession/);
    assert.match(fe('components/FieldStaffPanel.tsx'), /VisitSessionsCard/);
    const card = fe('components/field-logger/VisitSessionsCard.tsx');
    assert.match(card, /Checked in/);
    assert.match(card, /Checked out/);
    assert.match(card, /Visit filed/);
    assert.match(card, /onSelect/);
    const drawer = fe('components/field-logger/CheckInDrawer.tsx');
    assert.match(drawer, /Drawer/);
    assert.match(drawer, /fetchFieldVisitSession/);
    assert.match(drawer, /Open visit report/);
    assert.match(drawer, /google\.com\/maps\/search/);
    assert.match(drawer, /Locate on map/);
    const routes = be('worker/routes/field-logger-sessions.ts');
    assert.match(routes, /app\.get\("\/api\/sales\/field\/visit-sessions\/:id"/);
    assert.match(routes, /getDraftByExternal/);
    assert.match(fe('components/FieldStaffPanel.tsx'), /DraftDialog/);
  });

  it('phone check-in is one tap that saves its timestamp without waiting for GPS', () => {
    const card = web('src/components/field/CheckInCard.tsx');
    assert.ok(!card.includes('Use my location'), 'separate location button still present');
    assert.ok(!card.includes('Refresh location'), 'separate refresh location button still present');
    assert.match(card, /Check in at/);
    assert.doesNotMatch(card, /getFreshFix/, 'check-in must not wait for a fresh GPS fix');
    assert.doesNotMatch(card, /store\.updateLocation\(fix\)/, 'check-in must not await a server location write');
    assert.match(card, /store\.checkIn/);
    assert.match(card, /capturedAt: new Date\(\)\.toISOString\(\)/);
    const session = web('src/components/field/VisitSessionCard.tsx');
    assert.doesNotMatch(session, /getBestEffortFix/, 'check-out must not wait for GPS');
  });
});

describe('compact audit trail (Customer Master)', () => {
  it('reads like the CRM order panel trail: what, who, when, old → new', () => {
    const trail = fe('components/master-data/customer-drawer/AuditTrail.tsx');
    assert.ok(trail.includes('order panel'), 'trail is not modeled on the CRM audit block');
    assert.ok(trail.includes('COLLAPSED'), 'the trail renders unbounded instead of compact');
    assert.ok(trail.includes('Show all'), 'there is no expand for the full trail');
    assert.ok(trail.includes('rowDiffs'), 'no field-level old → new lines');
    assert.ok(trail.includes('actorName'), 'entries do not name who changed it');
  });
});

describe('worker shim exposes the field models', () => {
  it('every field-logger model has a D1PrismaClient getter (else the worker 500s)', () => {
    const shim = be('shared/d1-prisma.ts');
    for (const model of ['FieldPairingCode', 'FieldDevice', 'FieldStaffPosting', 'FieldExpenseReport', 'FieldExpenseReceipt']) {
      const getter = model[0].toLowerCase() + model.slice(1);
      assert.ok(
        shim.includes(`get ${getter}() { return this.model('${model}'); }`),
        `prisma.${getter} is undefined in the worker — console/door writes 500`,
      );
    }
  });
});
