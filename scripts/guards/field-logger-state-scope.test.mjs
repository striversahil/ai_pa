// field-logger-state-scope.test.mjs — Guard: field visits scope by the active
// state (not a detected district / assigned region), check-in/out timestamps
// save instantly with best-effort GPS, and "My visits" shows only pending
// checked-out visits without a filed report.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, REPO_ROOT, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const web = (...p) => readFileSync(join(REPO_ROOT, 'web/field-logger/frontend', ...p), 'utf8');

const sessions = await import(pathToFileURL(await bundleWorkerToFile([
  ['initD1', 'shared/prisma-d1.ts'],
  ['startVisitSession, finishVisitSession, listPendingVisitSessionsForMember', 'modules/field-logger/sessions.ts'],
])).href);

function seedDb() {
  const { sql, db } = sqliteD1([
    'FieldVisitSession', 'FieldStaffLocation', 'SalesGeoState', 'core_log', 'CacheGen', 'CustomerUnit',
  ]);
  sessions.initD1({ DB: db });
  insertRow(sql, 'SalesGeoState', {
    stateKey: 'uttar-pradesh', state: 'Uttar Pradesh', rawState: 'Uttar Pradesh',
    isUniqueAmongRegion: 0, regions: JSON.stringify(['R1', 'R2']), cityCount: 1, pincodeCount: 1,
    payload: JSON.stringify([{
      city_hub: { name: 'Saharanpur', latitude: 29.968, longitude: 77.555 },
      pincode_range: ['247001'], region: 'R1', regionCode: 'R1',
    }]),
    updatedAt: '2027-01-01', updatedBy: 'test',
  });
  return { sql, db };
}

describe('field logger state-scoped access', () => {
  it('scopes clients and search by whole state, never assigned region/district', () => {
    const route = be('worker', 'routes', 'field-logger.ts');
    assert.match(route, /query\("state"\)/);
    assert.match(route, /listCustomerChoicesForState/);
    assert.match(route, /searchCustomerChoices\([\s\S]*?state, "state"\)/);
    assert.doesNotMatch(route, /outside your assigned regions/);
    const customers = be('modules', 'field-reporting', 'customers.ts');
    assert.match(customers, /export async function listCustomerChoicesForState/);
    assert.match(customers, /AND "state" = \?/);
    const detect = be('modules', 'field-logger', 'district-detect.ts');
    assert.match(detect, /export async function allDistrictStops/);
    assert.match(detect, /export async function resolveStateName/);
    assert.match(detect, /reverseGeocodePlace/);
    const sessionsSrc = be('modules', 'field-logger', 'sessions.ts');
    const placeSrc = be('modules', 'field-logger', 'session-place.ts');
    assert.doesNotMatch(sessionsSrc + placeSrc, /outside your assigned region|No region is assigned/);
    assert.match(placeSrc, /input\?\.state/);
    assert.match(placeSrc, /hintedState/);
  });

  it('allows a check-in in a state without assigned region or fresh GPS, and keeps pending visits', async () => {
    const { db } = seedDb();
    // Member is assigned another region and has no posting; state + district are enough.
    const member = { id: 'm1', name: 'Field One', salesRegions: JSON.stringify(['R3']) };
    const out = await sessions.startVisitSession(db, member, { id: 'd1' }, null, {
      sessionId: 'session-state-0001', clientName: 'Acme Mill', clientType: 'Flour Mill',
      state: 'Uttar Pradesh', district: 'Saharanpur', capturedAt: '2026-12-01T10:00:00.000Z',
    });
    assert.equal(out.created, true);
    assert.equal(out.session.region, 'R1');
    assert.equal(out.session.city, 'Saharanpur');
    assert.equal(out.session.checkinLat, 0, 'no GPS check-in is accepted');
    assert.equal(out.session.checkinAt, '2026-12-01T10:00:00.000Z');

    const closed = await sessions.finishVisitSession(db, member, {
      sessionId: out.session.id, capturedAt: '2026-12-01T10:05:00.000Z', gps: 'unavailable',
    });
    assert.equal(closed.session.status, 'completed');
    assert.equal(closed.session.checkoutGps, 'unavailable');
    assert.equal(closed.session.checkoutAt, '2026-12-01T10:05:00.000Z');
    const pending = await sessions.listPendingVisitSessionsForMember(db, 'm1');
    assert.deepEqual(pending.map((row) => row.id), [out.session.id]);
  });
});

describe('field logger instant timestamps + pending-only visits (phone)', () => {
  it('check-in/out capture tap time without waiting for GPS or network', () => {
    const card = web('src', 'components', 'field', 'CheckInCard.tsx');
    assert.doesNotMatch(card, /getFreshFix/);
    assert.doesNotMatch(card, /store\.updateLocation\(fix\)/);
    assert.match(card, /capturedAt: new Date\(\)\.toISOString\(\)/);
    const session = web('src', 'components', 'field', 'VisitSessionCard.tsx');
    assert.doesNotMatch(session, /getBestEffortFix/);
    assert.match(session, /store\.checkOut\(fix\)/);
    const store = web('src', 'hooks', 'useFieldStore.ts');
    assert.match(store, /const at = capturedAt \|\| now/);
    assert.match(store, /const capturedAt = now;/);
    assert.match(store, /\.\.\.\(hasFix \? \{ lat: fix!\.lat/);
    assert.doesNotMatch(store, /const capturedAt = fix\?\.capturedAt \|\| now/);
    const app = web('src', 'components', 'field', 'FieldApp.tsx');
    assert.match(app, /geoErrorMessage/);
    assert.match(app, /setGeoIssue/);
  });

  it('state selector drives the phone and My visits is pending-only', () => {
    const app = web('src', 'components', 'field', 'FieldApp.tsx');
    assert.match(app, /aria-label="Working state"/);
    assert.match(app, /store\.setActiveState/);
    assert.match(app, /Client types/);
    const checkin = web('src', 'components', 'field', 'CheckInCard.tsx');
    assert.match(checkin, /clientsByState/);
    assert.match(checkin, /loadStateClients/);
    assert.match(checkin, /Search all clients in/);
    const tab = web('src', 'components', 'field', 'VisitTab.tsx');
    assert.match(tab, /status === "completed" && !s\.visitId/);
    const history = web('src', 'components', 'field', 'VisitHistoryCard.tsx');
    assert.match(history, /Pending visits/);
    assert.match(history, /Complete visit/);
    const bootstrap = be('modules', 'field-logger', 'bootstrap.ts');
    assert.match(bootstrap, /listPendingVisitSessionsForMember/);
    assert.match(bootstrap, /pendingVisits/);
    const state = web('src', 'hooks', 'useFieldStore.ts');
    assert.match(state, /out\.pendingVisits/);
    assert.match(state, /clientsByState/);
    assert.match(state, /fetchLegacyDistrictClients/, 'rolling deploy falls back while the production Worker is older');
  });
});
