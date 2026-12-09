# BUI Attendance

A production attendance register for BUI. Registered employees check in and out from their phone by scanning the office QR code while standing inside the office geofence. HR manages employees, attendance, devices and the office QR from a private console.

- Web app: https://attendance-system-5ij.pages.dev/
- API: https://attendance-system-api.connect-bui2.workers.dev

## How it works

Both an active QR scan *and* a valid high-accuracy location are required for a punch. Nothing can be registered manually by an employee.

1. HR signs in with the HR passcode, saves the office location (latitude, longitude, radius, maximum GPS accuracy) and generates the office QR.
2. HR opens **Employees**, picks an employee and generates a **6-digit pairing code** (single use, 15 minutes).
3. The employee opens the web app, enters the code and a name for the phone. The server returns a random device token that the browser stores in `localStorage`; the server only stores its SHA-256 hash. One employee can hold at most two active devices.
4. To punch, the employee scans the office QR with the in-app camera, the browser captures a GPS fix, and the app posts the QR payload, coordinates, accuracy and capture time to the API.
5. The API accepts the punch only when the QR is active, the site is active, the device and employee are active, the fix is fresh (5 minutes), its accuracy is within the configured maximum, and the distance from the office is inside the radius.
6. Attendance is grouped per IST day. A check-in after shift start plus a 10-minute grace period is marked `late`; overnight shifts (end before start) are supported.

## Stack

- Frontend: Vite + React 18 + TypeScript SPA on Cloudflare Pages.
- Backend: Hono on a Cloudflare Worker, raw SQL over D1.
- Queue: every accepted punch, HR edit and device event is published to the existing Cloudflare Queue `crm`, with an outbox retry and an idempotent consumer in the same Worker.
- Timezone: all attendance dates and times are IST (`Asia/Kolkata`), independent of the browser timezone.

## Attendance rules

- One `AttendanceDay` row per employee and IST date, with `inTime` / `outTime` and a status of `present`, `late`, `absent` or `leave` (HR can set the last two manually).
- Each accepted punch writes an immutable `AttendancePunch` row (kind, time, coordinates, accuracy, distance, site and device) and also updates the day row.
- Punches are idempotent per `punchId`: replaying the same request returns the stored result instead of creating a second punch.
- HR can edit entry/exit times and status. The audit event carries the before and after values to the queue.
- Worked minutes and status are derived server-side; the employee dashboard shows today, the open shift and recent history.

## Queue contract (`crm`)

The Worker is both producer and consumer of `crm` (binding `ATTENDANCE_QUEUE`). Event envelopes:

```json
{
  "eventId": "uuid",
  "type": "attendance.punch",
  "version": 1,
  "occurredAt": "2026-12-09T05:37:49.431Z",
  "source": "attendance-system",
  "payload": { }
}
```

Types: `attendance.punch`, `attendance.hr-edit`, `attendance.device.paired`, `attendance.device.revoked`, `attendance.device.unpaired`.

- **Producer:** the attendance write and its outbox row commit in the same D1 batch, then the Worker attempts an immediate send. A cron trigger (`*/5 * * * *`) retries unsent rows, so a queue outage never loses an event and never blocks a punch.
- **Consumer:** every message is deduplicated on `eventId` into `AttendanceQueueEvent` with `processedAt`. Messages from other systems already on `crm` are stored with `ignored = 1` and acknowledged, so this consumer never interferes with them.
- HR can inspect recent consumed events and the pending outbox count under **Queue** in the console.

## Security model

- HR passcode is a Worker secret (`HR_PASSCODE`), never in the frontend. A successful login returns a 12-hour bearer session stored in `sessionStorage`; the server stores only the session hash.
- Device tokens are 32 random bytes, base64url encoded. Only the hash is stored server-side; the raw token lives in the employee browser `localStorage`. Revoking a device invalidates it immediately.
- Pairing codes are 6 digits, single use, expire after 15 minutes, and are rate limited. The raw code is returned to HR once and never stored.
- QR payloads are `FOSA1.<random token>`. Rotating or disabling the QR invalidates previous payloads. Only one QR can be active at a time.
- Geofence validation uses the Haversine distance and rejects stale (`capturedAt` older than 5 minutes), inaccurate or missing fixes.
- Rate limits and short sessions are stored in D1; CORS is restricted to the configured frontend origins.

## Repository layout

```
web/Attendence_System/
  frontend/            Vite SPA (Pages project `attendance-system`)
    src/components/hr/       HR console: attendance, employees, devices, QR, queue
    src/components/employee/ pairing, home and QR scanner
    src/lib/                 API client, storage, geolocation, QR helpers, formatters
  worker/              Cloudflare Worker (D1 + queue + cron)
    src/routes/            HR auth/employees/attendance/site/devices/queue, pair, employee, punch
    src/lib/               time (IST), geo, auth, rate limits, queue/outbox, attendance service
    migrations/0001_attendance_system.sql
    test/pure.test.ts
```

## Setup

Requirements: Node 20+, a Cloudflare account, and `wrangler` authenticated (`wrangler login` or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`).

```bash
cd worker && npm install
cd ../frontend && npm install
```

### 1. Cloudflare resources

```bash
cd worker
npx wrangler d1 create attendance-system
npx wrangler queues create crm   # skip if the shared crm queue already exists
```

Put the returned D1 `database_id` into `worker/wrangler.toml`. The queue binding must stay:

```toml
[[queues.producers]]
queue = "crm"
binding = "ATTENDANCE_QUEUE"

[[queues.consumers]]
queue = "crm"
max_batch_size = 10
max_batch_timeout = 5
max_retries = 3
```

`ALLOWED_ORIGINS` is a comma-separated allow-list of frontend origins. Add every custom domain there before using it.

### 2. Schema and secrets

```bash
cd worker
npx wrangler d1 migrations apply attendance-system --remote
printf '%s' 'YOUR-HR-PASSCODE' | npx wrangler secret put HR_PASSCODE
npx wrangler deploy
```

The migration creates all tables and seeds 20 employees. Change or reseed the employee list from the HR console.

For local development create `worker/.dev.vars` (git-ignored) with `HR_PASSCODE=...`, then:

```bash
cd worker && npm run db:migrate:local && npm run dev
cd frontend && npm run dev
```

`frontend/.env.production` pins `VITE_API_BASE` to the deployed Worker. Update it when the API hostname changes.

### 3. Deploy

```bash
# backend first
cd worker && npm run typecheck && npm test && npx wrangler deploy

# frontend
cd frontend && npm run build
npx wrangler pages deploy dist --project-name attendance-system --branch main
```

Cloudflare Pages rewrites unknown paths to `index.html` through `frontend/public/_redirects`, so `/hr` and employee deep links work on a direct load.

## API summary

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/hr/login` | passcode | HR session token |
| GET | `/api/hr/me` | HR bearer | session identity |
| POST | `/api/hr/logout` | HR bearer | revoke session |
| GET/POST/PATCH | `/api/hr/employees` | HR bearer | list, add, edit employees and shifts |
| GET | `/api/hr/attendance?date=` | HR bearer | day register with punches |
| PUT | `/api/hr/attendance` | HR bearer | bulk edit entry/exit/status |
| GET/PUT | `/api/hr/site` | HR bearer | office geofence |
| POST | `/api/hr/qr` | HR bearer | generate QR |
| POST | `/api/hr/qr/rotate`, `/api/hr/qr/disable` | HR bearer | rotate or disable QR |
| GET | `/api/hr/devices` | HR bearer | paired devices |
| POST | `/api/hr/employees/:id/pairing-code` | HR bearer | issue 6-digit code |
| POST | `/api/hr/devices/:id/revoke` | HR bearer | revoke a device |
| GET | `/api/hr/queue-events` | HR bearer | recent queue events and outbox count |
| POST | `/api/pair` | pairing code | register device, return token |
| GET | `/api/me` | device token | employee, site, today, history |
| POST | `/api/device/unpair` | device token | unpair this device |
| POST | `/api/attendance/punch` | device token | check in/out with QR + location |

Errors are JSON `{ "error": "human readable", "code": "machine_code" }`.

## Verification

```bash
cd worker && npm test        # IST/week math, shift logic, QR parsing, geofence
cd worker && npm run typecheck
cd frontend && npm run typecheck && npm run build
curl https://attendance-system-api.connect-bui2.workers.dev/api/health
```

End-to-end verification covers: pairing, a far-away fix rejected with `outside_radius`, a valid check-in and check-out, HR edit, device revoke rejection, and the queue consumer persisting all five events while the outbox drains to zero.

## Operations

- **Rotate the HR passcode:** `printf '%s' 'NEW-PASSCODE' | npx wrangler secret put HR_PASSCODE` from `worker/`. Existing HR sessions stay valid until they expire; clear browser storage to force a fresh login.
- **Move the office:** HR console → Office QR → save the new coordinates and radius, then rotate the printed QR. Old QR payloads stop working immediately.
- **Lost phone:** HR → Devices → revoke the device. The employee pairs a new phone with a fresh code.
- **Queue backlog:** the console shows the pending outbox count; the 5-minute cron retries automatically. If the `crm` consumer binding is removed the outbox will grow, so keep both bindings in `wrangler.toml`.
- **Data:** all attendance tables are in D1 `attendance-system`. Back up with `npx wrangler d1 export attendance-system --remote --output backup.sql`.

## Notes

- The QR scanner uses the browser camera and requires HTTPS (Pages provides it) plus camera permission.
- Location accuracy depends on the device. Set `maxAccuracyM` conservatively (for example 50-100 m) so a poor indoor fix cannot pass the geofence.
- Don’t commit `worker/.dev.vars`, HR passcodes, session tokens or device tokens.
