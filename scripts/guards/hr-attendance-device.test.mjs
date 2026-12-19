// hr-attendance-device.test.mjs — Guard: attendance lives INSIDE the HR
// dashboard (one app, not a second one).
//
// Founder request 2026-12-09: device pairing + QR/GPS punch checking happen
// under HR → Attendance (like the dialer's pairing code in Sales Controller),
// so the standalone attendance app is retired instead of run beside Founder
// OS. The invariants that make that safe:
//   1. the shared `crm` queue is ACKED for other producers, never retried;
//   2. /api/attendance/* is device-token auth (AUTH_EXEMPT), not a session;
//   3. a punch is EVIDENCE — it fills a blank time and never clears one HR
//      typed (`punchMerge` + the save path that applies it);
//   4. the QR payload + fix validation are mirrored (BE pure ↔ FE), so the
//      phone rejects the same fix the Worker would;
//   5. the employee surface is the SAME dashboard URL in device mode — NO
//      /device route and no second dashboard (founder decision 2026-12-10);
//   6. the pairing code is NUMERIC only (the phone's keypad has no letters).
//
// Founder report 2026-12-10: HR issued an alphanumeric code into a phone field
// that only accepts digits, so the code could never be typed. Codes are now
// digits only, on both the generator and the phone's input.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT } from './_bundle.mjs';

const be = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
const root = (p) => readFileSync(join(REPO_ROOT, p), 'utf8');

describe('attendance rides the shared crm queue', () => {
  const queue = be('automations/human-resources/attendance-queue.ts');

  it('binds a producer and a consumer on `crm`', () => {
    const toml = readFileSync(join(BACKEND_DIR, 'wrangler.toml'), 'utf8');
    assert.ok(/\[\[queues\.producers\]\]/.test(toml), 'no queue producer block');
    assert.ok(/binding = "ATTENDANCE_QUEUE"/.test(toml), 'producer binding missing');
    assert.ok(/\[\[queues\.consumers\]\]/.test(toml), 'no queue consumer block');
    const producer = toml.split('[[queues.producers]]')[1]?.split('[[queues.consumers]]')[0] ?? '';
    assert.ok(producer.includes('queue crm') || producer.includes('queue = "crm"'), 'producer is not on crm');
    const consumer = toml.split('[[queues.consumers]]')[1] ?? '';
    assert.ok(consumer.includes('crm'), 'consumer is not on crm');
    assert.ok(be('worker/context.ts').includes('ATTENDANCE_QUEUE'), 'Bindings lost ATTENDANCE_QUEUE');
  });

  it('acks foreign events and only retries its own failure', () => {
    assert.ok(queue.includes("ATTENDANCE_QUEUE_SOURCE = 'attendance-system'"), 'queue source renamed');
    const foreign = queue.slice(queue.indexOf('body?.source !== ATTENDANCE_QUEUE_SOURCE'));
    const branch = foreign.slice(0, foreign.indexOf('continue'));
    assert.ok(branch.includes('message.ack()'), 'a foreign event is not acked');
    assert.ok(!branch.includes('retry'), 'a foreign event must never be retried');
    assert.ok(queue.includes('message.retry({ delaySeconds: 30 })'), 'own failures no longer retry');
    assert.ok(be('worker.ts').includes('handleAttendanceQueue'), 'the queue handler is not wired');
    const worker = be('worker.ts');
    assert.ok(worker.includes("await import('./automations/human-resources/attendance-queue')"), 'queue code must load lazily');
    assert.ok(!/^import .*attendance-queue/m.test(worker), 'queue module is a static import');
  });

  it('records every attendance event type it claims', () => {
    for (const type of ['attendance.punch', 'attendance.hr-edit', 'attendance.device.paired', 'attendance.device.revoked']) {
      assert.ok(queue.includes(`'${type}'`), `${type} not declared`);
    }
    assert.ok(be('worker/routes/human-resources.ts').includes("'attendance.hr-edit'"), 'an HR save emits no event');
    assert.ok(be('worker/routes/attendance-device.ts').includes("'attendance.punch'"), 'a punch emits no event');
  });
});

describe('the device API is token-authenticated, not session-authenticated', () => {
  it('/api/attendance/ is AUTH_EXEMPT so a phone without a login can punch', () => {
    const ctx = be('worker/context.ts');
    const exempt = ctx.slice(ctx.indexOf('AUTH_EXEMPT'));
    assert.ok(exempt.slice(0, 4000).includes("'/api/attendance/'"), '/api/attendance/ is not exempt');
  });

  it('refuses an unpaired/revoked device with one clear message', () => {
    const route = be('worker/routes/attendance-device.ts');
    assert.ok(route.includes('device_unauthorized'), 'no device_unauthorized code');
    assert.ok(route.includes('Pair this device again'), 'the re-pair message is missing');
    assert.ok(route.includes('registerAttendanceDeviceRoutes'));
    assert.ok(be('worker.ts').includes('registerAttendanceDeviceRoutes(app)'), 'device routes not registered');
    assert.ok(be('worker.ts').includes('registerHrAttendanceScannerRoutes(app)'), 'HR scanner routes not registered');
  });

  it('the HR side stays behind the human-resources gate', () => {
    const route = be('worker/routes/hr-attendance-scanner.ts');
    assert.ok(route.includes("from './hr-route-shared'"), 'HR scanner does not use the HR gate');
    const calls = route.match(/await access\(c\)/g) ?? [];
    const handlers = route.match(/app\.(get|put|post|delete)\(/g) ?? [];
    assert.ok(calls.length >= handlers.length, 'a scanner route skips access()');
  });
});

describe('a punch is evidence and never clears an HR record', () => {
  const pure = be('automations/human-resources/attendance-punch.ts');

  it('punchMerge only fills blanks', () => {
    assert.ok(pure.includes("if (punch.kind === 'in' && !String(row.inTime ?? '').trim()) fill.inTime = punch.time"), 'inTime fill rule changed');
    assert.ok(pure.includes("if (punch.kind === 'out' && !String(row.outTime ?? '').trim()) fill.outTime = punch.time"), 'outTime fill rule changed');
    const writes = pure.split('\n').filter((l) => /fill\.(inTime|outTime) = /.test(l));
    assert.equal(writes.length, 2, 'punchMerge gained an unguarded time write');
    for (const line of writes) assert.ok(line.includes('!String(row.'), `unguarded time write: ${line.trim()}`);
  });

  it('the HR save path cannot edit check-in times (punches are the only source)', () => {
    const attendance = be('automations/human-resources/attendance.ts');
    const save = attendance.slice(attendance.indexOf('export async function saveAttendance'));
    assert.ok(save.includes('A remark is required to adjust attendance status'), 'adjusted statuses must carry a remark');
    assert.ok(!save.includes('row.inTime') && !save.includes('row.outTime'), 'HR adjustment must not write punch times');
    assert.ok(!attendance.includes('punchFill('), 'HR no longer fills punch evidence into saved rows');
    const service = be('automations/human-resources/attendance-punch-service.ts');
    assert.ok(service.includes('autoStatusFromPunch('), 'device punches must derive the status through the auto helper');
  });

  it('a punch needs BOTH proofs: an active office QR and a fresh accurate fix', () => {
    const service = be('automations/human-resources/attendance-punch-service.ts');
    assert.ok(service.includes('parseQrPayload'), 'the QR proof is not parsed');
    assert.ok(service.includes('validateFix'), 'the GPS proof is not validated');
    assert.ok(service.includes('isFreshCapture'), 'freshness is not checked');
    assert.ok(pure.includes('ATTENDANCE_QR_PREFIX = FOSA1.') || pure.includes("ATTENDANCE_QR_PREFIX = 'FOSA1.'"), 'QR prefix changed');
  });
});

describe('the phone mirrors the Worker so it rejects the same fix', () => {
  const bePunch = be('automations/human-resources/attendance-punch.ts');
  const fePunch = fe('attendance/punch.ts');

  it('carries the mirror comment naming the backend module', () => {
    assert.ok(fePunch.includes('mirror: founder-os_backend/src/automations/human-resources/attendance-punch.ts'), 'mirror comment missing');
  });

  it('shares the QR prefix, accuracy floor and geofence verdicts', () => {
    for (const name of ['ATTENDANCE_QR_PREFIX', 'parseQrPayload', 'validateFix', 'haversineM', 'isFreshCapture']) {
      assert.ok(bePunch.includes(name), `${name} missing on the backend`);
      assert.ok(fePunch.includes(name), `${name} missing on the frontend mirror`);
    }
    assert.ok(fePunch.includes('"FOSA1."') || fePunch.includes("'FOSA1.'"), 'FE QR prefix drifted');
    for (const code of ['poor_accuracy', 'outside_radius', 'invalid_location']) {
      assert.ok(bePunch.includes(code) && fePunch.includes(code), `${code} verdict drifted`);
    }
  });
});

describe('the employee surface is this app, not a second one', () => {
  it('renders the punch screen at the dashboard URL — there is no /device route', () => {
    assert.ok(!existsSync(join(FRONTEND_SRC, 'app/device')), 'a /device route exists again');
    assert.ok(
      !existsSync(join(REPO_ROOT, 'founder-os_frontend/public/manifest-attendance.webmanifest')),
      'the /device PWA manifest is back',
    );
    const page = fe('app/page.tsx');
    assert.ok(page.includes('DeviceGate'), 'the app shell does not gate device mode');
    assert.ok(!page.includes('components/attendance/AttendanceDevice'), 'page.tsx mounts the punch screen itself');
    const gate = fe('attendance/DeviceGate.tsx');
    assert.ok(gate.includes('isDeviceMode()'), 'the gate never reads device mode');
    assert.ok(gate.includes('AttendanceDevice'), 'the gate does not mount the punch screen');
    assert.ok(gate.includes('setDeviceMode(false)'), 'device mode cannot be exited');
    assert.ok(fe('components/LoginScreen.tsx').includes('setDeviceMode(true)'), 'sign-in has no way into device mode');
    assert.ok(root('founder-os_frontend/public/_redirects').includes('/device'), 'an old /device link has no redirect');
  });

  it('HR attendance is one tab set (records + QR + devices), not a new page', () => {
    const tab = fe('components/human-resources/AttendanceTab.tsx');
    for (const key of ['records', 'qr', 'devices']) {
      assert.ok(tab.includes(`"${key}"`) || tab.includes(`'${key}'`), `the ${key} sub-tab is missing`);
    }
    assert.ok(tab.includes('OfficeQr'), 'the office QR panel is not mounted');
    assert.ok(tab.includes('AttendanceDevices'), 'the paired-device panel is not mounted');
    assert.ok(!tab.includes('PunchChip'), 'the duplicate location chip below the filled time is back');
  });

  it('the dashboard shell keeps no device/punch UI of its own', () => {
    const page = fe('app/page.tsx');
    assert.ok(!page.includes('/api/attendance'), 'the app shell still talks to the device API');
  });

  it('attendance components never fetch directly (domain api.ts owns it)', () => {
    const dir = join(FRONTEND_SRC, 'components/attendance');
    assert.ok(existsSync(dir), 'components/attendance is missing');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
      const src = readFileSync(join(dir, file), 'utf8');
      assert.ok(!/\bfetch\(/.test(src), `${file} fetches directly`);
      assert.ok(!src.includes('/api/attendance'), `${file} hardcodes the API path`);
    }
    assert.ok(fe('attendance/api.ts').includes('"/api/attendance"'), 'the domain api lost the device address');
  });
});

describe('the pairing code is numeric only (phone keypad)', () => {
  const devices = be('automations/human-resources/attendance-devices.ts');
  const tokens = be('modules/device-calls/tokens.ts');

  it('HR issues a 6-digit code, never the dialer alphanumeric one', () => {
    assert.ok(/randomDigitCode\(6\)/.test(devices), 'attendance does not generate a 6-digit code');
    assert.ok(!/randomPairCode\(/.test(devices), 'attendance still uses the alphanumeric dialog code');
  });

  it('the digit generator draws 0-9 only, without modulo bias', () => {
    assert.ok(/DIGITS = '0123456789'/.test(tokens), 'the digit alphabet is not 0-9');
    const body = tokens.slice(tokens.indexOf('randomDigitCode'), tokens.indexOf('normalizePairCode'));
    assert.ok(/\[b % 10\]/.test(body), 'the generator does not reduce a byte to a digit');
    assert.ok(/b < 250/.test(body), 'the generator is not rejection-sampled');
  });

  it("the phone's code field accepts digits only", () => {
    const src = fe('components/attendance/AttendanceDevice.tsx');
    for (const bit of ['type="tel"', 'inputMode="numeric"', 'pattern="[0-9]*"', 'maxLength={6}', 'autoComplete="one-time-code"']) {
      assert.ok(src.includes(bit), `the code field is missing ${bit}`);
    }
    assert.ok(/function onlyDigits\(/.test(src), 'the phone has no digits-only normaliser');
    assert.ok(src.includes('.replace(/\\D+/g, "")') && src.includes('.slice(0, 6)'), 'the normaliser does not strip letters and cap at 6');
    assert.ok(!/setCode\(e\.target\.value\)/.test(src), 'the phone binds the raw input value');
    assert.ok(/code: onlyDigits\(code\)/.test(src), 'the phone sends the raw code to the worker');
  });

  it('the worker refuses a non-numeric code with the "type six digits" message', () => {
    const service = be('automations/human-resources/attendance-punch-service.ts');
    assert.ok(/!\/\^\\d\{6\}\$\/\.test\(code\)/.test(service), 'the pair endpoint accepts a lettered code');
    assert.ok(!/code\.length !== 6/.test(service), 'the pair endpoint still validates length only');
  });
});

describe('the standalone employee app connects through its own origin', () => {
  const APP = join(REPO_ROOT, 'web/Attendence_System/frontend');
  const app = (p) => readFileSync(join(APP, p), 'utf8');
  const appExists = (p) => existsSync(join(APP, p));

  it('serves the employee surface only — the passcode HR console is gone', () => {
    assert.ok(appExists('src/App.tsx'), 'the attendance app is missing');
    assert.ok(app('src/App.tsx').includes('EmployeeApp'), 'App.tsx does not mount the employee app');
    for (const gone of ['components/hr', 'styles/hr.css', 'styles/hr-tabs.css']) {
      assert.ok(!appExists('src/' + gone), 'the retired HR console is back: ' + gone);
    }
    assert.ok(!app('src/lib/api.ts').includes('/api/hr'), 'the app still calls the deleted HR API');
  });

  it('never bakes an API host (a retired worker made every call fail)', () => {
    for (const file of ['src/lib/api.ts', 'src/vite-env.d.ts', 'vite.config.ts', 'index.html']) {
      assert.ok(!app(file).includes('VITE_API_BASE'), file + ' still reads VITE_API_BASE');
    }
    const api = app('src/lib/api.ts');
    for (const path of ['/api/attendance/pair', '/api/attendance/me', '/api/attendance/punch', '/api/attendance/unpair']) {
      assert.ok(api.includes('"' + path + '"'), 'the app lost ' + path);
    }
    assert.ok(!/https?:\/\//.test(api), 'the app hardcodes an absolute API URL');
  });

  it('proxies /api/* from its own origin to the Founder OS worker', () => {
    const fn = readFileSync(join(APP, 'functions/api/[[path]].ts'), 'utf8');
    assert.ok(fn.includes('founder-os-worker.connect-bui2.workers.dev'), 'the proxy target is missing');
    assert.ok(fn.includes('API_WORKER_URL'), 'the proxy cannot be repointed');
    assert.ok(fn.includes('origin'), 'the proxy does not rewrite the origin header');
    assert.ok(app('public/_routes.json').includes('"/api/*"'), '_routes.json does not route /api');
  });

  it('device auth is a Bearer token on the same four endpoints as the dashboard', () => {
    assert.ok(app('src/lib/api.ts').includes('Bearer ${token}'), 'the app sends no Bearer token');
    const domain = fe('attendance/api.ts');
    assert.ok(domain.includes('const DEVICE = "/api/attendance"'), 'the dashboard lost the device base path');
    for (const verb of ['pair', 'me', 'punch', 'unpair']) {
      assert.ok(domain.includes('${DEVICE}/' + verb), 'the dashboard lost /' + verb);
    }
  });

  it('sends /hr to the Founder OS desk and keeps the SPA fallback', () => {
    const redirects = app('public/_redirects');
    assert.ok(redirects.includes('founder-os-frontend.pages.dev/human-resources'), '/hr does not reach the HR desk');
    assert.ok(/^\/\*\s+\/index\.html\s+200$/m.test(redirects), 'the SPA fallback is gone');
  });

  it('registers every scanner table in the D1 shim id map', () => {
    // AttendanceSite/Qr/Device/Punch are created through prisma.create() with no
    // explicit id. The shim only mints a uuid when the model is listed in
    // ID_FIELDS - without it the INSERT landed `id NULL` and create()'s read-back
    // threw, so pairing answered 500 {"error":"Request failed"} (2026-12-10).
    const shim = readFileSync(join(BACKEND_DIR, 'src/shared/d1-prisma.ts'), 'utf8');
    const map = shim.slice(shim.indexOf('const ID_FIELDS'), shim.indexOf('const UNIQUE_FIELDS'));
    for (const model of ['AttendanceSite', 'AttendanceQr', 'AttendanceDevice', 'AttendancePunch']) {
      assert.ok(new RegExp(model + ":\\s*'id'").test(map), model + ' is missing from the D1 shim ID_FIELDS');
    }
  });
  it('ships the office site + QR state the phone needs before offering a punch', () => {
    const service = be('automations/human-resources/attendance-punch-service.ts');
    assert.ok(service.includes('qrActive'), 'the device payload has no QR state');
    assert.ok(/site: site\s*\n\s*\?/.test(service), 'the device payload has no office site');
    assert.ok(service.includes('history:'), 'the device payload has no history for the recent-activity card');
  });
});
