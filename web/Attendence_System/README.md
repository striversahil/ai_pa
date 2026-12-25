# Attendance (employee phone app)

`https://attendance-system-5ij.pages.dev` — the phone surface for attendance.
An employee pairs their device once with a 6-digit code from HR, then checks
in / out by scanning the office QR while a high-accuracy location fix is live.

HR itself does **not** live here. Employees' attendance records, the office
site/QR and the paired-device list are managed in Founder OS → HR → Attendance
(`https://founder-os-frontend.pages.dev/human-resources`). `/hr` on this origin
redirects there.

## How it talks to the server

The app is a static Vite build and calls same-origin `/api/attendance/*`.
`functions/api/[[path]].ts` (a Pages Function) proxies those calls to the
Founder OS worker (`API_WORKER_URL`, default
`https://founder-os-worker.connect-bui2.workers.dev`). Nothing is baked into the
build, so the app keeps working when the API host changes — the 2026-12
outage was a dead `VITE_API_BASE` compiled into the bundle.

Device calls authenticate with `Authorization: Bearer <token>`; the token and
the pairing live in this browser's `localStorage` only.

## Build

```bash
npm install
npm run build          # tsc --noEmit && vite build -> dist/
```

Deploy through the human owner's Cloudflare/Deployment Manager flow; agents never deploy production.

`npm run dev` serves the app on `:5173` and proxies `/api` to the live worker.

## Layout

- `src/components/employee/` — pair screen, home, QR + location punch sheet
- `src/lib/api.ts` — the only place this app calls the server
- `src/lib/mapping.ts` — device payload → the view model the screens render
- `src/lib/{geo,scanner,storage}.ts` — location fix, QR camera, local device
