# Field Logger (field phone app)

`https://field-logger.pages.dev` (project `field-logger`) — the phone surface
for field staff. A staffer pairs the phone once with a 6-digit code from the
Sales Dashboard (Sales → Controller → Field Logger pairing, posted to one
region + city), then files client visits and daily expenses. The paired phone
only ever sees the customers in the district auto-detected from its current GPS location.

The Sales Dashboard keeps the console side (pairing, live locations, review queues,
tour map, per-staff activity). This app is the field side. There is no login:
the `fl_` device token in this browser's `localStorage` is the credential.

## How it talks to the server

Static Vite build, same-origin `/api/field-logger/*`.
`functions/api/[[path]].ts` proxies to the Founder OS worker (`API_WORKER_URL`,
default `https://founder-os-worker.connect-bui2.workers.dev`). Nothing is
baked into the build, so the app keeps working when the API host changes.

## Build

```bash
npm install
npm run build          # tsc --noEmit && vite build -> dist/
```

Deploy directly to the Cloudflare Pages project `field-logger` (no Git provider —
pushes do not auto-deploy; agents may deploy `web/**` without human approval):

```bash
export CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=...
npx --yes wrangler@4 pages deploy dist --project-name field-logger --branch main --commit-dirty=true
```

`npm run dev` serves the app on `:5174` and proxies `/api` to the live worker.

## Layout

- `src/components/field/` — pair screen, home (district + tabs), visit tab (single Check-in button captures GPS), expense tab (compact per-head proof buttons, single Submit flow, no separate history card)
- `src/components/UI.tsx` — phone primitives ported from the Attendance app
- `src/styles/` — warm paper + ink + teal theme, ported from `web/Attendence_System/frontend/src/styles/`
- `src/lib/api.ts` — the only place this app calls the server
- `src/lib/storage.ts` — the paired device token, kept on the device only
- `src/lib/types.ts` — server contracts (mirrors the worker's field-logger module)
