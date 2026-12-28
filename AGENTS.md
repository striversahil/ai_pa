# AGENTS.md

Founder OS: WhatsApp + Zoho Estimates + telecalling CRM behind a Next.js dashboard.
**Production = Cloudflare Worker (D1) + GitHub Actions runners.** Express/PostgreSQL shares modules but is NOT production.

Rules only. Feature history and domain behaviour live in `docs/domain-notes.md` and `architecture.md`. Find the relevant section with `rg` before touching a domain.

## Runtime model
- `founder-os_backend/src/{modules,automations,shared}/*` are dual-runtime (Worker + Express). No Node-only deps there. `scripts/build-worker.mjs` redirects via `REDIRECTS` to `*-worker.ts` twins.
- Worker = thin JSON API over D1. `src/worker.ts` registers `src/worker/routes/*.ts` (that folder is the route inventory).
- Shared Worker helpers, never re-inline: `context.ts` (`Bindings`, `bootstrapEnv`, `deps()`, `adminGuard`, `broadcastLive`, `createApp()`), `http.ts` (`readBody`, `writeError`), `viewer.ts` (`getViewer`/`getViewerMe`/`requireViewer`), `workspace-data.ts`.
- **Express `src/routes/` is FROZEN.** New endpoints are Worker-only. Don't add Express mirrors.
- `architecture.md` may lag the code. Verify against config/scripts.

## Commands
- Creds: `export CLOUDFLARE_API_TOKEN=$(grep -E '^CLOUDFLARE_API_TOKEN=' ../.env | cut -d= -f2-) CLOUDFLARE_ACCOUNT_ID=$(grep -E '^CLOUDFLARE_ACCOUNT_ID=' ../.env | cut -d= -f2-)`
- **Never `source ../.env`** (`$@` in the SSH password). Grep/export only the vars you need. Root `.env` values are often empty, so don't use them to curl gated endpoints.
- Dev: `./run-dev.sh` (webpack). Plain `npm run dev` (Turbopack) OOMs.
- **Prod frontend build MUST be webpack** (`next build --webpack`). Confirm no `turbopack` chunk in the output.
- No `npm test`. Verify with:
  - `node --test "scripts/guards/*.test.mjs"`
  - `node founder-os_backend/scripts/core-guard.mjs`
  - `node scripts/smoke-worker.mjs` (no DB/LLM)
  - live `curl` of `/health` and `/api/status`
- Typecheck: `npx tsc --noEmit`. Gate = **no NEW errors** (baseline in `docs/rewrite-log.md`).
- Duplication: `node scripts/dup-audit.mjs .` (+ `jscpd` for the full report).
- Other verifiers: `scripts/{workspace-parity,route-parity,session-e2e}.mjs`, UI in `scripts/e2e/`.

## Deploy (agents: staging only; production is human-only for Founder OS; web/** + android/** exempt)
- **Never deploy to production** for Founder OS. An agent may push to `staging` (auto-deploys staging) and feature branches only. Never trigger or call a production Deployment Manager action, move `main`, apply production migrations, set production Worker secrets, or use the manager bootstrap/API credentials. Production promotion is the human owner's action in the Deployment Manager UI (`striversahil/ai_pa-deployment-manager`) only.
- Agents may deploy anything under `web/**` and `android/**` (e.g. `field-logger.pages.dev`, attendance, Auto Dialer APK) without human approval: build from the current commit, deploy, and verify live. Founder OS Worker/frontend/D1 still follow the rules above; never publish `out/` by hand from a laptop.
- Migrations are forward-only via `scripts/apply-migrations.mjs` (`_applied_migrations`, baseline `migrations/ledger-baseline.txt`); schema is never auto-reverted. Production migrations run only through the human owner's Deployment Manager action; agents may run local/staging verification only.
- Staging DB refresh runs from the manager UI/control workflow (latest R2 backup via `scripts/staging-clone.mjs`). Staging stays isolated (separate Worker/D1/KV/R2/DO, no cron, no outbound secrets, Pages proxy secret; same Google client with `AUTH_PUBLIC_ORIGIN=https://founder-os-frontend-staging.pages.dev`).
- Frontend releases are versioned: `/api/app-version` reads `version.json`; tabs never auto-reload while visible or dirty — unsaved forms register with `useUnsavedWork`. The manager control workflow POSTs `/api/internal/app-update` after production deploy when `SHARED_SECRET` is configured.

## Cron and runners
- ONE trigger `* * * * *`. `src/worker/cron.ts` dispatches `workflow_dispatch` by UTC minute alignment (`inputs.slot` gates, `all` = manual).
- **Gate on `event.scheduledTime`, never `new Date()`** (delivery lags 1–2 min).
- `cron-*.yml` have NO `schedule:`. Don't add one.
- No external books provider is polled (Zoho retired 2026-12-16): there is no quiet-hours gate — every due workflow fires all hours.
- Runners (`scripts/*-runner.js`) call `/api/runner/*` with Bearer `SHARED_SECRET`. They get AI **only** via `POST /api/ai/complete` on the Worker.
- GH secrets: `WORKER_URL`, `SHARED_SECRET`. DB backup also needs `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SLACK_WEBHOOK_URL`. Dispatch secret `GITHUB_ACCESS_TOKEN` is set via `printf | wrangler secret put` (no `echo`).
- Telecalling is deterministic (no LLM).
- Backup runbook: `architecture.md` §6.5.

## AI keys (founder decisions, do not reopen)
- Key pool = Setting `ai:providers` (BYOK JSON) ONLY. Env keys (`AI_KEYS`, `OPENROUTER_*`, `REQUESTLY_*`, …) are IGNORED. An empty Setting = an empty pool.
- groq keys are NEVER loaded.
- One provider = an ordered `models` list (max 12). `ai:strategy` = `least-used-first` | `round-robin`.
- Failure handling, retry counts and timeouts live in `scripts/ai-gateway.js` and `docs/domain-notes.md`. Read them before changing the gateway.

## D1 / Prisma
- Runtime uses the hand-rolled shim `src/shared/prisma-d1.ts`, not the real Prisma client.
- After editing `prisma/schema.prisma`: `npx prisma generate`, then register fields in the shim's `BOOL_/DATE_/ID_FIELDS` and `RELATIONS`.
- A `String @id @default(uuid())` model created via `prisma.create()` without an explicit id MUST be in `ID_FIELDS` (SQLite accepts `id NULL`, then the read-back throws).
- Migrations: `founder-os_backend/migrations/NNNN_*.sql`, applied with `wrangler d1 execute waba-worker --remote --file ...`.
- Roles/permissions saves use `ON CONFLICT DO UPDATE`, never `INSERT OR REPLACE` (it cascade-wipes assignments).
- Never hard-delete an `Enquiry`: delete = `modules/enquiries/unqualify.ts` with a saved remark. Every new `Enquiry` list/lookup filters `unqualifiedAt = ''` (guard `enquiry-unqualify`).

## Audit
- Physical D1 changes are captured by managed triggers. Keep business events for intent and actor. Include generated capture SQL with schema migrations (architecture section 12) and verify capture after schema edits and use the shared event database adapter for Worker access.
- **`core_log` is the only audit table.** Business events go through `src/shared/core-log.ts` and must be declared in `src/shared/audit-catalog.ts`.
- Each domain writes via its own small `<domain>/audit.ts` emitter. Adding a write path = declare the key + call the emitter.
- A critical mutation uses `logInBatch()` in its own `db.batch()` (D1's only real transaction). Never `writeLog()`, never `prisma.$transaction()` (not a transaction here).
- `pino` is diagnostics, never audit. Read via `GET /api/audit`. Guard: `core-log`.

## Caching (`src/shared/cache.ts`)
- `cached(key, ttl, compute)`: single-flight, stale-on-error, `kvx:` namespace. Invalidate with `cacheDel(Prefix)` or `bumpRev` where a domain uses revs.
- Write paths MUST call the matching invalidator (`invalidateDerivedEstimateCaches`, `invalidateRiskCache`, `getMe` cache on access writes) or dashboards go stale.
- Invalidation is cross-isolate via D1 generations (`shared/cache-gens.ts`, table `CacheGen`): only `cached()`/`cacheDel`/`cacheDelPrefix`/`bumpRev`. Never add a TTL/dirty-flag/per-isolate staleness window of your own (2026-12-17: saves "undid themselves" on screen).
- Live events and write responses wait for invalidations (`live.ts#flushLiveAfterWrite`). Never send a broadcast around that path.
- A cached payload a writer can forget to invalidate gets a DB trigger revision instead (pattern: `EnquiryDataRev`, mig 0251).
- Screens never replace a row with an older copy (`enquiry/merge.ts#isOlderCopy`, `hooks/useHeldSaves`). Never keep a failed optimistic row: roll it back before resyncing.

## Auth and scopes
- No sales data is public: never add a sales path to `AUTH_EXEMPT`; new sales route prefixes go in `modules/auth/sales-data-gate.ts`. Customer Master export is root-only (guard `public-surface`).
- `AUTH_EXEMPT` skips OAuth. Runners use `requireSecret`. Management-root actions use `requireAdminScope`. Sales roster/config writes use `requireSalesManager`.
- Sales-dashboard readers may edit an SO's billing/shipping address, amend lines (name, description, qty, unit, net rate, GST) and cancel lines/order across regions (`requireSalesDetailWrite`); scheduling/promise/reschedule/dispatch stay own-region. Discounts, Packaging & Forwarding (`shippingCharge` + `shippingGstPct`), round-off, notes and terms live in quote/dispatch **Edit Details** only — never a dispatch action or an item; shipped money (rate/GST, charges) is locked.
- Delegation is top-down and hidden. A non-root user sees only their own scopes. Never touch the root user. Never grant `admin` / `user-admin` (root-only).
- Root "view as" is a cookie overlay resolved ONLY in `worker/viewer.ts#getViewerMe`, and it is read-only while it resolves. Never swap sessions.
- Scoping lives ONLY in `modules/workspaces/scoping.ts`. Never `if (slug === ...)` in routes.

## Live updates
- Writes call `notifyLive` / `broadcastLive`. Mutating `/api/*` auto-broadcasts `data-changed` (opt-out `LIVE_NO_AUTO`).
- `functions/api/[[path]].ts` must return a WS upgrade verbatim: `new Response(null, { status: 101, webSocket: res.webSocket })`.
- No-op writes must not broadcast. Put broadcast + invalidation inside `if (changed > 0)`.

## Paged lists
- 50/page (max 100), server search over the whole table, `COUNT(*)` totals. Use `shared/paging.ts` ↔ `hooks/usePagedQuery`.
- Never use `rows.length` as a total or a capped `take:` slice as a page.

## Regions and district
- A domestic quote/estimate/sales-order region = its linked Customer Master row's `district` matched against `SalesRegion.districts` (Sales Head drag/drop sequence, double-confirmed save; geography map blocks contradictions and unknown districts); non-domestic falls back to `SalesRegion.states` (`modules/sales-regions/region-policy.ts` / `region-sync.ts` / `district-geography.ts`); never agent roster region or Zoho zone. Unlinked / blank district/state = Unmapped.
- `core_customer.district` (route-synced) is the ONLY district — Zoho city columns (`cityZoho`/`cityVerified`) are legacy. Client create paths require a mapped district; customer edit / import / district-sequence edit propagates via `modules/sales-regions/region-sync.ts` / `region-all.ts`; field staff travel order reads the saved district sequence.
- Client Master allows up to 10 client types; Sales Controller maps every client type to end consumer/reseller (`ClientTypeRule`) — classification is by type only, Reseller wins for mixed multi-type clients; all category/link/sequence changes audit into `core_log`.

## Code structure and practice
- **≤400 lines per file; split first.** Module shape: `types · parse · queues · scopes · redaction · update · routes (orchestrator only) · store (persistence only)`. Reference: `src/modules/enquiries/`.
- Handlers ≤20 lines: `readBody` → `getViewerMe` → module logic. `pure.ts` is sync-only and never imports `io`.
- **Search before writing**: `docs/REUSABLE_COMPONENTS.md`, `@/components/ui`, `@/lib/format`, `@/workspaces`, `useLiveData`, `api/client.ts`, then `rg`. Reuse or extend. **Never fork per department** (`FooV2`); generalize with props.
- Overlays: every `fixed inset-0` root goes through `OverlayPortal` + `OVERLAY_Z` (`components/ui/Overlay.tsx`). Never hand-roll a bare `fixed inset-0 z-50` — an animated ancestor traps it under sticky chrome (guard `overlay-layering`).
- FE components never `fetch`. Use a domain hook or `api.ts`.
- **Mirrors**: BE↔FE predicates/math share names and semantics. Change both together, add a `mirror:` comment, and add a guard in `scripts/guards/`. Money math first.
- Refactor by extract + re-export, never rewrite. One change = one concern (no refactor+feature mixes). Don't raise the ratchet.
- Dated founder decisions are law. Never reopen them.
- Never `--no-verify`. No stray files.
- Full discipline: `.claude/skills/ai-pa-code-discipline/SKILL.md`.

## Definition of done
Guards · core-guard · build + smoke · `tsc` no-new · FE `tsc` + `build` → staging only (push/PR to `staging`; NEVER production — see Deploy) → staging live check → report:
`Reused · Added (why) · Removed · Moved to shared · Verified by · Deployed (staging only) · Follow-ups`

## Docs rule
- AGENTS.md changes ONLY when an agent's behaviour rule changes. Keep each rule to 1–2 lines.
- Feature behaviour, history, migration numbers and incident write-ups go in `docs/domain-notes.md` or the matching `architecture.md` section, in the same commit.
- Superseded rules are deleted, not appended to.

## Domain index (details in `docs/domain-notes.md`)
Org chart & access · Automation vs Session · Sales (Leaderboard, Campaigns, Quotation, Quick Capture, Analyzer) · Enquiries & threads · CRM dispatch floor · Customer Master · Product Line · Stock · Integrations · Android / Auto Dialer · Accounts · Debtors Tracker · HR (leave, shifts, attendance, policy, inventory, hiring) · Notifications.