# Founder OS — Architecture

Founder OS (repository `ai_pa`) is the operating system for Brindavan Udyog: WhatsApp conversations, quotations and sales orders, the telecalling and dispatch CRM, debtors, procurement, HR/organisation and the company brain, behind one static dashboard.

**How to read this document.** It is the present-tense structural reference: runtimes, data boundaries, request paths and invariants. It is deliberately not a changelog — historical context lives in `docs/rewrite-log.md`, and rules plus dated founder decisions are owned by `AGENTS.md` (where a business rule conflicts, `AGENTS.md` wins). Every path, binding and guard named below exists in the repository.

---

## 1. System Overview & Runtime Topology

### 1.1 Runtime diagram

```text
browser / PWA (Next.js static export, Cloudflare Pages)
        │  same-origin /api/*  +  WS upgrade on /api/events
        ▼
Pages Function  functions/api/[[path]].ts ──proxy──►  founder-os-worker
                                                      (Hono, D1)
   ┌──────────────────────────────────────────────────────┤
   │  D1 (waba-worker)   KV: CACHE_KV · CHAT_FILES        │
   │  R2: CALL_RECORDINGS   DOs: EventHub · AsyncTaskRunner · ChatRoomDO
   │                                                      │
   │  scheduled() every minute                            │
   └──► workflow_dispatch ──► GitHub Actions runners (scripts/*-runner.js)
                               │  Bearer SHARED_SECRET
                               ├── /api/runner/*      (D1 reads/writes)
                               └── /api/ai/complete   (the only AI egress)

WhatsApp providers ──► POST /webhook  (merged waba path, raw row in `waba_payloads`)
                  └──► POST /api/whatsapp/webhook  (WhatsAppController)
```

### 1.2 Runtimes

| Runtime | Entry | Storage | Role |
| --- | --- | --- | --- |
| Cloudflare Worker `founder-os-worker` | `founder-os_backend/src/worker.ts` → `worker/context.ts#createApp()` | D1 `waba-worker`, KV, R2, DOs | **Live data plane.** Thin JSON API, auth gate, live fan-out, cron router. |
| Cloudflare Pages `founder-os-frontend` | `founder-os_frontend/src/app/page.tsx` + `public/_redirects` | static `out/` | Static export dashboard; all views are client-side History-API paths. |
| Pages Function | `founder-os_frontend/functions/api/[[path]].ts` | — | Proxies `/api/*` to `API_WORKER_URL`; passes a WebSocket `101` through verbatim. |
| Durable Objects | `src/durable/event-hub.ts`, `async-task-runner.ts`, `chat-room.ts` | DO storage | Live event fan-out, background task runner, chat presence/typing. |
| GitHub Actions | `.github/workflows/cron-*.yml` → `scripts/*-runner.js` | calls the Worker | Heavy AI + linkedin/ingestion jobs; dispatched by the Worker only. |
| `waba-worker` (separate Worker) | `waba-worker/src/index.ts` | same D1 database | Standalone WhatsApp ingress buffer (`/webhook`, `/api/logs`, `/api/update`, `/dashboard`). The main Worker mirrors these endpoints for compatibility. |
| Express/PostgreSQL (alt/local) | `founder-os_backend/src/server.ts` | PostgreSQL via Prisma | Shares `src/modules/*` + `src/automations/*`; **not production**. `src/routes/` is frozen. |
| `local-runner.js` (root) | `node local-runner.js` | reads `waba-worker` queue | Local AI classification loop; no cron workflow drains `waba-worker`. |

### 1.3 Bindings & secrets

| Binding | Kind | Resource | Used for |
| --- | --- | --- | --- |
| `DB` | D1 | database `waba-worker` | Everything (core + helper tables). |
| `CACHE_KV` | KV | — | Read-through payload cache (`kvx:` keys), gateway usage counters (`ai:usage:`), integration ingest tokens (`integration:secret:`). |
| `CHAT_FILES` | KV | — | Chat/enquiry/dispatch attachments, product media, HR documents (20 MB per document). |
| `CALL_RECORDINGS` | R2 | `founder-os-call-recordings` | Device call recordings under `calls/`, lifecycle rule `calls-90d`. |
| `EVENT_HUB` | DO | class `EventHub` | One global instance (`idFromName("global")`) fanning live events to every tab. |
| `ASYNC_RUNNER` | DO | class `AsyncTaskRunner` | Long-running background work off the request path. |
| `CHAT_ROOM` | DO | class `ChatRoomDO` | Chat typing/presence fan-out. |

Secrets are Worker/GH secrets, never repository files: `SHARED_SECRET` (runner + webhook bearer), `GITHUB_ACCESS_TOKEN` (workflow dispatch), `WA_ENGINE_API_KEY`, `TOKEN_WEBHOOK_KEY` (WhatsApp token overwrite only), Zoho Books (`ZOHO_BOOKS_SENT_URL`, `ZOHO_BOOKS_AUTH_TOKEN`), Google OAuth/Sheets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`), `ANDROID_RELEASE_KEYSTORE_BASE64` + `ANDROID_RELEASE_KEYSTORE_PASSWORD` (Auto Dialer signing key: updates + stable device ids), `PUBLIC_ORIGIN`, `ALLOWED_ORIGINS`, and the Pages `API_WORKER_URL`.

**AI keys are not environment variables.** The pool lives only in Setting `ai:providers` (see §4.1); `AI_KEYS`, `GROQ_*`, `OPENROUTER_*`, `REQUESTLY_*` and `LLM_*` env keys are ignored by the gateway even though older `Bindings` fields still exist.

### 1.4 Repository tree

```text
ai_pa/
├── founder-os_backend/            # Worker (live) + Express (alt) + shared domain modules
│   ├── src/worker.ts              # Worker entry: registers every route module + DOs
│   ├── src/server.ts              # Express entry (PostgreSQL, frozen src/routes/)
│   ├── src/worker/                # context.ts · cron.ts · viewer.ts · http.ts · workspace-data.ts
│   ├── src/worker/routes/         # 65 API modules, one per domain (578 endpoints)
│   ├── src/modules/               # 36 domain cores (enquiries, crm, core, auth, ingestion, integrations, …)
│   ├── src/automations/           # 40+ engine units (accounts, crm, hr, whatsapp-*, …)
│   ├── src/shared/                # ai-gateway, cache, paging, prisma-d1 shim, ist-time, …
│   ├── src/durable/               # EventHub · AsyncTaskRunner · ChatRoomDO
│   ├── prisma/schema.prisma       # 118 business models (live via the D1 shim)
│   ├── prisma/core/*.prisma       # 44 locked core_* models (8 files) + core.lock
│   ├── migrations/                # 204 numbered SQL files, latest 0183
│   └── scripts/                   # build-worker, smoke-worker, core-guard, gen-*, deploy helpers
├── founder-os_frontend/
│   ├── src/app/page.tsx           # the single static route + view switch
│   ├── src/components/            # UI (layout, dashboards, ui/, domain widgets)
│   ├── src/{sales,crm,enquiry,hr,…}  # domain hooks, mirrors and API clients
│   ├── src/hooks/                 # useLiveData (live + optimistic), usePagedQuery, …
│   ├── functions/api/[[path]].ts  # Pages proxy to the Worker
│   └── scripts/                   # prebuild, postbuild (PWA), deploy + verification
├── waba-worker/                   # standalone WhatsApp ingress Worker + schema.sql
├── android/Auto-Dialer/           # Kotlin app: pairing, dialer queue, call state, recordings
├── resources/json/                # organization.json, kyp/ (KYP v2 schema), master data seeds
├── scripts/                       # runners + runner-lib.js, guards/, dup-audit.mjs, e2e/
├── docs/                          # rewrite-log.md, REUSABLE_COMPONENTS.md, core-change-requests/
├── .github/workflows/             # 5 cron + guards + android apk + ops intake + crm backfill
├── local-runner.js                # local waba queue drain (not deployed)
└── architecture.md                # this document
```

---

### 1.5 Request lifecycle (Worker)

`createApp()` installs the whole chain in this order; a route handler only sees a request that survived all of it.

| # | Middleware | Behaviour |
| --- | --- | --- |
| 1 | CORS | Reflects `*.pages.dev`, `localhost`/`127.0.0.1`, plus `ALLOWED_ORIGINS`; `credentials: true`; headers include `X-Api-Key`, `Authorization`, `Cookie`. Never `*` on an authenticated API. |
| 2 | Auth rate limit | 30 requests/minute per IP on `/api/auth/*` (per isolate, in-memory) → `429`. |
| 3 | Cache-Control | `/api/status`, `/api/health`, `/health` get `public, s-maxage=60`; everything else `no-store`. |
| 4 | Boot | `bootstrapEnv(c.env)` then opportunistic `ensureBoot()`; trigger routes wait for the registry, dashboards never block. |
| 5 | Auth gate | Skipped for `AUTH_EXEMPT`; otherwise `getViewerMe` → `401 {error}` (a WS upgrade gets a bare `401`). |
| 6 | View-as | While the overlay RESOLVES (`actingAs`), every non-`GET`/`HEAD`/`OPTIONS` is refused `403 VIEW_AS_READONLY` (enter/exit exempt). A stale `fos_view_as` (non-root session, expired/signed-out root, deleted target) is cleared instead of enforced — it used to lock that person read-only. |
| 7 | Handler | `readBody` → scope check → module logic → store → `broadcastLive`. |
| 8 | Auto-live | Any successful mutating `/api/*` write broadcasts `data-changed` unless the handler emitted a typed event or the path is in `LIVE_NO_AUTO`. |
| 9 | `onError` | One JSON error contract `{error, requestId}` + a single `console.error` line; never Hono's plain-text 500. |

## 2. Database Architecture & ERP Core Lock

### 2.1 Three tiers

| Tier | Tables | Change policy |
| --- | --- | --- |
| **Core** | 44 `core_*` tables modelled in `prisma/core/*.prisma` | Locked. Only `src/modules/core/` may write them. Hash-pinned in `prisma/core.lock`; changes need a human `--sign` after review. |
| **Business / helper** | 116 models in `prisma/schema.prisma` (`CrmSalesOrder`, `Enquiry`, `HumanResourcesMember`, `DebtorInvoice`, …) | Free to evolve. Reference core rows **by id only** and never duplicate a core business fact. |
| **Sidecars** | `hlp_notification_rule` / `_delivery` / `_state`, `hlp_view_as`, `hlp_dashboard`, `hlp_widget`, `hlp_cursor`, `hlp_flag` (raw SQL, no Prisma model) | Free to evolve; they annotate core rows, never replace them. |

### 2.2 Core entity groups

| File | Models |
| --- | --- |
| `01-platform.prisma` | `CoreDomainEvent`, `CoreRowChange`, `CoreAuditEvent`, `CoreAccessLog`, `CoreZohoLink` |
| `02-identity.prisma` | `CoreDepartment`, `CorePosition`, `CoreTeam`, `CoreRegion`, `CoreEmployee`, `CoreEmpDept/Position/Region`, `CoreTeamMember`, `CoreReportLine`, `CoreUserLink`, `CoreServiceAccount`, `CoreRole`, `CorePositionRole`, `CoreEmpRole`, `CorePermRule`, `CoreAccessConfig`, `CoreFieldPolicy`, `CoreSeries` |
| `03-customer.prisma` | `CoreCustomer` |
| `04-sales.prisma` | `CoreSale`, `CoreEnquiry`, `CoreCredit` |
| `05-order.prisma` | `CoreSalesOrder`, `CoreSoLine`, `CoreStageEvent`, `CoreDispatchProof`, `CoreAttachment`, `CoreStockEntry`, `CoreReservation`, `CoreWarehouse` |
| `06-finance.prisma` | `CorePromise`, `CoreReceipt` |
| `07-work.prisma` | `CoreAction`, `CoreActionEvent`, `CoreNotification`, `CoreNotificationPref`, `CoreNotificationTemplate`, `CoreSystemJob` |
| `08-leads.prisma` | `CoreLead` |

Locked paths (hashed in `prisma/core.lock`): `migrations/0125_core_foundation.sql`, `migrations/0126_core_identity.sql`, `prisma/core/`, `src/modules/core/`, `src/worker/routes/work.ts`, `scripts/core-guard.mjs`.

### 2.3 D1 access, shim and migrations

- The Worker never runs the real Prisma client: `src/shared/prisma-d1.ts` (and `d1-prisma.ts`) translate model calls to D1 SQL. After editing `prisma/schema.prisma` you must run `npx prisma generate` **and** register new fields/models in the shim's `BOOL_FIELDS` / `DATE_FIELDS` / `ID_FIELDS` / `UNIQUE_FIELDS` / `RELATIONS`; guard `d1-parity` fails on drift (its allowlist documents the known `Core*` gap).
- Migrations are plain numbered SQL in `founder-os_backend/migrations/` (4 digits, monotonic; 210 files, latest `0189`). Apply with `npx wrangler d1 execute waba-worker --remote --file migrations/NNNN_x.sql`. A fresh database must re-run seeds in order (e.g. `0154` after `0046`).
- Bulk work uses prepared statements in `db.batch()` chunks (~50 statements) instead of per-row `create`/`update`, which cost a write **plus** a read-back each. Never loop `INSERT` in a request handler (see §4.4).

### 2.4 Operational tables by domain (representative)

| Domain | Tables |
| --- | --- |
| Estimates / sales | `Estimate`, `EstimateAssignment`, `TelecallerScoreEvent`, `SalesHoliday`, `SalesRegion` |
| Enquiries | `Enquiry`, `EnquiryComment`, `EnquiryThread` (+ attachments in `CHAT_FILES`) |
| CRM floor | `CrmSalesOrder`, `CrmSoItem`, `CrmScheduleEvent`, `CrmDispatchProof`, `CrmOrderAction`, `SoAttachment`, `DispatchCashEntry` |
| Product line | `ProductItem`, `KypGuide`, `Vendor`, `VendorRate`, `VendorRateSpec`, `RateBatch` |
| Debtors | `DebtorInvoice`, `DebtorInvoiceReceivedEvent`, `PaymentCollection`, `DebtorsTopPick`, `PaymentReminder` |
| Accounts | `AccountsTaskTemplate`, `AccountsTaskLog`, `AccountsTaskAttachment` |
| HR / org | `HumanResourcesMember`, `…SalaryComponent/Template/Slip`, `…Attendance/Leave/Holiday`, `…Task/Log`, `…Expense/FundTxn/Inventory`, `…DocumentType/MemberDocument`, `…AssetType/Asset/PositionAsset`, `…HiringPosition/PositionDoc`, `OrgChartPosition` |
| Dialer | `DeviceRegistration`, `DevicePairCode`, `DeviceCall`, `ManualCallLog`, `FieldVisit`, `FieldExpense` |
| Chat / brain | `ChatChannel`, `ChatMessage`, `ChatMember`, `ChatReadState`, `BrainContext`, `ChatPendingItem` |
| Notifications | `core_notification` (inbox/audit) + `hlp_notification_*` (rule, delivery, state) |
| Platform | `Setting`, `Token`, `AuditLog`, `Automation`, `AutomationRun`, `AuthUser`, `AuthSession`, `AuthScope`, `AuthRole`, `AuthUserRole`, `AuthRoleScope` |

### 2.5 Invariants

- `core-guard.mjs` checks three things: locked file hashes match `core.lock`; no `INSERT/UPDATE/DELETE` against `core_*` outside `src/modules/core/`; `routes/work.ts` stays thin. The pre-commit hook runs it and must never be bypassed.
- Core changes are **proposed**, not patched: write the rationale in `docs/core-change-requests/` and let a human edit + re-sign.
- The core inbox is the only notification sink (`core_notification` via `modules/core/notify.ts#notifyUsers`); product code writes sidecars, never its own inbox table.
- Helper tables may cache a core figure but never become its home. Mirrors are one-way: helper → core service, never a second writable copy.

---

## 3. Authentication, RBAC & “View As” Impersonation

### 3.1 Sign-in flow

1. `GET /api/auth/google` builds the Google consent URL from the Worker's OAuth client (`AUTH_PUBLIC_ORIGIN` decides the redirect base) and responds with the redirect.
2. Google returns to `GET /api/auth/google/callback`; the handler verifies the identity, then upserts `AuthUser` by email. `ROOT_EMAIL` is the only account that is created with `isRoot`.
3. A row is written to `AuthSession` and the response sets `fos_session` — `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` on HTTPS.
4. Every later request resolves that cookie in `worker/viewer.ts#getViewerMe` (memoised per request) into the viewer: user, roles, effective scopes, `isRoot`/`isAdmin`, and `actingAs` while impersonating.
5. `POST /api/auth/logout` deletes the session row and clears the cookie.

Only approved logins get a viewer; an authenticated but unapproved account sees the pending screen. When Google OAuth is not configured (`authEnabled(env) === false`) the gate is bypassed entirely, which is what local development and the Express runtime use.

### 3.2 Tables

| Table | Holds |
| --- | --- |
| `AuthUser` | Email, display-name override, `isRoot`, approval. |
| `AuthSession` | Session id ↔ user; the cookie carries only the id. |
| `AuthScope` | Permission keys (catalog). |
| `AuthRole` | Named bundle + `position` (one chart title per role). |
| `AuthRoleScope` / `AuthUserRole` / `AuthUserScope` | Role→scopes, user→roles, direct user grants. |

### 3.3 Scopes, roles and delegation

- A **scope** is a permission key (`crm`, `accounts`, `human-resources`, `sales-head`, `product-line`, …). A **role** is a named bundle of scopes tied to exactly one chart title (`AuthRole.position`; root-only `PUT /api/auth/roles/:key`). Users are assigned roles, not ad-hoc powers, in the Users tab.
- Effective scopes = direct grants + role scopes + the implied bundle, expanded **server-side** in `modules/auth/implied.ts#expandScopes` (via `worker/viewer.ts#toViewer`). The frontend mirror `auth/permissions.ts#IMPLIED_SCOPES` is display-only and guard-compared.
- Implied bundle:

```text
sales       → enquiry-tracker
sales-head  → telecalling, enquiry-tracker, zoho, debtors-tracker
dispatch    → crm
accounts    → debtors-tracker
```

- Delegation is top-down and hidden: a non-root viewer lists only the users/scopes it could itself grant, and `/api/automations` is trimmed server-side (role names masked to counts).
- Write guardrails: `PUT /api/auth/users/:id/roles` is delta-checked — granting beyond your own power is `403`, and roles managed by root are force-kept. The root user is never editable or deletable. `admin` and `user-admin` are root-grantable only. All role/scope writes use `ON CONFLICT DO UPDATE`, never `INSERT OR REPLACE` (which cascade-wipes assignments).
- **Users & Permissions** (root + `user-admin`) owns Users / Roles / Scopes / Orphans. The Orphans tab is the only backfill path for roster-without-login and login-without-employee.
- Employment facts belong to the HR register (`PUT /api/org/people/:id`); the auth manage drawer only overrides the display name (`PUT /api/auth/users/:id/profile`, never overwritten by Google sign-in).

### 3.4 `AUTH_EXEMPT` surface

`worker/context.ts#AUTH_EXEMPT` is a prefix list. Each entry is an explicit decision, not a convenience:

| Prefix | Why it is session-free |
| --- | --- |
| `/api/debug/` | Diagnostics (dev/intake debugging). |
| `/api/auth/` | Sign-in must run before a session exists; the auth routes rate-limit themselves. |
| `/api/runner/` | GitHub runners authenticate with `Bearer SHARED_SECRET` in-handler (`requireSecret`). |
| `/api/trigger/` | Manual/automation triggers, same secret gate. |
| `/api/health`, `/health`, `/api/status` | Liveness/status snapshots. |
| `/webhook`, `/dashboard` | Merged `waba` ingress + its tiny dashboard; `X-Api-Key` checked when `WA_ENGINE_API_KEY` is set. |
| `/api/automations/<public>/data`, `/api/session/workspaces/<public>/data` | Derived from catalog `publicData: true` — only `telecalling`. |
| `/api/linkedin/image/` | Public marketing diagrams served into `<img>` tags (UUID ids). |
| `/api/enquiries/files/`, `/api/crm/files/` | Byte-serving for unguessable ids shared with customers/transporters and fetched by vision providers; upload/list/delete stay gated. |
| `/api/email/oauth/callback` | Google redirect before a session exists; KV state token is the CSRF guard. |
| `/api/token/` | WhatsApp token extractor: full `SHARED_SECRET` or the limited `TOKEN_WEBHOOK_KEY` (whatsapp source only). |
| `/api/ai/` | `POST /api/ai/complete` accepts a runner secret **or** a viewer session in-handler. |
| `/api/estimates/bulk-upsert` | Runner writes, secret-gated in-handler. |
| `/api/ingest/` | External portals post with a path token (only its SHA-256 in D1) plus optional HMAC. |
| `/api/android/` | Devices authenticate with a per-device bearer token (`requireDevice`). |

### 3.5 Root “view as” (read-only impersonation)

Impersonation is a **cookie overlay, never a session swap**:

- `POST /api/auth/view-as {userId}` (root only, never root→root, never self) sets `fos_view_as` — HttpOnly, 2 h. `DELETE`/exit clears it. Enter/exit are exempt from the read-only gate.
- `worker/viewer.ts#getViewerMe` is the **only** overlay point, so the sidebar, `/api/session/workspaces`, the bell count and chat unread all scope themselves exactly like the target, and `actingAs` names the real root.
- The whole session is **read-only while the overlay resolves**: `createApp()` refuses every non-`GET`/`HEAD`/`OPTIONS` with `403 {code: "VIEW_AS_READONLY"}` when the resolved viewer carries `actingAs` (the auth gate above has already resolved it, so no extra read). Nothing can be saved as, or attributed to, the target. The check is deliberately NOT "cookie present": a stale `fos_view_as` left behind after root signed out (or with another person signed in on that browser) used to 403 every save for that person — a non-root sales head could open the Sales Controller but not save dialer settings/regions/holidays. Such a cookie is now cleared on the next response and never blocks a write.
- `GET /api/auth/view-as` and `hlp_view_as` are the audit trail (who impersonated whom, when, from where). A stale/bogus cookie falls back to the real identity rather than erroring.
- Frontend: amber `ViewAsBanner`, `actingAs` mirrored in `auth/AuthContext`, and an identity `key` on the app shell so no target state leaks across a switch. Launcher: Users & Permissions → **View as**.

Guards: `view-as` (impersonation rules), `no-mis-role` (retired MIS powers stay dead), `org-access` (scope/implied parity), `chat-root` (root is never a chat participant).

---

## 4. Shared Backend Infrastructure

Four primitives carry every domain: the AI gateway, the KV cache, the live event hub, and the paging/bulk-write contract. Nothing else is allowed to grow its own version.

### 4.1 AI gateway — `POST /api/ai/complete`

One gateway serves the Worker, every GitHub runner, the playground and the copilots. Runners hold **no** AI credentials; `scripts/ai-gateway.js` is only a helper/pool port for local scripts.

**Pool source of truth.** Only Setting `ai:providers` (BYOK JSON, root-edited, never echoed):

```json
{ "providers": [ { "id": "openrouter", "baseURL": "https://openrouter.ai/api/v1",
                    "model": "vendor/model-a",
                    "models": [ "vendor/model-a", "vendor/model-b" ], "enabled": true,
                    "headers": { "X-Title": "Founder OS" },
                    "keys": [ { "key": "sk-…", "label": "or-1", "enabled": true } ] } ] }
```

- Environment variables (`AI_KEYS`, `GROQ_*`, `OPENROUTER_*`, `REQUESTLY_*`, `LLM_*`) are **ignored**; an empty Setting means an empty pool. Groq keys are never loaded.
- `providers[].enabled` and `keys[].enabled` are persisted operator filters; a runtime `401/403` disables the key for the isolate.
- **`providers[].baseUrl` is a BASE, or the endpoint itself**: `registerProvider` appends `/chat/completions` only when the URL does not already end in `/chat/completions`, `/completions`, `/responses` or `/messages` (`headers.ts#providerEndpoint`), so an operator who pastes DeepAI Code's full `https://api.deepai.org/deepai_code/chat/completions` does not get it doubled (2026-12-08).
- **`providers[].headers` = the OpenAI-compatible SDK's `default_headers`**: extra HTTP headers carried on **every** request to that one account, for gateways that want `X-Title` / `HTTP-Referer` / `api-key` style extras. Set on the add form or the provider card in Integrations → AI providers; `{}` clears them. Headers the gateway owns are refused with a 400 (`authorization` — key rotation IS that header, plus `content-type`, `content-length`, `host`, `connection`, `transfer-encoding`, `upgrade`, `accept-encoding`); names must be HTTP tokens, values single-line, ≤20 headers, value ≤1000 chars. They survive every Setting round-trip (the health sweep rewrites the same JSON through `validateAiProvidersJson`), and `registerProvider` re-applies the whole set, so a header removed in the UI disappears from a warm isolate too.

**Selection and failover.**

- **One provider account may list up to 12 ordered models** (`models`; legacy `model` alone = the one-entry list, always re-emitted on save). `resolveAiChain` expands every model into its own `(provider, model)` leg while provider blocks keep the Setting order, so failover crosses APIs and, inside a block, rotates models — never the other way round.
- Model rotation follows the same strategy as keys: a `sessionKey` hash-pins the provider's leading model (prefix-cache affinity, used once), `least-used-first` puts the fewest-attempted model first (ties keep the Setting order), and `round-robin` cycles a per-provider cursor. Every dispatch attempt (success or failure) is counted, so a model that keeps failing loses the lead. `defaultModel` is always `models[0]`.
- Global strategy is Setting `ai:strategy` = `least-used-first` (default) or `round-robin`; a `sessionKey` pins a conversation to one key (used once, never retried).
- Attempts: 3 tries per provider leg, 6 pool-wide. Rotation is immediate — never a backoff sleep.
- `429` → cool that key and rotate; `401/403` → disable the key; `404` → quarantine the whole provider for 5 min; `1015` → cool + rotate; a hang → first-token deadline 20 s / first-byte 30 s, then rotate.
- Budgets: 120 s per streamed leg; buffered callers 60 s; the playground stream caps at 120 s (5 min max). Timeouts are per-attempt, not per-request.
- **No request ever sends `max_tokens`** (founder rule). `req.maxTokens` is accepted and deliberately ignored; the model's own maximum applies.
- **Buffered calls pin `stream: false`**. OpenAI's default is buffered, but a compatible server may stream whenever `stream` is omitted — DeepAI Code's `/deepai_code/chat/completions` answered SSE, so `res.json()` died on `data: {...}` (2026-12-08). The buffered path always asks for one JSON body; the streamed path already sends `stream: true`.
- JSON callers stream (`completeJsonStream`): a buffered completion only emits its first byte when the whole answer is ready, which the first-byte deadline would kill. When a provider refuses streaming (`503 service is busy`), the gateway falls back to the buffered call.
- Failover happens on any failure or deadline breach, but never after a delta has been delivered (the consumer must retry) and never blamed on the caller's abort.

**Key health.** Every call writes one `AiKeyCall` row (fingerprint id, no secret) through the `createApp()` sink + `waitUntil`. The native 5-min cron sweeps a 24 h / minimum-5-sample window and scores `0.5·reliability + 0.3·TTFT + 0.2·TPS`; thresholds live in Setting `ai:health` (defaults `threshold 40`, `atRisk 60`, `minSamples 5`, `tpsTarget 40`, `ttftGoodMs 800`, `ttftBadMs 5000`, `autoDisable true`). A key below `threshold` is auto-disabled (persisted); manual re-enable stamps `healthResetAt` and never auto-recovers. `source='playground'` calls are excluded from scoring.

**Endpoints.**

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `POST /api/ai/complete` | runner secret **or** viewer | The only completion door (JSON or SSE). |
| `GET /api/ai/health` | public | Pool health summary (no key material). |
| `GET /api/ai/providers` | root | Providers, masked keys, masked health. |
| `PATCH /api/ai/providers/:id`, `PATCH /api/ai/providers/:id/keys/:kid` | root | Enable/disable provider or key; re-enable resets health. |
| `GET /api/ai/key-calls` | root | Recent ledger rows. |
| `POST /api/ai/test`, `POST /api/ai/test/stream` | root | Pinned playground (SSE `meta·delta·done·error`). |

### 4.2 KV cache — `src/shared/cache.ts`

| API | Behaviour |
| --- | --- |
| `cached(key, ttl, compute)` | Read-through with **single-flight** (concurrent callers share one compute) and **stale-on-error** (a failed compute serves the previous value instead of failing the page). JSON values under the `kvx:` namespace. |
| `cacheGet` / `cacheSet` / `cacheDel` / `cacheDelPrefix` | Raw access; prefix delete is a last resort. |
| `cacheRev` / `cacheRevs` / `bumpRev` | Revision counters folded into hot keys, so one write invalidates a whole family without scanning KV. |
| `cacheKeys` | Key builders, so no module hand-writes `kvx:` strings. |

- Revisions in use: `est` (estimates/attribution taxonomy), `debtors`. The sales board folds `cacheRevs(['est'])`; a write calls `bumpRev`, never `cacheDelPrefix`.
- Where a revision is overkill, the write path deletes the exact key (`invalidateDerivedEstimateCaches`, `invalidateRiskCache`). Every write path must call its invalidator or the dashboard is stale until TTL.
- Hot dashboard payloads use short TTLs (60 s for the sales board and drills); warmers pre-compute the expensive ones so a page load never eats a cold aggregation.
- Never cache a viewer-scoped payload under a viewer-independent key: scope/subject is part of the key, or the payload is not cached.
- **Invalidation is cross-isolate (2026-12-17, mig 0252, `shared/cache-gens.ts`).** `cacheDel`, `cacheDelPrefix` and `bumpRev` bump a row in D1 table `CacheGen` (strongly consistent). `cached()` reads the generations covering its key (the key itself, `''`, and every prefix ending on a non-alphanumeric character) **before** computing, stores them with the value, and recomputes on any difference. `cacheGet` checks entries that carry generations; plain counters/sessions are unaffected. `cacheRev` is the D1 generation (no memo). `cacheDelPrefix` normalises to a boundary prefix (over-invalidates, never under). Cost: one indexed D1 read per cached call. No D1 bound (Express/local) → plain TTL. Why: invalidation used to clear only the writing isolate's memory + KV, so the reload after a save was served the pre-save copy on every dashboard. Guard `cache-generations`.
- **Never add your own staleness window** (dirty flags, "rebuild after N seconds", per-isolate memos): freshness comes from the generations above, or, when a writer could forget to invalidate, from a database trigger revision (`EnquiryDataRev`, mig 0251 — triggers on Enquiry + Estimate; `queues-cache.ts` rebuilds when it moves). Guard `enquiry-freshness`.

### 4.3 Live transport — EventHub Durable Object

```text
write handler ──broadcastLive(env, type, data)──► EventHub (idFromName("global"))
                                                   │  WebSocket Hibernation
browser ◄── GET /api/events (101 + socket) ◄───────┘  /stream · /broadcast
```

- One global instance fans a typed event to every connected tab. Clients receive `{type, data, ts}`; the browser reopens with backoff.
- Server helpers: `broadcastLive` (in `context.ts`, re-exported from `live.ts`), `notifyLive`, and the `LiveEvent` reference catalog (`estimates`, `crm`, `enquiries`, `chat`, `notifications`, `debtors`, `product-line`, `accounts`, `settings`, `data-changed`, …). Adding a type is a compile-time constant plus one frontend subscription.
- **Auto-live**: after any successful mutating `/api/*` request the app broadcasts `data-changed`, unless the handler already emitted a typed event (`hasLiveBroadcasted`) or the path is in `LIVE_NO_AUTO` (auth, token, file/byte routes, runner-only paths). New endpoints are live by default; a handler that needs a narrow event must broadcast it explicitly.
- **Write ordering (2026-12-17).** `live.ts#flushLiveAfterWrite` (middleware registered before auto-live) holds every broadcast of a request until the handler finishes and its cache invalidations have landed (`settleInvalidations`); the write's response returns after them too. Broadcasts from background work (after the response) wait for pending invalidations themselves. So no screen can reload into a pre-save copy.
- **Screens never roll back a save.** A list or row copy with an older `updatedAt` than the row shown is ignored (`enquiry/merge.ts#isOlderCopy`, used by every `useEnquiryData` merge); Management holds each server-confirmed save until reloads catch up (`hooks/useHeldSaves`); `useLiveQuery` paints only its newest response; a failed optimistic save is rolled back before resyncing.
- **A no-op write is not a live event** (2026-12-02): the 15-min zoho-sent runner POSTed `/api/runner/zoho/comments` (route retired 2026-12-07, see the next bullet) for every work item — and again for every retried AI item — even when D1 dedupes every row. The route used to broadcast `estimates` unconditionally, so a rate-limited tick that classified ONE estimate still fired ~10–20 events and every open Analyzer refetched the whole 2.2k-estimate / 23k-comment payload, replacing the checklist with its skeleton mid-read. Broadcast + payload invalidation now sit inside `if (upserted > 0)`. On the client a live refresh is **silent** — the Analyzer shows its skeleton only on the first paint — and it subscribes to its own typed events only: `automation` is the global firehose every `/api/trigger/*` run emits, and anything that actually touches a payload broadcasts its own typed event. Today’s Analyzer reads `/api/core-quotes` and listens to `core-quotes`/`enquiries`; guard `quote-analyzer`.
- **The old Follow up tab is retired** (2026-12-16). Sales → Quotes is the only follow-up surface; its notes live in `core_quote_comment`. The estimate comment route (`POST /api/estimates/:id/comments` → `modules/estimates/follow-up.ts`) and `POST /api/runner/zoho/comments/read` still exist as frozen-history writers for the retired `Estimate` table, with no UI caller — they go when the remaining Estimate consumers are repointed.
- **Transport law**: the Pages Function must return the upgrade verbatim — `new Response(null, { status: 101, webSocket: res.webSocket })`. Rebuilding a `101` as `new Response(body, {status})` throws (the constructor only accepts 200–599) and every live view silently degrades to fetch-once. Guard `live-transport`.
- Frontend: `useLiveQuery` (refetch on matching events, coalesced), `useLiveDashboard`, `useLiveEvent`, `useOptimisticMutation` (paint first, roll back on error). Surfaces without a local echo keep a 60 s `pollMs` safety net; the notification panel keeps a 30 s poll because an end-to-end WS upgrade is not guaranteed.

### 4.4 Paging and bulk D1 writes

**Paged lists** are the founder standard: page numbers, **50 rows/page** (maximum 100), whole-table server search, `COUNT(*)` totals, and a “N new changes” banner instead of a reload under the user's cursor.

- Backend: `shared/paging.ts` — `parsePageQuery` (clamps), `searchClause` (parameterised `LIKE`, never raw SQL), `pagedQuery` (page + total in one call).
- Frontend: `hooks/usePagedQuery` + `lib/paging` + `components/ui/Pager` + `ChangesBanner`. Never use `rows.length` as a total, never a capped `take:` slice pretending to be a page.
- Exceptions (deliberately unpaged, with a scope that keeps them bounded): Management Active/Unprocessed, today's dispatches, overdue, procurement pending.
- `RATES_PAGE_MAX = 500` for the product-line rate sheet; it is the one list allowed a larger page.
- Guard `list-paging` locks the standard and the done surfaces (product line, customer master, dispatch).

**The customer-master import reads spellings, not one column name** (2026-11-27). `master-data/import-parse.ts` (re-exported by `parse.ts`) maps each contact column through an alias list, so the generated extract (`Valid Phones / Mobiles`, `City (Zoho)`) and a Zoho CRM export (`Phones`, `Emails`, `Contact`, `GST No`, `City`, `Additional Contact Persons`) both land. Extra people on the account contribute their phones/emails to the row (the book stores ONE contact person, so only the first named extra fills an empty primary), `parseImportPayload` also accepts a single bare record, `MasterImportResult.fields` says how many rows carried each column (0 = the file was empty there), and `errors` names why rows were skipped (no Zoho id / no name) instead of a bare count. On 2026-11-27 the old single-spelling parser landed 8,674 rows with empty phones, emails and cities while everything else imported. The upsert matches on the Zoho id and rewrites the columns the file CARRIES (2026-12-10 — empty values clear), so that book is repaired by **re-importing the same file** (no delete, no duplicate); keys the file omits keep their stored value, so the four fields whose source is the team, not Zoho — `customerTypeTag`, `cityVerified`, `citySource`, `locationBasis` — survive a re-import that never carried them.

**Customer Master is the transformed extract, verbatim** (2026-12-03, migs 0202/0203). `resources/json/master_transformed.json` (8,731 rows) is the only source: migration 0202 copies the live book to `_backup_core_customer_20261203` and empties `core_customer`, then adds `shippingAddress`, `officeAddress`, `factoryAddress`, `secondaryContactsJson`, `latitude` and `longitude`; 0203 seeded the first 2,464-row extract and 0205 copies the current book to `_backup_core_customer_20261204T062026`, empties it again and seeds every row of the updated extract through the canonical importer (`founder-os_backend/scripts/build-master-transformed-seed.ts`, re-run after a source change). The drawer renders the extract fields exactly: `company-name`, `customer-type`, `zone`, `location.{state,district,pincode,lattitude,longitute}`, `primary_contact`, `secondary_contact[]`, `valid_emails[]`, `addresses.{shipping,billing,office,factory}`, `gstin`, `status` (editable in the drawer as a Client status picker — Active / Inactive, never a delete) and `Customer ID (Zoho)`; display name, owner, pipeline, estimate / sales-order counters, region / sub-area and duplicate review are not served or shown. `location.district` is the City field and `state` remains manager-only (the extract's own state is imported, never inferred); the state-aware District filter and the Customer push district step read that City expression, so the transformed book offers options instead of the empty manager-only `district` column. The address cards' “same as” control is UI-only: equality derives the link (`frontend/src/components/master-data/customer-drawer/addresses.ts`), typing into a source copies its text into linked targets, unlinking keeps the last copied text, and a save writes concrete strings — there is no relation column. Additional contacts are `MasterContact[]` in `secondaryContactsJson`; the list/search haystack reads them. The record workspace is one wide (`max-w-6xl`) accessible drawer: a `RecordHero` keeps status, location, Zoho id and Call / Copy / Email in the header while `SectionCard` stacks place Contact, Business History, Notes, Call log, Additional contacts, Addresses, Location & tax, Additional information and Field reports in working order; the footer owns edit/save and the last-updated line, and the dialog traps focus, closes on Escape (except while a confirm is open) and restores focus to the row. The 12 MB import cap stays gone; a re-import matches on the Zoho id and overwrites only the fields the file carries (see “Data transfer is root-only” below). A row's label is `displayName` **with `companyName` as the fallback** (`parse.ts#toCustomer`), which is exactly what the record hero prints (`company || name`); three extract clients import a blank `display-name` (Akshat Roller Flour Mills, Eatage Agro, Kuber Roller Flour Mill) and used to render an empty row with a “?” avatar in the compact list while the drawer showed the company. `list-query.ts#NAME` owns that expression once, so the name sort, the duplicate scan's order and the export all rank rows by the label they print.

**Manual create + landing search (2026-12-06)**. Sales-head/root add a client from the UI beside Import JSON through `POST /api/master-data/customers` (`modules/master-data/create.ts`): company + 1..8 allowed client types (at least one) plus optional contact, phones, emails, zone/state/city/pincode/GSTIN, four addresses and notes. An exact duplicate company name (case/space-insensitive, `status='DELETED'` excluded) is a 409; the row gets `MANUAL-<uuid>` as both `id` and `zohoCustomerId` and enters through the canonical `prepareUpsert` + `customer-create` audit path, so import and manual rows share one write contract. The landing page is one live, server-paged search card (`SearchPanel`, removable filter chips, `/` and Ctrl/Cmd-K focus) above a compact client list — aligned client/contact/location/phone/status columns on desktop, a stacked three-line row on mobile — and manual records label the id **Customer ID**, never Zoho.

**Country is evidence, not a guess (2026-12-06, mig 0215)**. The transformed book never carried a country, so `core_customer.country` was added and backfilled from the row's own signals in a fixed order: a domestic zone is India; an explicit state/province (or the client-type tag) resolves through `modules/master-data/countries.ts`/`customer-countries.json`; then the first address naming exactly one country; then an unambiguous international calling code; then a country-code email TLD; otherwise exactly `Unknown` — no regional inference from a company name. The one-off script `scripts/backfill-customer-country.mjs` bundles that same resolver with esbuild (dry-run default, `--apply`, `--force` to overwrite a real value), and the live result is 8,734 rows / 0 blank / 7,959 resolved / 775 Unknown (address segments tolerate trailing postcodes, letter/digit joins, zero-width characters and punctuation). The frontend keeps a byte-identical copy of the vocabulary (`master-data/customer-countries.json`, guard `master-country`) for the country dropdown and dependent state suggestions. Country is manager-only beside state in the drawer and New client form; in the filter card Country comes before State, and State/District are disabled and empty until their parent is picked (changing country clears both). The landing is full workspace width (no inner 1500px cap) and the dark search field keeps a dark focus background.

**Data transfer is root-only, with selectable depth** (2026-12-10). `GET /api/master-data/export`, `GET /api/master-data/export/fields` and `POST /api/master-data/import` gate on `requireRoot` — the editor and manager gates no longer reach them — and `MasterCapabilities.canExport`/`canImport` are root-only, so the landing mounts the **Export** button/picker and **Import JSON** only for root. The ONE field registry is `modules/master-data/export-fields.ts`: nine groups / 38 fields, each with a label and a `defaults` flag, and `DEFAULT_EXPORT_FIELDS` names the historical 22 columns explicitly in their historical order — an unparameterised download is byte-identical to the pre-picker CSV/JSON/TSV (labels, order and cells). Extra depth is opt-in per field: location detail (`Region`, `Sub-area`, `District`, `City (Zoho)`, `City (Verified)`), notes, business history, outstanding (Debtor Tracker, rupees in CSV/TSV after `/100`; structured JSON keeps the same rupee conversion) and additional information. `exportNeeds` decides which extra columns are even selected (`extraJson`, `business_history`) and `outstanding.ts#outstandingIndex` resolves the whole receivables book in ONE `PaymentCustomer` read per export (same `masterCustomerId` → exact name key → unique phone/e-mail precedence as the drawer, never N+1). The request accepts `fields=a,b,c`; unknown keys are reported and an unknown-only selection falls back to the defaults. The frontend `ExportModal` reads the registry from the options endpoint, so a field is added in one place; its ordered-key builder keeps the historical columns in historical order even after a Reset, then appends opt-in columns in registry order.
An import accepts the raw transformed extract and a Customer Master JSON download (the export's own labels: `Customer ID`, `Client Type(s)`, `State / Province`, `District`, `Additional Contacts` readable text, `Additional information`). `parseImportPayload` records a **presence map** on every row (`ImportCustomer.present` = the canonical keys the source actually carried, key present even when empty); `upsert.ts#prepareUpsert` (moved out of `store.ts`, re-exported there) writes every mutable column as `CASE WHEN <carried> THEN excluded.col ELSE core_customer.col END`, so a carried empty value CLEARS the stored value and an absent key preserves it — only `updatedAt` is unconditional. Manual create and field-report create pass no map and therefore write every column (correct on insert). The typed additional-information answers are written only when the file carries them, re-validated against the union of the row's client-type schemas (`normalizeExtraValues`); unknown keys are dropped and an invalid answer fails that row with a named error. **Business history, call logs (`DeviceCall`) and outstanding (`PaymentCustomer`/`DebtorInvoice`) are never written by the import path**; duplicate review, owner, pipeline and counters are equally outside it. Import stays JSON-only (CSV/TSV import is a follow-up). Guard `master-export-import`.

**Business History is one read-only column** (2026-12-06, migs 0211/0212). `core_customer.business_history` is `TEXT NOT NULL DEFAULT '{}'`, a versioned document `{v:1,years:{"2026":{accepted:{"<category>":{valuePaise,items}},declined:{"<category>":{items}}}}}`. The seed (`founder-os_backend/scripts/build-business-history-seed.ts`, run with `npx tsx`) maps `resources/json/Brindavan_Udyog_Client_History_KYP.json` to the live rows by `zoho_id` (composite ids split; 5,771 matched), then emits one `UPDATE … WHERE id` per client (5,623 non-empty; 148 matched with no year buckets; 161 unmatched names reported, never invented); 0212 is that file. The raw KYP shape (`item_accepted`/`item_declined`, rupee strings) normalises through `master-data/business-history.ts` (BE) and its FE mirror: paise integers, trimmed/deduped items, empty buckets/years omitted, and all 12 source slugs preserved. Every list/patch path omits the column; only the detail response carries `businessHistory`, plus an explicitly selected export (2026-12-10). The drawer's read-only section below Contact shows the 11-category allowlist (accepted emerald, value in ₹ Indian grouping, declined-only muted; click → year-wise accordion, latest year selected). `miscellaneous` is deliberately not displayed but remains stored (1,061 clients / ₹6.18 Cr), so adding it later is a one-line allowlist change. The same export's non-empty remarks are copied into the editable `notes` field by 0213 (902 matched clients; 16 had no live row; existing notes preserved). Migration 0214 reconciles those 16: it first checks the Zoho id and exact company name, then creates only the 3 genuinely absent accounts (`Akshat Roller Flour Mills (P) Ltd`, `Eatage Agro Private Limited`, `Kuber Roller Flour Mill (CH)`) and maps the other 13 to existing rows under another id / name variant; its remark updates append once and it fills only empty histories. The live book is now 8,734 rows. Re-running 0205 empties the column and the three accounts, so apply 0211 + 0212 + 0213 + 0214 again afterwards.

**Client types + additional information are Controller-authored** (2026-12-03, mig 0201). A customer row now carries `customerTypesJson` (1..8 types, first = primary) beside the legacy display triple; `customerType` is composed as `A + B TAG`, and every filter/push type match checks the array. The Sales Controller authors ONE schema per type (`MasterCustomerTypeSchema.sectionsJson`, `GET/PUT/DELETE /api/master-data/customer-schema[/:type]`, manager-only writes, delete refused 409 while any live customer carries the type): up to 12 headed sections (`client_factory` → "Client factory details") of up to 40 typed fields each — text/textarea, number + unit, select, multiselect, date, yes/no, and repeatable `rows` (≤25 subfields, ≤50 rows) — with required/min/max/options/help. The drawer and the worker resolve the UNION of the selected types' sections in the customer's own type order (`sectionsForTypes`, first section key wins, a field key is never asked twice), so a Flour Mill + Conveyor Belt client records both families. Answers are a flat `extraJson` map (`rows` = arrays of subfield objects); `normalizeExtraValues` coerces numbers/dates/booleans/multiselect, drops unknown keys and returns every violation as a 400 naming the field (the drawer runs the SAME mirror `frontend/src/master-data/extra.ts` before the wire). Answers for a type the client left are preserved, never destroyed. Nothing is hardcoded: a new industry is a Controller edit, including a type with zero customers. Guard `master-customer-schema` (union/typecheck parity + route/migration assertions).
**The type list itself is a Controller-owned registry** (2026-12-14, mig 0231): `MasterCustomerType(typeKey PK COLLATE NOCASE)` seeded idempotently from live primary bases, every `customerTypesJson` value, `ClientTypeRule` and authored schemas. `getAllowedTypeBases` is the union of registry + live book (primary AND secondary JSON, tombstones excluded) + rules/schemas — never the registry alone, so an import can never strand a client on an unpickable type. `POST /api/master-data/customer-types` creates a type (409 on case-insensitive dup; the blank `Unspecified` bucket is never created); `DELETE …/:type?replaceWith=X` deletes it — live carriers REQUIRE a replacement (409 names the count) and every carrier moves in the same call: clients (base + JSON + legacy display via the same `customer-schema.ts` helpers), pending field-report drafts, configured form sources and dialer campaign filters; the schema row, segment rule and registry row go in the final batch beside one `customer.client_type_changed` core_log row (`atomic: true`). The Controller section is “Client types & additional information” (create input, per-type live-client counts, delete-with-replacement dialog); Customer Master, the enquiry account picker and the Field Logger phone form read the one vocabulary, so they sync on the next read. Guard `master-customer-types`.

**Bulk writes** never loop single-row `create`/`update` — each of those is a write plus a read-back `SELECT`. Instead: one prepared statement per mutated row, flushed in `db.batch()` chunks of ~50 (`IMPORT_ROWS_PER_CALL` = 1,500 rows per request for the debtors paste, which then re-posts with a `cursor`; product-line rate import ships ~50 statements per batch; master-data imports batch 20 rows per D1 call). Upserts use `ON CONFLICT DO UPDATE` so a repeat is idempotent without a read-back, and anything expensive outside the user's request (e.g. the core receivable mirror) runs once per paste behind `waitUntil` on the last slice.

---

## 5. Domain Modules

Each domain below is a `src/modules/<name>/` core (types · pure · store · service · routes) plus one `src/worker/routes/<name>.ts` binding, plus a frontend mirror where behaviour must match byte-for-byte. Route files stay thin: parse → scope → call the module → store → broadcast.

### 5.1 Sales, Estimates & Enquiry Threads

- `sales` is the workspace for `telecalling` holders and mounts one tab bar: Leaderboard · Lead Engine · Quotation · Campaigns · Analyzer · Master · Dispatch · Field · Objections · Controller (Lead Engine since 2026-12-15 — Quotation/Quick Capture since 2026-12-09; Leaderboard first since 2026-12-10, §5.1a). `telecalling` and `master-data` stay **headless** data providers; `enquiry-tracker` is retired and only redirects. The Sales and Sales Head surfaces share one left-pinned, fully opaque segmented sticky strip below the mobile header (`top-0` on desktop) so scrolled rows never show through its padding. Every overlay root portals to `<body>` on `OVERLAY_Z` (`components/ui/Overlay.tsx`) — an ancestor stacking context can no longer paint a sticky tab bar across an open drawer (the 2026-12-16 report).
- The board loads in **one request** — `GET /api/estimates?period=…&follow_ups=1` carries the board plus every region's pipeline; region drills are `service-parts/drill.ts` with their own 60 s cache and only that region's sent estimates. The cache key is folded with `cacheRevs(['est','neo'])`.
- The Leaderboard is ONE dashboard (2026-12-01): the Dashboard / Lead Conversion / Lead Generation
  tab row is gone and `TABS` / `View` went with it. The race (podium, KPI strip, holding pens) sits
  above `components/telecalling-dashboard/RegionPipelines.tsx`, which renders the region picker and a
  region open pipeline from the SAME one-request payload (`regionFollowUps`) - no second query, no
  period of its own. Clicking a race row (`PodiumRow`, `TlStrip`, `HoldingPens`) opens that region there.

- Custom ranges: `pure.ts#resolvePeriod` is the only validator (swaps reversed ends, `to` never future, span ≤ `MAX_CUSTOM_RANGE_DAYS = 93`), and the cache key is built from the resolved dates (`periodToken`), never raw client strings. `meta.periodKind` / `periodClamped` echo what the server actually applied.
- Attribution is derived per tick from `referenceNumber` → `Estimate.region`; `masterHomeRegions` is the fourth fallback and writes back only on a manual override or exact match (`pickWritebackRegion`). Unmapped rows land in an explicit bucket; the Controller re-homes them via `PUT /api/estimates/:id/region`. An agent is locked to their own region and may `PATCH` a promise only.
- Leaderboard: `tlLevel` + region (R1–R4), slabs 50/75/100/200 split 20/80, `SalesHoliday` accrues ₹0 like Sundays, reset deletes close rows and bumps `salesboard:epoch`. `TelecallerScoreEvent` **became** `core_credit` (no mirror, no flip flag); guard `ledger-collapse-parity` keeps it that way.
- **Consumer vs reseller is decided per CLIENT, overridable per ESTIMATE (2026-12-10)**: the ₹1L/day region target counts end-consumer accepted ₹ only, so `ClientSegment` (keyed by `normalizeClientKey`) holds the sales head's manual client decision and `ClientTypeRule` maps a whole master family; auto matches are computed on read and never stored. Resolution order: manual override → exact master match → unique token-overlap ≥ 0.6 → unset (ambiguous/unmatched surface in the Controller queue, never guessed). A single deal that is not its client's type (a mill buying through a trader) is set from **Sales Controller → Re-home estimates**: each search hit returns its current type (`GET /api/telecalling/estimates` attaches `segment` + `segmentSource`) and a Consumer / Reseller / Follow client picker sits BESIDE the region picker, so one Apply sends `PUT /api/estimates/:id/region` (only when the region moved) then `PUT /api/telecalling/estimate-segments {estimateId, segment}` (`requireSalesManager`; `''` clears it) — `modules/estimates/segment-override.ts` stores it in the SAME table under `clientKey = 'EST:<estimateId>'` with `matchKind = 'estimate'`, a namespace a normalised client name can never occupy, so `classifyClients` never reads it and a client-wide mark never touches it. The pin is written into BOTH readers through one loader (`loadSegmentOverrides`): `getEstimateSegments` (Analyzer type chips) and the leaderboard's `segOf(customerName, estimateId)` (won split, TL strip, region cards, the won/declined drawers' `segment`/`segmentSource` annotations) — every split passes the row's estimate id, so the dashboard, the note `→ TL` and the Analyzer can never disagree. The write busts `telecalling:dashboard:` + `zoho:segments` and broadcasts `telecalling` + `estimates`. Guard `estimate-segment-pin`.
- Enquiries: decided-means-done (`normalizeItemWrites` auto-resolves answered lines), Management Review is scope-gated (`management-access`), sales payloads are vendor-stripped (`stripMarginFields`, `sales-redaction`), the known-rates picker is privileged-only (`enquiry-known-rates`), and Zoho risk always reads `dateFormatted` (+05:30), never `date`. A spec flag is never cleared by editing the spec: procurement/management flag it, sales answers in the item Spec Flagged window (`components/SpecFlagChat.tsx` - ONE box labelled **Corrected spec** whose text is both the item's new spec and the opener's reply, plus up to 6 attachments, in ONE item save `{spec?, loopAnswer:{id,text,media}}`; the 2026-11-27 two-box window is retired) and the closed record (`components/LoopCards.tsx`) prints that ask and reply in full - never a truncated line that needs a hover (2026-12-02), and only an explicit answer, the opener withdraw/reject, a decided rate or `Resolved on sent` clears it (`enquiry-spec-flag-reply`). A fully bypassed row (every item rate-available or not-available, nothing decided) is concluded the moment the bypass stands: `isManagementHistoryEnquiry` sends it to History, so the procurement queue only ever holds rows procurement actually owes (2026-12-01, Enquiry No 13 - 01 DEC TL - its sole not-available item was listed as pending from procurement; `queue-mirror`). The Management Review queue is split into two STAGES instead of a flat button bar (founder ask 2026-12-16): **Lead Stage Review** (still acquiring prices) and **Quote Stage Review** (every line priced, so the work is the document). The boundary is `isReadyToQuote` - the same predicate that offers Create Quotation - mirrored FE (`enquiry/stage.ts#enquiryStage`) / BE (`queues.ts#enquiryStage`, `management-stage-split`), so the stages are a complete partition and a row never shows in one place on the panel and another in the queues payload. An amendment never moves a row back to Lead: a quoted enquiry that gained a line or changed a spec stays in Quote Stage and reports outstanding work in a strip (`variationSummary`). The two cases a bare "no rate" cannot distinguish are recorded at the write that caused them as `EnquiryItem.variation` - `new_line` (appended after the enquiry went out: procurement must SOURCE a rate, stamped by `tagAppendedLines` in `applyImplicitSentRevision`) and `spec_revised` (spec changed on an already-quoted line: procurement must REVISE that rate, stamped in `normalizeItemWrites`) - and cleared when the item is decided or its revised rate lands, so the strip counts OUTSTANDING amendments only (`enquiry-variation-tag`). The per-item split inside one enquiry is renamed to name the work: **Fix spec** (sales) and **Rates awaiting** (procurement). Management Review also carries per-stage desk FILTERS (founder ask 2026-12-17): **All** (default), **Pending from Management**, **Open Queries**, **Fix spec**, **Rates awaiting** (`enquiry/review-filter.ts`); opening a row from a filter seeds the drawer on that item bucket, and **All** opens every item. The Management panel's query lens is an ACTION list: a thread or loop query drops out of its counts/filters/item split once Management replies and reappears only when the other desk sends it back (`item-desk.ts` viewDesk, `ItemQueries`). Procurement's fix-spec request is now a DRAFT held by Management (`defaultHolder('spec','procurement') === 'management'`): it shows under **Rates awaiting** with a "Fix spec requested" chip, and `loopForward {to:'sales', text?, media?}` transmits the confirmed/edited request; `stripMarginFields(hideRequests)` removes the draft from sales payloads until then. Individually-priced multiple rates: each shared alternate stores its own `sharedFinalRate` (per-row margin % or Final ₹); the old single shared markup % lockout is gone (`management-review-2026-12-17`).
- **Enquiry number is controller-owned (2026-12-03)**: the daily series (label `Enquiry No N - DD MON source`) keeps ONE source — the atomic `enquiry:daily:<IST day>` Setting counter incremented by `store.allocateDailyNo` on create. Sales Controller points that same counter: `PUT /api/enquiries/numbering {next}` writes `next-1` (a plain jump into a number already used today is `409`, never a duplicate) and `POST /api/enquiries/numbering/rebase {start}` rewrites **today's numbered rows**, oldest first, to `start, start+1, …` in one `db.batch()` then parks the counter after the last (`modules/enquiries/numbering.ts#planRebase`, pure). Both are `requireSalesManager`, `bustQueues` and broadcast `LiveEvent.Enquiries`; the same section owns `PUT /api/enquiries/intake` (`enquiries:integration_intake`, see §9.3). Earlier days and unnumbered root rows are never touched; numbering still restarts every IST day.
- **The AI split keeps the client's own wording (2026-12-12)** — reported as "only items get split, the description is missing or wrong" (Enquiry No 13 - 11 DEC TL: 13 rows, every one with an empty `spec`, an EMPTY `verbatim` and no qty). Four independent causes, all in `runVisionIntake`: (1) phase 1 built `verbatim` from the line instead of the client's text (`String(l.verbatim || l.spec || l.name)`) and stored `name` from the router's SHORT name before it; (2) phase 2 re-read the row and keyed stored rows → lines by name, which phase 1 had overwritten with the client's wording, so a good split matched zero rows and was logged as "leaked" — the classification write is now `vision-intake-parts/match.ts#matchStoredToLines` (exact → prefix → product-gated → twin → **line-name key** → **content anchor**, the last covering rows stored by an older build); (3) the router's 30-line slice shifted `kypHits` off its line index once it dropped lines, so the LLM fallback overwrote an already-graded line — misses are tracked by TRUE index; (4) `applyIntakeBulkResult` deduped by `verbatim | name | spec` exactly, so a chunk that HAD been split was discarded as its own duplicate when the lines differed from the blob — a single pasted chunk (`pendingIdx.length === 1`) now replaces itself. Phase 1 stores the short product noun as `name` and keeps the client's exact wording in `verbatim`; size/dimensions always merge into the specification detail (`[dims, spec]`, with a verbatim-remainder fallback when the router drops them), never the item name (founder 2026-12-19), and phase 2 keys on `name`. Procurement-view AI redaction rewrites only description/comments/requirements — never item `name`/`qty`/`spec` (the old rewrite blanked specs/qty and shortened names when the model omitted fields); procurement-surface saves (`surface='procurement'` or procurement scope) pin stored `name/qty/spec/verbatim` and keep identity while allowing rates/flags/loops. Guards `enquiry-intake-split`, `enquiry-item-spec-integrity`.
- Threads live in `EnquiryThread`, never in item JSON. Channel `sales` = sales↔management; `internal` = management↔procurement and is never served to sales — every call names its `desk`, the server checks `deskAllowed` and filters by channel (list, inbox and by-id 404).
- Thread categories: `product_query` may be opened **only by sales** and is shared with procurement from the moment it is raised (procurement replies in the same thread and reaches sales as *Management*: true author stored, name/desk/vendor scrubbed into `salesText`/`salesName`); `rate_negotiation` is sales↔management only. Legacy rows keep `category = NULL` and the pre-category behaviour.
- Messages carry up to 6 photo/video/PDF attachments, uploaded to the enquiry file locker first and stored only as `/api/enquiries/files/enq/…` URLs (`cleanAttachments` drops data-URIs and outside links); text is optional when a file is attached. Only the desk that raised a thread may resolve or explicitly reopen it (2026-12-15) — the other side answers by replying, and a reply reopens a resolved thread.
- Guards: `sales-range` · `sales-board-cache` · `sales-redaction` · `estimates-movement` · `queue-mirror` · `ledger-collapse-parity` · `management-access` · `customer-district` · `enquiry-{sources,threads,known-rates,rates-union,procurement-ownership,region-writeback,agent-resolve,sent-revision,query-bypass,bypass-loop,media-removal,spec-flag-reply,loop-ask-kinds,numbering,intake-split}`.

### 5.1a Quotations — `core_quote` (2026-12-09, migs 0221/0222)

- **Tabs.** Sales opens on **Leaderboard · Lead Engine · Quotes · Campaigns · Analyzer · …** (`sales/tabs.ts`; a stored `followup` / `enquiries` pick migrates once to `quotation` / `quick-capture`, the `quick-capture` key now renders Lead Engine, and the key for **Quotes** 🧾 stays `quotation` so stored picks survive the rename). Lead Engine lands on **Enquiries** (the tracker) — Quick Capture stays beside it; **Queries is a horizontal lens inside the Enquiries list** (2026-12-17), not a separate pane. Quotes = `components/core-quote/QuotationBoard.tsx`: one CRM-floor-style block list (KPI tiles, status tabs, search, region chips with counts, 50 per page) over **local** quotations only — created-this-month tiles, follow-up-due first (`core-quote/queue.ts#buildQuoteList`, `QuoteListTab = open|sent|accepted|declined`). A row opens the quotation in a `max-w-6xl` two-column drawer (document/items left, facts/notes right — the Customer Master width). A rates-ready enquiry turns into a quotation from its own maximized view (`CreateQuoteDrawer`); the standalone Ready-to-quote pane is retired.
- **Lead Engine capture pipeline (2026-12-15, mig 0238).** Quick Capture is the starting point of every enquiry: a raw lead enters as source + the exact unstructured language (`POST /api/leads/capture`, daily `LEAD-YYMMDD-NN` on Setting `lead:daily`), links to an enquiry (`/link`, or created from the lead via `captureLeadId` → Qualified with `description`/`source` prefilled) or is marked Unqualified with a mandatory remark (terminal — no reopen). Only three stages exist: New / Qualified / Unqualified. Every new enquiry auto-captures its own qualified row with the EXACT description as `rawText`; estimate links converge onto the same row. The legacy `lead-enq:` / `lead-est:` / `lead-ai:` mirror rows stay untouched (`stage = ''`) and the old unqualified/losses endpoints exclude capture rows. The registry lives in the locked core (`modules/core/leads.ts`, `prisma/core/08-leads.prisma` — founder re-signs `core.lock` on change). Management Review shows the lead id with the exact capture behind a closed `<details>` (`CaptureDisclosure`), including raw `aiPending` item specs; Sales/Procurement item views are unchanged. A rates-ready enquiry offers **Create quotation** beside **Add items** in its header (`CreateQuoteDrawer`, single totals footer — `QuoteItemEditor showSummary={false}`). Guard `lead-engine`.
- **Lead Engine enquiry lenses (2026-12-17).** The pending Enquiries list splits into horizontal tabs — **All** (default) · **Fix Spec** (red pending-item count) · **Rates Ready** · **Queries** (`enquiry/lead-filter.ts`). Each row also shows itemwise pending chips (`ItemPendingSummary`, shared with Management Review). "Rates Ready" uses the SAME gate as the **Create quotation** button (`canCreateQuote` = every line priced/not-available AND no local quote), so a finalized header with a ₹0/undecided line reads **Needs rate**, never "Rates Ready". The stand-alone Queries pane is gone: Queries is a lens, includes sent rows fetched by id (`useQueriedEnquiries`), and a Sales-raised query stays until Sales resolves it. "Not Available" no longer masks **Fix Spec**. Management's query context prints the markup **percent** derived from the stored rupee amount (`marginFromFinal`), not the amount with a % sign. Guards `lead-engine`, `lead-engine-tabs`.
- **Lead Engine view persistence + scoped search (2026-12-18).** The Enquiries list keeps search text, agent/source filters, stage lens, page and page size in `sessionStorage` (`hooks/useSessionStorage.ts`, key `lead_engine_view_v1`, wrapping `LeadListView`) so opening an enquiry (compact ↔ expanded), switching Quick Capture ↔ Enquiries or leaving for another Sales tab and returning restores the exact view; `Clear` still resets all filters and changes reset page to 1. The agent (and source) dropdowns stay visible while a query is active and apply to both instant local matches and the database search: `useEnquirySearch` sends `agentId`/`source` to `GET /api/enquiries?q=`, and D1/Prisma/memory `searchEnquiries` apply the scope before the top-50 cap (`assignedAgentId`, `COALESCE(NULLIF(source,''),'TL')`). Guard `sales-lead-persistence`.
- **Quotes server paging + Zoho retirement (2026-12-18).** `QuotationBoard` reads `GET /api/core-quotes` through `usePagedQuery` (50/page, server search + COUNT totals) with server-side status/region/BU filters and `facets` counts, so every quote is reachable (previously only the newest 100 per group were loaded and searched client-side). Search joins `Enquiry` and matches `estNumber`/`enquiryNumber` too — a backfilled quote (e.g. quote `EST-26110129` for `EST-024119`) is found by the original EST number and can be accepted into its local Sales Order. The lead card/drawer show the source estimate number. Enquiry detail exposes an **Open quotation** button whenever the row carries a local `quoteId` (`quoteStateByEnquiry` now selects only the id/status/number fields). Zoho status is no longer enriched on list/single/queue reads (`attachZohoStatuses`, `attachQueueZoho`, `attachZohoStatus`/`maybePromoteEnquiriesSent` removed) and no enquiry/quotation UI or status derivation reads it. Guard `sales-issues-fix`.
- **Leaderboard cold-load latency (2026-12-18).** The board + all-region follow-ups are served stale-while-revalidate: a stable last-good snapshot (`telecalling-swr:*`, no generation snapshot so it is one KV/memory read) paints immediately when the estimate revision moves and the fresh compute runs via `executionCtx.waitUntil`; `meta.swrPending` triggers one silent client refresh (`hooks/useSwrRefresh.ts`). Follow-up cache TTL matches the board (10 min, keyed by day/revision/scope, invalidated by tag writes) and follow-ups no longer apply four chunked overlay queries on a cache hit. Open estimates + AI classification load in one LEFT JOIN (`open-estimates.ts`, also used by the risk cache), follow-up comments/overlay reads are batched, and `getRiskItems` + latest-comment reads run in parallel. Auth resolution is cached cross-isolate (`auth:me:<session>`, 60s, invalidated on logout/role/scope changes) and the role-table check no longer runs an `ALTER TABLE` per isolate; `Server-Timing` exposes total/load/scope/data durations. Guard `sales-board-cache` + `sales-issues-fix`.
- **Lead Engine queue loading (2026-12-18).** `GET /api/enquiries/queues?queue=sales-pending` no longer builds off the whole-Enquiry management scan: `EnquiryStore#listSalesQueue` runs two narrow queries (pending rows + newest 100 quoted rows, no `items` blobs for the 1,019 already-quoted rows) and the full queue is no longer refetched on every `estimates` broadcast (only the changed row merges; poll 120s). The shared risk cache + latest-comment lookup for leaderboard follow-ups run in parallel, the log-only sales shadow compare is fire-and-forget, and manager follow-ups start alongside the base leaderboard compute. Guard `sales-issues-fix`.
- **Lead Engine work queue (2026-12-17, mig 0249).** The Enquiries list loads `GET /api/enquiries/queues?queue=sales-pending` off the cached queue scan: every enquiry with no quotation yet or under revision (`queues.ts#isSalesPendingEnquiry`, won/lost excluded), complete, plus the 100 most recently touched quoted rows for the **Quotation created** stage. Stage filter: Lead stage (default — includes rates-ready and revisions, and any row with an open query) · Rates ready · Quotation created · All. No day navigator and no "Load older": the search box matches loaded rows instantly and searches the whole table (`hooks/useEnquirySearch`, `/api/enquiries?q=`, top 50). Rows show the enquiry's open Sales queries: *Query asked · waiting on management* or *✓ Management replied* (`enquiry-threads/query-status.ts`), answered first. **No "Reopen for revision" button** (Sales or Management): a Sales-raised query on a quoted enquiry puts it under revision in the same batch as the thread insert, and resolving the last open Sales query concludes it when every looping line is decided (`enquiry-threads/revision.ts`, conditional UPDATEs). Mig 0249 brought the quoted enquiries that already had open Sales queries under revision. Guard `sales-lead-queue`.
- **Queue freshness (2026-12-17, mig 0251).** Saves used to "undo themselves" on screen: the cached queue scan (`queues-cache.ts`) was only rebuilt once it was 45s old, each isolate kept its own memory copy and KV propagates late, so the reload every save triggers served the pre-save copy and the screens trusted it. Now the database owns freshness: triggers on Enquiry + Estimate (insert/update/delete) bump `EnquiryDataRev.rev`; every queue read checks it (one 1-row read, `EnquiryStore.dataRevision`) and rebuilds any copy built from an older revision (read before the scan, so a mid-scan write forces another rebuild). `invalidateManagementQueues` is a no-op kept for callers. Screens: `enquiry/merge.ts#isOlderCopy` — a list or single-row copy with an older `updatedAt` never replaces the row shown; Management holds each server-confirmed save (`hooks/useHeldSaves`) until reloads catch up; a failed optimistic save rolls back before resyncing. Guard `enquiry-freshness`.
- **No inline media in Enquiry rows (2026-12-17, mig 0253).** 76 enquiries from Sep–Nov 2026 stored photos as base64 data-URIs inside `items`/`imageUrls` (~39 MB in a 1k-row table, one row 5 MB). Every queue scan read it all (~250 ms of exclusive D1 time, ~4.4k scans a day) and the cached result overflowed KV's 25 MB value cap, so `/api/enquiries/queues` rebuilt on every request (4–5 s). `POST /api/runner/enquiries/externalize-media` (runner secret, `modules/enquiries/media-externalize.ts`) moves each data-URI into `EnquiryFile` and leaves the `/api/enquiries/files/<key>` URL new uploads already use; it rewrites a row only if `updatedAt` is unchanged and never touches `updatedAt`. The minute cron drives it (`externalizeTick`: 3 rows per tick from a cursor in Setting `enquiries:inline-media-move`) until a full pass moves nothing, then marks `{done:true}` and costs one Setting read per tick; success is judged by re-reading the row, never by `meta.changes` (the mig 0251 trigger's write is counted too: on 2026-12-17 the first run read every success as a clash, deleted the new files and left 21 rows pointing at missing photos for ~20 min until they were restored byte-for-byte from the backup); delete that Setting to run it again if inline photos reappear (the upload fallback can still save one when the locker write fails). Backup taken before the move: `wrangler d1 export --table Enquiry` (41 MB, outside the repo). Mig 0253 also indexes the hot lookups found in D1 insights: `core_customer(companyName)` (behind the `MasterCustomer` view; its `displayName OR companyName` lookup was 60% of all rows read), `core_log(entityId)`, `core_log(refId)`, `Email(createdAt)`. The auth role-table check runs once per isolate. Guard `hot-query-perf`.
- **Data.** `core_quote` (UNIQUE `quoteNo`, header, totals, `itemsJson` snapshot frozen on issue) · `core_quote_item` (one row per line; money stored) · `core_quote_comment` (`note`|`status`) · `core_quote_so_link` (PK `quoteId` → the one SO). All writes are prisma model calls (`modules/core-quote/store.ts`), so core-guard's raw-write rule holds. Migration 0221 archived `Enquiry` + `EnquiryComment` into `*_archive_20261209` and cleared both; the founder asked for them back the same day and 0223 restored every row (928 + 4, id-guarded, today's daily counter re-raised). The archive tables remain as the backup.
- **Create.** An enquiry is ready when every line is quotable (management `finalRate > 0` or rate-available) or not-available (`queues.ts#isReadyToQuote`, FE mirror `core-quote/queue.ts`). The prefill carries the management price; a rate-available line starts at rate 0 for the agent's own price; vendor/markup never reach sales. One live (non-declined) quotation per enquiry (409 + `quoteId`).
- **Numbering.** `EST-YYMMNNNN` (4-digit serial, restarts each IST month) from Setting `core_quote:monthly:<YYMM>` via `shared/setting-counter.ts` (CAS on `Setting.value`); There is no manual quote-numbering Controller view (removed 2026-12-18); the series advances automatically per IST month. Legacy `QTN-YYYYMMDD-NN` rows keep their numbers forever — they are history, never renumbered. A new quotation is written **`sent`** with `issuedAt`/`sentAt` + the line snapshot (`itemsJson`), so Create quotation lands straight on the Sent tab.
- **Template.** ONE template in Setting `core_quote:template` — `PUT` is `requireSalesManager`; agents edit only items and the header contact, from creation until the client answers (`sent` included). Line money: exclusive `gst = base×pct/100, amount = base+gst`; inclusive `amount = base, gst = amount − amount/(1+pct/100)`; header totals sum stored lines (`pure.ts` ↔ `core-quote/document.ts`).

  **Schema v2 (2026-12-09)** — the row is `{ schemaVersion: 2, design, …legacy flat aliases }`. `design` is the ONE thing the builder edits: `paper` (size A4|A5|Letter, orientation, margins **in inches** 0.15–2) · `type` (family/size/text/accent/page colours) · `watermark` · `header`/`footer` bands (image, fit, placement, height, background, sanitized rich `html`, `firstPageOnly`, page numbers) · `brand` (logo + scale, field toggles, company name/address format/GSTIN/contact, name colour + size + **face** + **alignment**) · `parties` (Bill To/Ship To + field toggles) · `meta` (title, subject, description, metadata toggles + labels) · `table` (per-column `{key, compute, label, visible, widthPct, align}` — `key` binds a stored line value, `compute` binds a derived one (`discountPct` · `discountAmount` · `gross`), neither = a free-text column; header fill/text, border, zebra, font size, padding, description/unit toggles, qty decimals, `singlePageMaxItems`) · `totals` (field toggles + labels, `currency`, currency placement, amount in words, total qty) · `other` (notes/bank/terms/signature sections) · `paymentQr` (scan-to-pay image + caption + size, printed in the bank row). Column registry: `core-quote/template-columns.ts` ↔ FE `template.ts#normalizeColumns` (the six standard keys always exist, custom columns capped at 3 / 12 total, a repeated computed column is dropped). Legacy flat fields (`companyName`, `companyBlock`, `gstin`, `logoUrl`, `title`, `columnLabels`, `bankDetails`, `terms`, `footer`, `defaultGstPct`, `gstMode`, `validityDays`) still exist and still win when present (an old tab edits only those); every builder save re-derives them from `design` (`template.ts#withLegacyAliases` ↔ BE `normalizeTemplate`), so the two views never disagree. `normalizeTemplate` never throws — an unknown/blank/absent value falls back to the default.

  **Round 2 (2026-12-09)** — `brand.logoPlacement` = `left|right|top|bottom` puts the company name beside the logo (default) or above/below it; the brand row is `flex-wrap: wrap` with `row-gap`, so scaling the logo past the free width wraps the name underneath instead of squeezing or stretching it. Column widths print as a `<colgroup>` over a `table-layout: fixed` table (each `<col>` is its share of 100%), and the builder's `ColumnDragBar` lays grips over the preview iframe's header row (`renderQuoteHtml` returns `tableTopMm` for that) — dragging only moves width between two neighbours and never below 4%. Cells `overflow-wrap: anywhere` + `word-break: break-word` inside a clipped `.sheet`, so text wraps instead of leaving the box. `totals.currency` (24 codes, `CURRENCY_CODES`) is resolved by `core-quote/currency.ts` (symbol, `en-IN` vs `en-US` grouping, unit/sub-unit names) and drives `formatMoney` + `amountInWords` — a PRINT choice: stored amounts are never converted. `textStyles` = `{title, meta, parties, totals, section}` each `{family, size, color, bold, align}` (blank = the block's own look), applied through `render-blocks.ts#textStyleCss` and edited by the shared `TextStyleControl`. `table.singlePageMaxItems` (default 15) keeps the whole quotation on ONE sheet: `planPages` only breaks pages once the table carries more lines than that, and never shrinks type to force a fit.

  **One renderer, no PDF library**: `core-quote/render.ts#renderQuoteHtml(doc, tpl, {page?, baseHref?, print?})` is the only quotation markup — `paginate.ts` owns page math (`PAPER_MM`, `bodyBox`, `planPages`; inches → mm through `inchToMm`), `render-parts.ts` the page fragments, `render-blocks.ts` the letterhead / cells / `textStyleCss`, `render-html.ts` escaping + money, `render-css.ts` the stylesheet (`@page { size: <w>mm <h>mm; margin: 0 }` plus explicit mm-sized `.sheet` blocks, so print pagination is the preview's). `components/core-quote/QuoteDocumentView.tsx` (drawer) and `components/quote-template/TemplatePreview.tsx` (builder) show it in a `sandbox="allow-same-origin"` iframe scaled to the container; `core-quote/print.ts#printQuote` opens a window with the same HTML and calls `print()` (popup blocked → the drawer shows an error instead). jsPDF, `QuotationDocument.tsx` and the server-side PDF path are gone.

  **Assets**: `POST /api/core-quotes/template/assets` (session auth, `requireSalesManager`, ≤1 MB, PNG/JPEG/BMP sniffed by magic bytes via `shared/quote-template-asset.ts#detectTemplateImage`) stores the bytes in KV `CHAT_FILES` under `quote-template/<uuid>.<ext>` and verifies the read-back before answering with the URL the template stores; `GET /api/core-quotes/template/assets/:key` serves it to any quotation viewer (a signature is not public art). `template.ts#safeImageUrl` is the only gate on a stored URL (assets path, `/quote-templates/<name>.svg` built-ins, `/bui_logo.png`, or https). Rich custom content goes through `sanitizeRichHtml` (tags only, no attributes) on write and again at read.
- **Notes.** Daily notes live in `core_quote_comment` only — the thread is the quotation's own (`addNote` returns the new `comment`), with no external comment mirror.
- **Audit trail + active author name (2026-12-18).** `QuotationDrawer` shows the quote's own `core_log` trail (`GET /api/core-quotes/:id/audit` → `listQuoteAudit`, `QuoteAuditTrail`) beside the follow-up notes: every create/edit/issue/send/accept/decline/note with actor, IST time and change summary. `quote.updated` carries a human note (`changedHeaderLabels` / `describeItemChanges` / `quoteChangeSummary`) so edits say what moved, not just that something saved. Quote/SO author labels resolve through the shared employee display-name index (`resolvePlatformActorName` / `loadLabelResolver`, HR display name → auth displayName → auth name), so “Prepared by” and audit actors show the agent's active platform name (legacy stored labels are mapped on read too).
- **Accept / Decline.** Decline stamps `declinedAt` (+ optional reason). Accept (`accept.ts`, pure half `accept-rows.ts`): replay an existing link → **require the dispatch note + reference (`assertDispatchContext`, mandatory since 2026-12-17)** → assert status + lines → `SO-YYMMNNNN` from Setting counter `so:local:next` → **claim** `core_quote_so_link` → ONE `d1.batch` of `CrmSalesOrder` (lifecycle `unscheduled`, `localCreatedAt/By`, reference = quotation no, `dispatchNote`/`dispatchRefNo` = the sales hand-off) + `CrmSoItem` (`local:<n>` keys, `unscheduled`, each line carrying its `gstPct`) + `CrmOrderAction` (`created-from-quotation`) → release the link if the batch fails → stamp accepted → `mirrorOrderTouch`. The note + reference reach the dispatch floor as the card title `SO-…(ref)` and a **Dispatch note** section in `OrderPanel` (mig 0250; the old `{ note, refNo }` spread mismatch is fixed and mig 0259 backfills blank existing orders); an Accept without either is refused (400), and the drawer disables Confirm until both are filled. The quote follow-up comment is only the status line (the note/ref lives on the order). A local SO has `zohoId = ''`; nothing external syncs it, and the floor's **SO PDF** (`crm/order-panel/SoDocumentButton.tsx` → `core-quote/so-document.ts` → the same `buildQuoteDocument`) is offered only on such orders.
- **No external books dependency** (Zoho retired 2026-12-16). The board, the drawer, the Analyzer and the CRM dispatch floor read D1 only; `core-quote/types.ts` has no Zoho shape, `LISTED_SQL` no external joins, and there is no read-only mirrored row type. Legacy Zoho-synced floor rows (`zohoId` set, `gstPct = 0`) stay readable history and are skipped by the local-SO actions.
- **Backfill of the stored estimates (migration 0242, 2026-12-16).** Every `Estimate` row still held as `sent` / `accepted` / `declined` became a local quote: **2,386 rows** (162 sent · 630 accepted · 1,594 declined; draft + invoiced skipped, plus the 4 estimates whose enquiry already has an app quote). Each gets `EST-YYMMNNNN` from its own month (serial = row number inside the month, offset by any EST- number the month already holds) and `core_quote:monthly:<YYMM>` is pointed at the monthly max, so the next app quote is never a duplicate. `zohoEstimateId` (`zq-<estimateId>`) + `zohoStatus` carry provenance and make the file **re-runnable** (a replay writes 0 rows). Lines: a quote whose estimate has a matching **sales order** (603, on `CrmSalesOrder.referenceNumber`; a duplicated reference resolves to the live order) copies **no** lines and renders the floor's own sheet; everything else copies `EstimateDetail.itemsJson` (286 rows — Zoho's `amount` is the taxable value, so GST is added on top) or one `As per estimate <n>` line carrying the total. Header totals are always the sum of the lines the document prints. **A stored estimate discount is folded into the line rate** (migration 0243: `rate = amount / (1 + gst%/100) / qty`) — a historical snapshot cannot recover the pre-discount list, so those backfilled rows stay net (`discountPct = 0`) and every row reconciles. `enquiryId` links 962 enquiries, and `liveQuoteForEnquiry` / `quotedEnquiryIds` ignore `zohoEstimateId <> ''` rows so no enquiry is newly refused a quote. The file only INSERTs (`core_quote`, `core_quote_item`, `Setting`) and re-derives `itemsJson`; it never writes `CrmSalesOrder` / `CrmSoItem` — the floor's 1,308 orders / 3,776 lines were identical before and after.
- **Item media travels with the line (2026-12-19, mig 0263).** Lead Engine item photos/videos/PDFs (`Enquiry.items[].media` → shared `ItemMedia`) are copied by `prefillItems` and `normalizeItem` onto `CoreQuoteItem.media` / `core_quote_item.mediaJson`; `QuoteItemEditor` can add or remove attachments (same `filesToUploadedMedia` locker and 10 MB limit as Lead Engine) and `QuotationDrawer` shows each line's attachments on the document view. Accept copies each line's `mediaJson` onto `CrmSoItem.mediaJson`; the CRM floor and Sales → Dispatch `OrderPanel` render it under the item (sales redaction keeps client media). Migration 0263 conservatively backfills existing quote lines (itemIndex + matching name from the linked enquiry) and local SO lines (by quote line no). Customer-facing Quote / SO PDF layout is unchanged. Guard `core-quote-item-media`.
- **Quotation item reorder (2026-12-18).** `QuoteItemEditor` (shared by `CreateQuoteDrawer` and edit in `QuotationDrawer`) lets the agent drag a row handle above/below another row (plus ↑/↓ on the focused handle); `core-quote/document.ts#reorderItem` moves the line and the editor renumbers through `priceLines`, so totals are unchanged and only line order moves. Guard `quote-item-reorder`.
- **A customer discount is a real quote line (2026-12-17).** Management's custom discount (`EnquiryItem.finalDiscountPercent`) is no longer collapsed into the net price Sales receives: `prefillItems` derives the list rate `net ÷ (1 − d)` and writes `rate` (list) + `discountPct` on the quote line (mig 0254). The document's `computeLine` applies the discount to the taxable base in both GST modes, the Discount %/Amount/Gross columns and the totals Discount row now print real money, and Sales can see and adjust the discount at quote creation/edit. A 100%-off or ₹0 line has no recoverable list rate and stays net with no discount. Accept stores the **net** unit rate on `CrmSoItem` (`itemTotal ÷ qty`) so the floor's `rate × qty = itemTotal` invariant survives. Historical quotes and backfilled estimates keep `discountPct = 0` (money unchanged). Guard `quote-discount`.
- **A linked quote prints the order.** `core-quote/so-document.ts#printedRate` prints `itemTotal / qty` (the billed net price — 194 mirrored orders carry a 5%+ line discount folded only into their base), and `effectiveGstPct` derives ONE reconciliation rate (`value / Σ itemTotal − 1`) when no line carries its own `gstPct` (every mirrored row stored the base only), so the printed total equals the order value — a line that knows its rate always wins. `QuotationDrawer` fetches the order (CRM detail route) and renders `buildSoDocument` when `soId` is set; `SoDocumentButton` is no longer hidden for mirrored orders. The quote list + detail LEFT JOIN `CrmSalesOrder` for `soLifecycle` / `soValue`, so a card shows Dispatched / Scheduled / Cancelled instead of assuming “Unscheduled”. `GET /api/core-quotes` accepts `?from=&to=` (IST days) and the Analyzer asks for its closed window instead of the newest 100.
- **Analyzer** = `components/QuoteAnalyzer.tsx` over `core-quote/analyzer.ts` (pure): KPI tiles, created/accepted/declined movement for a chosen range, region chips and a deterministic calling-priority list (oldest last note first, biggest value breaks ties) — all from the same `/api/core-quotes` list the board reads.
- **Routes** (Worker-only): `worker/routes/core-quotes.ts` (list/create/get/patch/comments/`:id/(issue|send|accept|decline)`) and `core-quotes-admin.ts` (template, numbering, ready, prefill). Audience `canUseQuotes` = admin or `telecalling`; live event `core-quotes` (+ `crm` on a new SO).
- **The enquiry status reads the PLATFORM quote (2026-12-16).** "Create quotation" writes a `core_quote` row, so the enquiry chip must not wait on the retired Zoho status. Creating a quote stamps `Enquiry.rateStatus = 'sent'` and emits an `enquiries` live event (accept/decline emit it too, so the chip follows the whole lifecycle); the enquiry read attaches `quoteStatus` / `quoteNo` from the local quote (`core-quote/store.ts#quoteStateByEnquiry`, which includes backfilled history unlike `liveQuoteForEnquiry`). `enquiry/rate-state.ts` derives `Sent` / `Accepted` / `Declined` from `quoteStatus`; `rateStatus` and the legacy `zohoStatus` are fallbacks only when the enquiry has no local quote. The enquiry detail hides **Create quotation** once a local quote exists (`core-quote/queue.ts#hasLocalQuote`) — a quoted enquiry is edited from the Quotes board, never re-created, and the API still refuses a second quote. Guard `enquiry-quote-status`.
- Guards: `core-quote-{queue,document-parity,accept-so,edit-rules,template-builder,audit}` · `quote-analyzer` · `quote-backfill` · `quote-discount` · `quote-item-reorder` · `enquiry-quote-status`.

### 5.1b Business units — the `SalesOrganization` catalog (2026-12-16, mig 0244)

- A **business unit** (BU) is a local legal entity / brand. Every enquiry is filed under one, it owns its own quotation template, and it segments the Quotes board, the Analyzer and both dispatch views. UI label is **Business Unit**; the tables/routes say `SalesOrganization` because `modules/org/*` + `/api/org/*` are already the HR **org chart** (never reused).
- `SalesOrganization` (`code` UNIQUE, name, shortName, active, sortOrder, isDefault). **`code` is the key the segmented rows already store** — `Enquiry.organizationId`, `core_quote.org`, `CrmSalesOrder.org` — so mig 0244 seeds the two Zoho Books org ids the data carried (`676267428` = BUI, `744573214` = DPG) and **not one row was re-keyed**: 1,936 + 450 quotes and 1,303 + 5 orders segmented the moment the table existed. The file only `CREATE TABLE IF NOT EXISTS` + `ON CONFLICT DO NOTHING` (a replay writes 0 rows).
- **The known default** (`isDefault`, exactly one, enforced in `modules/sales-organizations/admin.ts` by clearing the flag before it is set again) pre-selects the enquiry form. A unit cannot be deactivated, and the default cannot be cleared, without naming another.
- **The enquiry BU is agent-chosen** (`EnquiryModal`), validated against the catalog (`resolveOrgCode`); blank falls back to the default. This **reverses the dated 2026-09-24 rule** that the enquiry org is server-resolved and never client-writable. The estimate-link (`resolveEnquiryOrg`) now only fills a **blank** unit — the agent's pick always wins.
- **Per-unit templates.** `core_quote:template` stays the shared **default** design; a unit's own design lives at `core_quote:template:<code>`, and an unset unit falls back to the default (nothing changed for a unit the head has not customised). `GET/PUT /api/core-quotes/template?org=<code>`, `GET /api/crm/so-template?org=<code>`, and the quote detail route resolves the template for **the quote's own `org`** — so a quote, its PDF and the floor's SO PDF each pick the right letterhead. The Controller's template card gains a unit selector (`QuotationTemplateSection`).
- **Per-unit views.** One chip row per axis, independent (`components/ui/FilterChips.tsx` — one home, used by the board, the Analyzer and both dispatch surfaces). Quotes board + Analyzer filter client-side in `core-quote/queue.ts#buildQuoteList` (region AND BU, with per-axis counts); both dispatch surfaces filter **server-side** (`?org=` on `/api/crm/orders` + `/api/crm/summary`, `modules/sales-organizations/pure.ts#normalizeOrgFilter`/`orgMatches`, the `orgs` facet alongside `regions`, cache keyed `<region>|<org>`). EST/SO numbering stays ONE global series.
- Catalog is read-open (`GET` any login — the enquiry form needs it) and written by the sales head/root (`/api/sales/organizations`, `requireSalesManager`); a write announces the `core-quotes` + `telecalling` live events. Guard: `sales-org`.

### 5.1c Procurement & Management panels (2026-12-16, mig 0245)

- **Procurement Panel** (`procurement-panel`, hard-renamed from `enquiry-procurement`; scope stays `procurement`) and **Management Panel** (`enquiry-management`, scope key unchanged so no grant migration) are two multi-panel workspaces built on the shared sticky `components/ui/SectionTabs` shell (the Sales-workspace pattern, now one home for Sales / Procurement / Management).
  - Procurement: **Sourcing Queue** (`ProcurementQueue`) · **Product Line** (restricted).
  - Management: **Review Queue** (`ManagementReview`) · **Quotes** (the same `QuotationBoard`) · **Product Line** (full) · **Dispatch** (the same `SalesDispatchPanel`).
- **Product Line dissolved** as a standalone dashboard: `product-line` is now a **headless** workspace data provider (tile removed; `/api/session/workspaces/product-line/data` + the `product-line` scope stay alive). The panel is `components/product-line/ProductLinePanel.tsx`, mode-driven (`management` | `procurement`).
- **Tiered write capability** (`automations/product-line/capability.ts`): `full` = root/admin, `product-line` or `enquiry-management`; `restricted` = `procurement`. Procurement may CRUD **vendors + rates** and edit a NOT-yet-concluded product; product create/delete, categories, **conclude**, **Sales Rate** and **request decisions** are full-only. The concluded lock is enforced in the domain (`update.ts#assertDefinitionEditable`) on every product/spec write, not just the UI.
- **Concluded** (`ProductItem.concluded/concludedAt/concludedBy`): management locks a product's whole definition (name/aliases/category/specs/conditions); procurement sees it read-only + a **Request change** action. Vendor rates stay editable/deletable.
- **Change requests** (`PriceRequest`, `automations/product-line/requests.ts`): procurement raises `modify_spec` | `new_product`; management approves/rejects in Product Line › **Requests**.
- **Sales Rate** (`SellingRate`, management-authored final selling price per product spec): its own Product Line tab + prompt/paste/price-chat authoring. A blank quote line (`rateSource = 'rate-available'`) is seeded from the matching product's Sales Rate in `core-quote/service.ts#prefillLines` — never overriding a decided per-enquiry price.
- **Run-query price engine** (`/api/product-line/price-chat` + `automations/product-line/price-chat.ts`, `components/product-line/PriceChat.tsx`): a dedicated chat that maps a typed/pasted spec to a product + spec values and returns price rows applied through the import path (Vendor rate and Sales Rate).
- **History sorting + date window**: Management History is filtered/sorted **server-side** over the complete set (`modules/enquiries/queue-sort.ts`, `?sort=&from=&to=` on `/api/enquiries/queues?queue=history`); Procurement History sorts date/label over its complete loaded set. Guard: `sales-panels`.

### 5.1d Customer-derived region + district sequence (2026-12-18)

Region R1–R4 of every quotation, estimate and dispatch order is the linked Customer Master row's `district` matched against the Sales Head's ordered `SalesRegion.districts` lists (mig 0258) — `modules/sales-regions/region-policy.ts` (pure) + `region-sync.ts` (link resolution/propagation) + `region-all.ts` (recompute) + `district-sequence.ts` (atomic double-confirmed sequence save) + `district-geography.ts` (geography ownership + reconciliation). Non-domestic clients fall back to `SalesRegion.states`. The India geography map (`SalesGeoState`, mig 0260) is authoritative for district → region: `saveDistrictSequence` refuses a district that contradicts its geography region (or is unknown), `GET /api/sales/regions` returns `districtRegions` and the Sales Controller editor blocks such cross-region drops; same-name districts that geography places in two regions (`Bilaspur` HP/CG, `Hamirpur`, `Pratapgarh`) may sit in both and the client's state disambiguates at resolution. `scripts/reconcile-sales-region-districts.mjs` reconciles the existing travel-order lists to geography (preserving order, moving outliers with least-detour insertion, fixing aliases, removing duplicates, syncing fallback states, auditing and updating customers); `scripts/seed-sales-region-districts.mjs` delegates to it. Sales Controller carries a drag/drop district sequence editor (reorder within a region, move a district to another region; two confirmations; API requires `confirmed:true`); saving recomputes every customer + linked estimate/quote/order and logs old→new region on each affected client trail. Field staff `/api/sales/field/route` and postings read the saved sequence (legacy zone route fallback). The tour map (Leaflet vendored same-origin at `founder-os_frontend/public/vendor/leaflet`, `RouteMap` statically imported — no CDN or lazy chunk) resolves stops with the active region (`route-geo.ts` regenerated region-scoped by `scripts/generate-route-geo.mjs`, so shared names like Bilaspur HP/CG and Pratapgarh RJ/UP never collide) and draws only OSRM road-following geometry from `POST /api/sales/field/route/geometry` (`modules/field-logger/route-geometry.ts`, cached `field-route-geom:`, road legend + distance/time); an unavailable router shows stops with no straight-line connector. Both geometry and next-visit go through `modules/field-logger/routing.ts`: configured `OSRM_BASE_URL` primary, ordered OSRM fallbacks (`routing.openstreetmap.de`, then the public demo only last), custom User-Agent, timeouts and a 403/429 cooldown so a blocked upstream is skipped instead of surfacing HTTP 403. A controlled OSRM/India instance is the durable production primary (`deploy/osrm`). Paired phones share foreground GPS (`POST /api/field-logger/location`, `modules/field-logger/location.ts`, table `FieldStaffLocation` mig 0261, latest row per staffer); the dashboard's `GET /api/sales/field/locations` scopes them by posting region and `RouteMap` shows live staff markers. `POST /api/field-logger/next-visit` uses the latest fix as origin, region district stops from the geography catalog, an OSRM table duration/distance matrix for the nearest 16 candidates and nearest-neighbour + 2-opt (`solveRouteOrder` in `modules/field-logger/next-visit.ts`; optional `OPTIMIZER_URL` wakes the tiny zero-dep container in `deploy/optimizer` — otherwise the Worker solves locally at zero container cost, with a distance fallback if OSRM is down). The phone's `LiveVisitTools` shares foreground GPS (30 s / 100 m throttle), shows the best next district by road + planned order and opens Google Maps navigation; container sleep is 30 s, no cron/pre-warm.

Field visits are gated by a client check-in session (mig 0262 `FieldVisitSession`): the staffer picks the client and captures a fresh GPS fix at check-in, the visit form unlocks only while an active session exists, the visit cannot be filed without that session, and checkout closes the session (GPS best-effort). Check-in/out points and times are stored on the session and copied into the `FieldReportDraft` fields (`extra`/`raw`), with audit keys `fieldvisit.checked_in` / `fieldvisit.checked_out`. Phone routes live in `worker/routes/field-logger-sessions.ts` (`/api/field-logger/checkin|checkout|active-visit|visit-sessions|visit-session/cancel` plus console `GET /api/sales/field/visit-sessions`; phone writes use client UUIDs and are idempotent). The phone is offline-first: `GET /api/field-logger/bootstrap` returns the posted-city client index, every client-type schema, active and recent sessions; IndexedDB (`lib/offline.ts`) holds that snapshot, the active session, the in-progress form and an ordered queue (`checkin → visit → checkout`); `hooks/useFieldStore.ts` replays in order on reconnect, keeps failed 4xx items for correction, and the generated service worker (`scripts/build-sw.mjs`, registered from `main.tsx`) caches the app shell and hashed assets while never caching `/api/*`. Foreground geolocation stays on while checked in (screen wake lock); background tracking remains unavailable to web apps. Region console `FieldStaffPanel` shows active/recent check-ins with times and coordinates via `VisitSessionsCard`. Quotes store `customerId` (mig 0255) and copy it to accepted Sales Orders; estimates/orders resolve through ClientLink / EstimateDetail.zohoCustomerId / confident matcher. Unmapped estimates + accepted-no-region rows map ONLY to an active Customer Master client (`PUT /api/estimates/:id/region` requires `customerId`; missing client → create first with mandatory district); direct region-only assignment is refused and `estimate.client_linked` is audited on both old/new client trails. The route-synced `core_customer.district` is the only district (mig 0256); Zoho city columns are legacy. Customer Master supports up to 10 client types; Sales Controller's small category mapper (`ClientTypeRule`) maps every client type to end consumer/reseller — classification is by client type only (no individual-client queue); for multi-type clients Reseller wins over End consumer; mapper/segment/type changes audit to `core_log`. `scripts/backfill-region-from-customer.mjs` re-derives existing customers/quotes/estimates/orders after a sequence change.

### 5.1e India geography map — state/city/pincode/region (2026-12-18, mig 0260)

The Sales Controller carries an **India state · city · pincode map** textarea (`components/sales-controller-panel/IndiaGeoSection.tsx`): paste the complete `[{ state, payload:[{ city_hub, pincode_range, region }] }]` JSON, validate/preview (counts, shared states, mismatches), confirm and save (`GET/PUT /api/sales/regions/geography`, `requireSalesManager`). The parser (`modules/sales-regions/geography-parse.ts`) **computes** `is_unique_among_region` from distinct payload regions — the pasted flag is ignored — and validates region labels, 6-digit pincodes (unique across the map; empty range allowed for new districts) and coordinates. Stored as 36 state rows (`SalesGeoState`, payload JSON, ~550 KB total) with one cached catalog (`geography-store.ts`); saving replaces all rows in one atomic `logInBatch` with `sales.region_geography_updated`, invalidates the geography/location caches, and runs `recomputeAllRegions` so existing clients/estimates/quotes/orders re-derive. Saving geography does not reorder `SalesRegion.districts`; the sequential save path validates every district against the catalog and the reconciliation script aligns existing lists without bumping correct travel order.

Region resolution (`region-policy.ts#regionForCustomer` + `geography-parse.ts#resolveGeoRegion`) stays district-sequence-first; when the sequence has no match it consults the geography map: a **unique state** resolves region from state alone (no district needed), a **shared state** (`Maharashtra`, `Uttar Pradesh` in the current paste) needs its city hub or pincode, aliases (`Orissa`, `Bangalore`, …) normalise, inactive regions stay unmapped. Customer Master pickers (`/api/master-data/locations`) merge catalog states/cities with the live book and return city metadata (region, coordinates, pincodes); `GET /api/master-data/locations/pincode?pin=` resolves one 6-digit pincode. At account creation (New client modal + enquiry new-account request) the pincode is editable and confirms/defaults state, city, region and coordinates (`usePincodeLookup`, `modules/master-data/location-resolve.ts` shared by `create.ts` and `client-link/service.ts`); unique states allow blank district, shared states require city/pincode. Existing Customer Master records keep pincode/coordinates read-only. `ClientAccountRequest` stores pincode/latitude/longitude and approval copies them to the created client. Guards: `sales-geography`, `master-locations`, `customer-region`.

### 5.2 CRM dispatch floor

- The floor is `CrmSalesOrder` + `CrmSoItem` line lifecycle (`pending → scheduled → dispatched`, plus soft `removedAt`). `GET /api/crm/orders` pages in memory over the uncapped cached floor scan (`modules/crm/list-page.ts`); today's dispatches stay unpaged.
- **Sales hand-off shows on the order (2026-12-17, mig 0250; fixed + re-rendered 2026-12-18)**: a locally accepted quotation's `dispatchNote` + `dispatchRefNo` reach the floor from the `accept.ts` → `buildOrderRows` hand-off (`dispatchNote: context.note`, `dispatchRefNo: context.refNo`; mig 0259 backfills blank earlier orders from the quote accept comment). The floor CARD renders the SO number as `SO-…(ref)` (`crm/OrderCard.tsx`) and the expanded `OrderPanel` shows a titled **Dispatch note** section (the sales follow-up comment no longer repeats it); both fields are part of the search haystack (`matchesFloorSearch`, `store-parts/pure.ts`) and a typed search spans **every tab** (guard `crm-floor-search`). Legacy orders default to `''`.
- **Sales → Dispatch redaction (2026-12-18)**: the sales dispatch view (SalesDispatchPanel) never receives CRM-internal notes (`sales-redact.ts#redactOrderForSales`, applied by `crm.ts` when `surface=sales` **or** the viewer is a non-manager): `soDelayReason`, item `delayReason`, `dispatchNote`/`dispatchRefNo`, floor-cancel reason/actor and the audit events are stripped; the sales cards/panel also hide those sections. The CRM dispatch floor (managers, no surface flag) keeps the full row. Guard `crm-sales-redaction`.
- **Floating schedule calendar (2026-12-04)**: "Today's Dispatches" mounts a non-modal floating month window (`crm/ScheduleWindow.tsx`, draggable, Esc/× closes, button exists on that tab only and opening the order panel closes it) over `GET /api/crm/schedule?from=&to=` — every live scheduled line in an inclusive IST day window, in ONE uncapped read (`modules/crm/schedule-window.ts` → `floorSnapshot()` / `cachedFloorRows(scanFloor)`, the same cached floor scan as the lists, never a per-view query). The calendar GRID is the shared `components/ui/MonthCalendar` extracted from the Accounts payment-dues rail (`accounts/PaymentCalendar.tsx` is now its thin payments adapter; `lib/calendar.ts` owns the IST month math and `accounts/payment-calendar.ts` re-exports it) — never a second calendar component. Membership is `scheduledWindowLines` (BE `scheduling-parts/pure.ts`): active non-cancelled order, unremoved line still `scheduled`, real tentative day inside `[from, to]`, remaining `effectiveQty − dispatchedQty > 0` (repair 0204 — a line amended down to what shipped never appears; a partial shows only its remainder). `from` clamps to IST today and the span is capped at 93 days; the month grid is clamped to the current month. Day marks are `week` (today..+7) else `later`; "Open" opens `OrderPanel` in view mode. Guards `crm-lifecycle` + `list-paging`.
Its day panel is a FIXED height (`h-[168px]` with inner scroll), never `min-h`/`max-h`: a bottom-anchored card whose panel grew with the hovered day moved the grid under the pointer, so hover re-entered a different cell and the window snapped/flickered (founder report 2026-12-04; guard `crm-lifecycle`).
- `dispatchSummary` counts the floor with `queues.ts#floorRowFlags` (frontend mirror `crm/queue.ts`) — **one** source for the Due today / Overdue cards and the badge. Removed lines never count; `dueToday` and `overdue` are different **lines** of one order, so the badge is `counts.tabFloor` (the union the list renders), never `floorToday + overdue`. Lifecycle buckets overlap by design and never back a card.
- Dispatch validation is one shared rule set (`validateDispatch` / `verifyDispatchProof`, mirrored in `crm/lifecycle.ts`): scheduled-only, no removed line, quantity within the remainder, invoice verified and burned when the gate is on.
- **Invoice gate**: Setting `crm:invoice_gate` = `enforce` (default) or `off`, toggled by root in Settings → CRM dispatch floor with no deploy. `off` writes the sentinel `invoiceId = 'no-invoice:<uuid>'` — never a file — because `CrmDispatchProof.invoiceId` and the core mirror's `core_dispatch_proof.invoiceId` are both `NOT NULL UNIQUE` (a nullable column would make the mirror's `INSERT OR IGNORE` drop real rows). Read-back sets `noInvoice`. Audit with `WHERE invoiceId LIKE 'no-invoice:%'`.
- **Item-level cancel settles by quantity (2026-12-03)**: cancelling the pending qty after a partial dispatch used to be impossible - `validateCancelItems` refused the full remainder of the last open line ("use Cancel SO"), so the only path cancelled the WHOLE SO. The full-remainder refusal now applies only while NOTHING has shipped (there it is genuinely a whole-order cancel); once any `dispatchedQty > 0` the last open remainder is cancellable at line level. `deriveLifecycle` reads quantity, not just `dispatchState`: a 300-of-500 line reads `partially_dispatched` (never `scheduled`), and a cancelled remainder keeps the shipped qty final, so 300 out + 200 cancelled reads `dispatched` (the removed-line marker hides the line from the queues, never from the dispatch history). `orderMatchesView('dispatched')` also accepts `lifecycle === 'dispatched'`, so the concluded SO still renders in the Dispatched tab. Mirrors `scheduling-parts/pure.ts` <-> `crm/lifecycle.ts` + `queues.ts` <-> `crm/queue.ts`; guard `crm-lifecycle`.
- **A shipped line concludes by quantity (2026-12-03, repair 0204)**: a dispatch that ships the WHOLE remainder flips the line to `dispatched`; an amend DOWN to (or below) what already went out used to leave `dispatchState='scheduled'` with nothing left to send, so the floor offered a zero-unit dispatch that could never conclude the order (SO-11633 - 500 amended to 360 with 360 shipped - read "unable to dispatch" on 2026-12-03; SO-11407 the same). `validateAmend` now refuses that dead end with its own `qty_below_dispatched` code and names the path (cancel the rest of the line - it settles as Dispatched), and repair 0204 concludes the stale lines (`dispatched` + one `dispatch` audit row "Line concluded by repair 0204"; `dispatchedAt` is never invented). The order lifecycle is then derived by `refreshLifecycle` + `mirrorOrderTouch` (io.ts), never by SQL. Guard `crm-lifecycle`.
- **Dispatch cash** is a floor surface: `GET/POST/PATCH/DELETE /api/crm/cash` (core unchanged) rendered as the floor's *Dispatch cash* tab. Every verb is gated root/admin + `crm` + `dispatch` + `accounts`, and the Accounts dashboard no longer carries the ledger. The ledger's own scope gate is unchanged.
- **Expense paste import (2026-12-09)**: the *Dispatch cash* tab's **Import expenses** button books an Excel expense sheet in one go. The sheet's six description columns (party · invoice · transporter · jhali charge · bilty charge · other charges) never add money — each row's **SUB TOTAL** is the amount booked, and a blank/non-positive total, a header total line or a row with every description cell blank is skipped and named by source line, never guessed. The parser `automations/accounts/cash-import.ts` (pure; FE preview mirror `crm/cash-import.ts`, guard `crm-cash-import`) finds columns by header name (`SUB TOTAL` required; positional 7-column fallback for a headerless copy), reads quoted Excel cells and CRLF copies, caps one paste at 200 rows / 1 MB (refusing, never truncating), and dedupes each draft against that day's already-booked rows (`cashDedupeKey` = day + visible fields), so a re-paste or a retry after a partial failure can never double-book — while two identical charges on ONE sheet still book twice. `POST /api/crm/cash/import` sits behind the same `requireCash` + `accounts` gate as the ledger, validates every row through `cleanCashInput` before writing any, creates the entries sequentially and returns `{created, skippedExisting, total, skipped}` with one `notifyLive(Accounts)`. There is no import batch to undo; void an entry like any other row.

- **The floor is not role-gated** (2026-12-02, superseding the same-day `crm`/`dispatch` split): `requireDispatchWrite` is `requireRead` + the caller's own region, so anyone who can read the floor (crm / dispatch / telecalling / sales-head / root) schedules, reschedules and dispatches. `viewerMeta.canWrite`/`canPromise` are always true (kept on the wire), no role flag hides a tab or an action, and only two boundaries remain: agents ACT only on their roster region (viewing is open to every region since 2026-12-08 — the Sales Dispatch tab opens on the agent's own region chip), and reopening a floor-cancelled SO is root-only. The SO document locker (`POST /api/crm/attachments`) rides the same read gate — any floor reader may attach invoice/packing/LR/POD files; deletes stay root-only.
- **Line renames** are the same local overlay as quantities: `CrmSoItem.amendedName` (`NULL` = follow Zoho `name`) written by `PUT /api/crm/orders/:id/items` `nameChanges` next to `qtyChanges`. Zoho stays read-only — `name` keeps the Zoho string, so the sync needs no guard — and typing the Zoho name back stores `NULL`, which is how the overlay clears. Every floor label resolves through `effectiveName()` (BE `scheduling-parts/pure.ts` ↔ FE `crm/lifecycle.ts` mirror). A dispatched line may be renamed (its proof snapshot keeps the shipped name); `validateAmend` refuses a blank name, an unknown or removed line, a repeat, and a rename+removal of the same line, while rename+qty on one line is one `item_amended` event (`Qty 10 → 8; Name "Bolt" → "Bolt M8" (client-confirmed: …)`).
- Scheduling writes `CrmScheduleEvent`; proofs write `CrmDispatchProof` with bytes in `CHAT_FILES` served from `/api/crm/files/`. Every cached floor row must stay JSON-safe — a `Map` serialised to `{}` in KV is the incident behind guard `crm-cache-shape`.
- Guards: `crm-lifecycle` · `crm-cash` · `crm-cash-import` · `crm-cache-shape` · `list-paging`.

### 5.3 Procurement & Product Line (KYP v3)

- `resources/json/kyp/bui_milling_vendor_kyp_schema_v3.json` is the **sole truth** for products (103), categories (11), aliases (453) and the spec-ask. `scripts/gen-kyp-catalog.mjs` compiles it into `product-line/kyp-catalog.ts` plus `migrations/0192_kyp_catalog_v3_seed.sql` (ids `pi_<key>` / `kg_<key>_<attr>`). Never hand-edit that generated pair; guard `kyp-schema` runs `--check` and locks the JSON invariants. Migration `0191` wipes the v2 rows (`VendorRate`, `VendorRateSpec`, `RateBatch`, `KypGuide`, `ProductItem`) before `0192` reseeds; the `Vendor` master is kept.
- The live catalogue is editable in D1 (`product-line/catalog-live.ts`, KV `product-line:catalog:v4`) and is what rate writes typecheck against and what `GET /api/product-line/schema.json` exports as KYP v3 JSON. `attrKey` is immutable; deleting a spec that live quotes answer is blocked with the count. Conditional field rules (since 2026-12-15, mig 0233) live in `condition` — see the next bullet.
- Specs are **one JSON column** (`VendorRate.attrValues`). `brand`, `material` and `machine_make_model` live inside it (`EXTRA_SPEC_KEYS`, no columns); `baseRate` stays derived `price × (1 − disc/100)`; media are KV paths (`imageUrl`, `videoUrl`). Writes typecheck via `validateSpecs` — a schema violation is a `400`, a missing required value is recorded in `missingSpecs`, never invented.
- Fast spec queries ride the typed mirror `VendorRateSpec` (indexed `(attrKey, valueNum)` / `(attrKey, valueText)`, written in the same batch): `GET /api/product-line/rates?spec=brand:PIX&spec=width_mm:>=1000`. The rate sheet pages up to **500** rows (`RATES_PAGE_MAX`) with all filters server-side.
- A bulk paste is a traceable **two-phase** batch: `POST /rates/import/preview` resolves and typechecks every row and names the vendors that would be created (writes nothing), then `POST /rates/import` lands it with explicit `vendors:[{name, action: create|map|skip}]` decisions — no vendor is ever auto-created. `RateBatch` + `VendorRate.batchId` let a batch be reviewed (failures included) and undone exactly (`DELETE /batches/:id` deletes its quotes; the log row stays `deleted`).
- The write itself is planned as plain `INSERT` statements (one `VendorRate` + one `VendorRateSpec` per answer, no read-back) and shipped in `db.batch()` chunks of ~50. One `touchedMany` cache wave per distinct product.
- **Procurement owns an enquiry until they conclude it**: `isProcurementPendingEnquiry` = has items + not a Zoho-closed status + not `procurementSubmittedAt` (the “Enquiry Concluded” click). `rateStatus` (`rates_received` / `finalized` / `sent`) and Zoho draft/approved never move a row to History and never lock the card, so procurement keeps adding quotes until that click; a late quote on a finalized row reopens the decision (`applyLateQuoteReopen`), and the conclude gate refuses while any procurement-held loop is open. A stranded open spec ask on a BYPASSED item (rateAvailable / internalRates / notAvailable — the bypass landed after the ask) never blocks it: the same filter that hides those closed loops from `hasOpenQuery`/`ratesCoverage` also exempts them in `procurementSubmittable`, so the row reads Ready to conclude instead of Needs rates (Enquiry No 5 - 01 DEC TL, 2026-12-01).
- **₹0 is not a valid rate (2026-12-18).** Procurement/Management can no longer create a ₹0 vendor quote, management final rate or shared final rate: `ItemRateForm` and `SpecificationsSection` reject `<= 0`, `ManagementRatesPanel` rejects `finalRate <= 0` and no longer has the zero-rate markup fallback, and `scopes.ts#validateRatesInput(items, storedItems?)` returns 400 for new/changed ₹0 values (unchanged historical ₹0 rows survive an unrelated save). A historical zero-only line is never forwarded as ₹0: Management prices it with a positive direct final, Save/Finalize auto-converts any still-unpriced zero-only line to **rate available** (`management-rates-panel/zero-rate.ts#markRateAvailableItem`, note "₹0 rate not allowed — sales to price"), and a positive direct final typed on it drops the invalid ₹0 vendor row. The manual "Mark rate available" button and ₹0 warning were removed from the management panel (2026-12-21). Guard `enquiry-zero-rate`.
- **"Refer to price list" (2026-12-17)**: Procurement marks an unpriced line priced-from-price-list — `rateAvailable: true` + `rateAvailableNote` ("Refer to price list") + server-stamped `rateAvailableAt`. The bypass skips the whole procurement→management loop (item reads rate available to Sales, who price it from the price list); the note rides every desk payload (`parseItems`/`pickEnquiryFields`/`redaction.ts`) and `normalizeItemWrites` clears note+time whenever `rateAvailable` turns off. Offered only while the item has no committed `finalRate`. Guard `enquiry-price-list`.
- **An OPEN spec ask is never a Management decision**: `itemNeedsDecision` (both mirrors, guard `queue-mirror`) excludes items with an open `spec` loop — a draft held by Management or a request transmitted to Sales reads Fix spec / Rates awaiting, never Pending from Management (Enquiry No 16 - 14 DEC TL, 2026-12-17). Enquiry-level `isManagementPendingEnquiry` inherits this, so a flagged-only enquiry stays in the stage via the open-flag/`unprocessed` path. Guard `enquiry-item-desk`.
- **A bypassed line settles its open asks (2026-12-19).** A stranded `not_available` ask on a `rateAvailable` / `notAvailable` / `internalRates` line no longer holds Pending from Management: both queue mirrors and `item-desk.ts` ignore it, `normalizeItemWrites` auto-answers the ask when the line is bypassed, Management Save no longer auto-marks a line with an open not-available ask as rate-available, and D1 `sanitize` keeps `rateAvailableNote` / `rateAvailableAt` / `rateUnit` (Enquiry No 4 - 19 DEC TL item 1 "spouting" SS 304). Guard `enquiry-bypass-loop`.
- Sales sees an **order brief** under the spec (amber “order this spec” with `specDiff`, emerald “Note from Management” with `salesNote`) that survives `rateStatus = 'sent'`. Rows sales may render go out **vendor-stripped with `anonymous: true`**, and the frontend normaliser keys on that marker — never on `vendor.trim()`, which no sales payload satisfies. Since 2026-12-02 the text itself is projected **per item** (`orderBrief` from `stripMarginFields` → `scopes.ts#pickOrderBriefRate`): the row carrying it is often undecided and unshared, so it never survives a sales payload, and the brief was visible to root only. `frontend/src/enquiry/brief.ts` (`orderBriefFor`) resolves the projection first and falls back to the row ladder for management/procurement payloads; `SpecificationsSection` paints it on EVERY desk. `normalizeItemWrites` drops an echoed `orderBrief` — it is derived on read, never stored. Guard `enquiry-order-brief`. The **rate unit** travels the simpler path (2026-12-03): the sales card prints the decided quote's own `size` until Management types a unit, stored as item-level `rateUnit` (text, ≤24 chars, sanitised by `parse.ts#parseRateUnit`) from the note-for-sales box in `ManagementRatesPanel`; it is a plain item field, so every desk payload carries it, and `normalizeItemWrites` pins it for non-privileged writers (sales/procurement echoes can never change what the desk reads). Guard `enquiry-rate-unit`. Since 2026-12-02 the loop also CLOSES on both desks: while `sentRevisionAt` is set the sales detail header AND the Management Review modal offer **Conclude revision** (the chip there reads Under revision, never the finalized label) (`concludeRevision` verb → `rateStatus='sent'` + marker cleared), enabled only when `pure.ts#revisionIncomplete` finds no undecided revision line (FE mirror `enquiry/revise.ts#revisionUndecidedItems`, guard `enquiry-revision-conclude`). It is deliberately scoped to the revision: the anonymous finalize gate counts lines that were already decided when the enquiry was first sent, so reusing it would refuse the close on a mostly-decided enquiry.
- **Write latency (2026-12-15)**: a spec/product edit paints optimistically (`frontend/src/product-line/optimistic.ts` + `useProductMutations` in `product-line/hooks.ts`) — both the typed catalogue AND the payload's guide are patched before the request leaves, then the server row replaces the guess (failure restores and refetches). The derived `missingSpecs` sweep over a product's existing quotes never blocks the response: `createGuide`/`updateGuide` accept a `Defer` and the route passes `background(c, …)` (`worker/context.ts` → `waitUntil`). The payload/catalogue queries keep a 60 s poll as the convergence net because the WebSocket path cannot cross the Pages proxy.
- Guards: `kyp-schema` · `enquiry-procurement-ownership` · `enquiry-known-rates` · `queue-mirror` · `list-paging`.
- **Conditional spec fields (mig 0233, 2026-12-15)**: a selected value in one spec decides whether ANOTHER spec is `required` / `optional` / `active` / `inactive` — rules ride the existing `KypGuide.condition` JSON next to the numeric bounds (`{key,whenKey,op,whenValue|whenValues,effect}`, ops `eq|neq|in|notin|has|hasany|notempty`). **Nothing is ever hidden**, so the dashboard, the vendor-rate drawer and stock always render the same fields and cannot disagree; inactive means greyed, not editable, not required, not counted in `missing`, and its stored value is kept and ignored (never cleared, never blocking). Last matching rule wins per dimension; inactive is terminal. Pure rule math + write validation: `product-line/spec-conditions.ts` (FE mirror `frontend/src/product-line/spec-conditions.ts`); the dashboard edits rules in `SpecsEditor`/`SpecConditionBuilder`, the quote drawer and stock share `SpecFieldGrid`, and chat asks only active+required (`match-guide.ts#askableChecklist`). The export carries `x-conditions` annotations that `gen-kyp-catalog.mjs` reads back. An earlier parent/child nesting idea (mig 0232) was removed by 0233 — storage was always flat `attrValues[attrKey]`.

### 5.4 Debtors & Accounts

- Debtors is built from **dated rows**, not mutable totals: invoices by `invoiceDate`, receipts by `collectionDate` (`DebtorInvoiceReceivedEvent` stores dated deltas), buckets re-aged at the requested date. `?asOf=&from=` rebuilds the whole dashboard at that date and adds a then/now comparison; no params = today, byte-identical.
- Historical views are **read-only** (imports, edits, pins and reminders disabled, banner states the limits); region, situation and promises are current-only. `deletedAt` keeps bills that were deleted after the as-of date visible.
- Paste imports are bulk and resumable: one prepared statement per mutated row flushed 50 per `db.batch()` (`debtors-tracker/batch-write.ts`), upserts on the existing unique keys so re-pasting is idempotent with no read-back. The route applies ≤ `IMPORT_ROWS_PER_CALL` (1,500) rows and returns `report.{cursor,total,done}`; the modal re-posts the same text until `done`. The core receivable mirror runs once per paste on the last slice behind `waitUntil` — never in the request path.
- Invoice-number sort is `multi-sort.ts#compareInvoiceNo`: the trailing `/` segment cast to Number (`BUI/26-27/751` → 751), numeric serials first, finite fallback so a stacked sub-level can never be killed by `NaN`. Clicking a new column appends under the active sort; `Reset` restores the default. The historical snapshot has its own empty state.
- The overdue-receivables CSV (dashboard “Download as CSV”) omits any client flagged **Disputed** — the CRM situation or a free-text remark matching `\bdisput(e|ed)\b` (`receivables-export.ts#isDisputedClient`) — so a dispute never reaches the WhatsApp collection list. One builder (`buildOverdueReceivableRows`) produces both the button's client count and the file, so the count and the download always agree. Guard `debtors-export-disputed`.
- `DebtorsTopPick` is a temporary manual pin, not a ranking; the daily reminder job is a **dry run** at 04:30 UTC (10:00 IST) that logs one preview per eligible customer. Live sending stays disabled until a WABA template and opt-in are provisioned.
- **Accounts task threads**: the taskbar is one row per task × lane, not a card per day. `AccountsTaskLog` is the thread entry (`entryKind = instance|auto_miss`, `lateNote/By/At`, `UNIQUE(templateId, dueDate, slot)`); the window is the **Indian FY** (1 Apr → 31 Mar). `runThreadMaintenance` instantiates due days and writes `not_done` for a past day nobody logged, natively at the 02:30 UTC (08:00 IST) slot plus a 14-day repair on every payload compute.
- A missed day **stays Not done forever**: `lateNote` is the resolution audit trail and never flips status; the label “Task not done on <date>” is rendered (`missLabel`), never stored. Payload `threads` (counts + `completionPct`, cache `accounts:dashboard:v4:`) backs the UI; export defaults to `shape=thread` (`shape=daily` kept).
- **Accounts dashboard access = full taskbar (2026-12-18)**: any viewer with the Accounts workspace grant (`accounts` or `dispatch`, or admin) sees every section (Dashboard, All Tasks, Senior, Junior, Payment dues) and every task thread, with or without an Accounts role/roster match. `modules/workspaces/scoping.ts` denies signed-in viewers without the grant (403) and resolves the roster identity only for `meta.self`/attribution; `computeDashboard` no longer filters tasks, tray/history rows or threads by lane (cache prefix `accounts:dashboard:v4:`). Controller, roster/templates/export and thread sync stay root/admin-only; payment writes stay accounts/admin-only. Guard `accounts-access`.
- Dues projection stays signature-gated (`accounts:dues:sig`, 30-min self-heal); the payment calendar clamps month length via `statementDateFor`. The calendar GRID itself is SHARED with the CRM dispatch floor (`components/ui/MonthCalendar` + `lib/calendar.ts`, 2026-12-04): `accounts/PaymentCalendar.tsx` is the thin payments adapter (backdated strip, statement dot, Mark paid) and `accounts/payment-calendar.ts` re-exports the moved grid helpers for its existing imports.
- **Region map: the Sales Customer Master is the authority (2026-12-04, mig 0206/0207)**. `PaymentCustomer` carries provenance (`regionSource` `''|master|sheet|manual`, `regionMatchKind`, `regionScore`, `masterCustomerId`, `masterName`, `regionCandidatesJson`, `regionMatchedAt`) and `region-map-parts/pure.ts` matches a client to the 8,731-row master the same way enquiries resolve a region: phone → e-mail → exact → suffix-free → compact name, each tier applied only on a **unanimous** master region, with phone/e-mail gated by `nameAffinity` so a shared switchboard can never move an unrelated firm; then token-IDF + trigram fuzzy (accepted ≥ 0.75 only with a rare token or a location hit, otherwise the top-3 become candidates). `International` has no R-key → the region is cleared, never guessed; mixed-region hits are `ambiguous`; weak hits are `suggested` and never written. `ensureCustomers` preloads the master ONCE per paste and only when a row is new or has a blank/sheet region, seeds `regionSource='master'` and mirrors `DebtorInvoice.region` in the same batch; a `manual` region is never overwritten (unless the remap explicitly asks). Any tracker viewer (`debtors-tracker` or `accounts` scope) may `GET /api/debtors-tracker/customers/regions` (paged review + counts), `POST …/regions/remap` `{dryRun, includeManual}`, edit a client’s region from the contact modal or invoice editor, and open the dashboard’s `Region map` tab (`RegionMapPanel`); imports, deletes, reset and WhatsApp opt-in stay accounts-only. Guard `debtors-region-map`.
- **Collection performance by region (2026-12-21)**: payload `performance` block (`performance.ts#buildPerformance`) rolls each inclusive period forward per R1–R4 + Unmapped: opening receivable at the day before `from`, gross invoiced, pre-period receipts on new bills, net addition, collections split (invoice / advances / unmatched), collection rate (`invoiceCollections ÷ (opening + netAddition)`), closing receivable, with exact tie-out `closing = opening + invoiced − preReceiptsOnNew − otherAdjustments − invoiceCollections`. `GET /api/debtors-tracker/data` accepts `perfFrom`/`perfTo` (inclusive; default last completed Mon–Sun week, or follows historical `from` as `from+1..to`); cache key includes both dates (`debtors-tracker:data:v20:`). Region comes from the same resolver as customer rows (live Customer Master region for master-sourced rows, stored contact otherwise) — receipts themselves carry no region. Summary tab renders `CollectionPerformance` (period presets Last week default / This week / Last 7 days / This month / Custom; locked to the as-of range when historical) and clicking a region scopes the receivables section. Guard `debtors-performance`.
- Guards: `debtors-as-of` · `debtors-performance` · `debtors-import-batch` · `debtors-invoice-sort` · `debtors-export-disputed` · `debtors-top-picks` · `debtors-region-map` · `debtors-region-labels` · `accounts-thread` · `accounts-access` · `format-canonical` · `list-paging`.
- **Region labels + live master region (2026-12-19)**: Debtors region labels come from the live `SalesRegion` catalog carried on the payload (`regions`), never the stale hardcoded taxonomy; `region-map-parts/pure.ts` trusts Customer Master's district-derived `region` only (Zoho zone fallback removed), and master-sourced rows read the live `core_customer.region` in the payload (`loadLiveMasterRegions`) so Customer Master changes flow through without a remap. Manual overrides stay authoritative (invoice-editor region edits stamp `regionSource='manual'`); imports/remaps stay guarded. Master region changes write through to master-sourced `PaymentCustomer` + `DebtorInvoice` rows (`sales-regions/debtors-sync.ts`) so the stored snapshot, Region map panel and ledger agree with the live payload; manual/sheet rows are never auto-overwritten. Summary cards show only Total debtors receivable (red) — Not due, Gross due / overdue, Advance received and Net due removed (no credit period); region strip, ageing distribution and promised-to-pay roll-up all use total receivable. Guard `debtors-region-labels`.

### 5.5 HR, Organisation & Auto Dialer

- **One employee master**: `HumanResourcesMember` carries the person, their chart seat and their sales profile (`salesType`, `salesRegions` as a JSON array of 0..N regions, `salesTeamLeadId`, follow-ups, WhatsApp). There is no roster table: `Telecaller` is a read-only view over those columns, so leaderboards, drills and history re-point to the employee id.
- `SalesRegion` (codes fixed R1–R4 because `Estimate.region` and `ClientClass.masterRegion` store them; name, `tlLevel`, `states`, `order`, `active` editable) is **sales-head/root only** via `GET/PATCH /api/sales/regions[/:code]` (`requireSalesManager`). HR has no region editor; forms read `GET /api/org/regions`.
- The org chart is one graph with one save: `OrgChartPosition` in D1, seeded lazily from `organization.json` (kept equal by `org-chart-parity`), read by `GET /api/org/chart`, written by HR/root/admin. The top cannot be renamed or deleted, a head must report to the top, and cycles, active seats, role titles and position standards block edits. `loginPosition` is a display suggestion only, never an access grant.
- Employee form designation is **free text** (picking a chart position is the optional seating shortcut); `PUT /api/org/people/:id` writes the employee master plus the sales profile and never touches access. `canManagePerson`: root/admin all, `human-resources` all, `sales-head` Sales only, department scopes their own department.
- **Shifts define the check-in window; late is derived automatically (2026-11-28, mig 0186; updated 2026-12-19)**: `HumanResourcesShift` (Controller → Shifts; `GET/POST/PATCH/DELETE /api/human-resources/shifts`) carries `startTime`/`endTime` (HH:mm IST, an end at or before the start is overnight), `graceMinutes` (10) and `employmentType` (`NULL` = company default). A member's `shiftId` wins, else the employment-type default, else the company default; deleting a shift is refused (409) while active employees are on it. **Check-in/out times are device-punch only and frozen from HR edits**; the attendance read derives each day's effective status (`attendance-auto.ts`): approved leave (full day → absent, half day → half_day, short → short_leave) > HR override > punch-derived (present, or late past start + grace; late longer than policy `maxLateMinutes` becomes half_day when configured) > legacy stored status. Exceeding the period's allowed late count converts the excess late days (half_day → half_day, full_day → absent; once/each). HR may change a status only through the Adjust modal with a **mandatory remark** (`overrideStatus`, `adjustRemark`, `adjustedBy`, mig 0265; blank remark → 400) and can reset to auto; `saveAttendance` ignores any `inTime`/`outTime`. A stale `holiday` row is skipped with a warning. Statuses are `present | late | half_day | short_leave | absent` — a holiday is a calendar fact, never an attendance status. Guards `hr-shifts-late`, `hr-attendance-auto`.
- **A holiday is a rule, not just a date (2026-11-28, mig 0187)**: `HumanResourcesHoliday` carries `kind` `single` (one `date`), `range` (`startDate`→`endDate`) or `weekday` (`weekday` 0=Sunday…6=Saturday across a window that defaults to the whole calendar). `holidays-parse.ts#holidayDatesIn` is the only expansion: `holidaySet(start,end)` feeds payroll and the leave working-day count (holidays remain paid working days), `holidayRuleFor(date)` labels the attendance day, and `listHolidays(year)` returns the server-rendered `label`. Duplicates are refused per kind, not silently shadowed. Guard `hr-holiday-calendar`.
- **The leave policy is one editor, not a list of exceptions (2026-11-28, mig 0188; extended 2026-12-19, mig 0265)**: `HumanResourcesPolicy` (singleton) holds the validated `lateRule`, `leaveAllowances` and `shortLeave`, edited in HR → Leaves & Policy (Calendar & holidays + Policy). Every rule carries a `period` (`month` | `year`); the late rule adds `maxLateMinutes` + `beyondDurationAction` (`late` | `half_day`), leave allowances carry explicit `paid` (unpaid allocates 0) + `paidDaysPerPeriod`/`maxDaysPerPeriod` (legacy month fields still parsed), and the singleton also points at one policy PDF in `CHAT_FILES` (`hrdocs/policy/<uuid>.pdf`; upload/view/remove HR-only, `policyPayload().pdf`). `allocatePaidDays()` sums usage over the allowance's period and stores `paidDays` at decision time; attendance uses the same rules live. `policy-eval.ts#evaluateMonth` turns late/short-leave attendance into unpaid days (`policyHalfDays`, `excessShortLeaves`), and payroll adds both to its unpaid equivalent. Guards `hr-attendance-policy`, `hr-attendance-auto`, `hr-payroll-utility`.
- Leave (`/leave`) is available to every approved login: `full_day` / `half_day` / `short` on any date with a mandatory purpose. HR decides in HR → Leaves & Policy; a rejection needs a note the employee sees; nobody decides their own request (root excepted). Only `approved` rows count in attendance and payroll (half day = 0.5, short = recorded only).
- Delegation is one UI for the HR tab and `/delegation` (`TaskBoard` + `TaskCard`): tab filters, default Open, explicit Save (no blur autosave), reopen requires a reason, 30-minute grace on the timing chip, done-30d keys on the completion day. Any linked employee may delegate to anyone (origin `peer`; `self` when assigning to yourself): the creator owns content edits + delete, the assignee updates status/remark, and the employee board shows own work plus a "Delegated by me" section — reads stay scoped to assigned-to-me or delegated-by-me.
- HR controller lists own documents / expense categories / asset types / inventory categories. A **document requirement is deleted, never archived**, and only while no live employee file is filed under it (409 with the count; the row shows `N filed`); removed files' tombstones go with the type. Expense categories and asset types archive, because expenses and issued assets point at them as history. Document bytes live in KV `hrdocs/emp/<uuid>.<ext>` (PDF/JPEG/PNG/WebP, 20 MB); an expense category is legacy history only (the field left the form on 2026-12-02); assets are employee-held metadata plus role standards; the hiring kit is one editable markdown JD / SOP / questionnaire per position (mig 0246) plus one `videoUrl`, rendered through the escaping Markdown component — legacy PDF uploads are retired and drained by the PDF→markdown backfill (completeness = three non-empty documents + link).
- **HR inventory is bifurcated by category (2026-12-02, mig 0198)**: `HumanResourcesInventoryCategory` is its own Controller-style list (`id, name, nameKey unique, order, active, isBoard`, seeded Pantry / Cleaning / Stationery / Office supplies / Electrical / Furniture / Safety / Other) and mig **0199** folds the legacy free-text labels live items already carried ("Kitchen" → Pantry, "Stationary" → Stationery, re-pointing every item and dropping the duplicate rows) and pins only the populated columns, so the board opens on the real split carried on the inventory snapshot (`GET /api/automations/human-resources/data` → `inventory.categories[]`) so the board never needs a second request. `HumanResourcesInventoryItem.categoryId` is the live link; the legacy `category` text stays as the display copy and is rewritten on rename and on a cross-category move. **Deleting a category is refused (409 with the count) while live items sit in it** — the API never leaves items orphaned: `DELETE /api/human-resources/controller/inventory-categories/:id?moveTo=<id>` re-homes them in one `updateMany` and then hard-deletes the column; re-homing to itself or to a missing category is refused. The tab is ONE horizontal tab strip (founder follow-up 2026-12-02: “remove this big cards altogether I'll have horizontal filter tabs only”) — the categories in board-pin order, each tab labelled with its item count, then Low / Out / Reset — with a single dense table below; there is no KPI card strip and no per-category panel, and the one-line summary plus the table both restart from the single mirrored `inventorySummary()` (BE `inventory-summary.ts` ↔ FE `hr/inventory.ts`) for whichever tab is active. The retired `InventoryBoard` left its stock chip behind as `StockBadge.tsx`. Inventory categories are not in `listLookups()` — they travel with the stock itself. The **expense category field is retired** (same decision: bifurcation belongs to stock, not spend) — new expenses store `categoryId = NULL`; old rows keep their text/link as history, and the Controller no longer shows that section. Expense-category rows themselves are untouched.
- **HR list surfaces are dense tables (2026-12-02)**: Employees, Inventory, Expenses, Leaves (requests + month list) and Assets position standards render through the shared `components/ui/DataTable` — draggable column order saved per `storeKey`, click-to-sort, client paging (50) and the shared `Pager` — instead of card grids. Organization tree, the delegation board and the month calendar stay visual.
- Display names use `employeeDisplayName()` — one HR display choice per employee (`displayNameMode`: legal / character / designation, mig 0240) on every surface (HR, org, payroll screen, leave/task audit, leaderboard, notifications, chat, field staff/reporting/logger, device calls, campaigns, customer push). Character and designation render ALONE — never bracketed with the legal name. The legal `name` is never overwritten and stays the only name on salary slips and statutory snapshots.
- **Auto Dialer** (`android/Auto-Dialer`): a phone pairs with a 6-digit code the sales head approves in Controller → Auto Dialer; one active phone per agent. `DevicePairCode` → SHA-256 token on `DeviceRegistration`; the app polls `/api/android/dialer/{config,queue,sync}` and the controller uses `/api/dialer/*` behind `requireCallManager`.
- **A sales head pairs their own phone (2026-12-07)**: the `Telecaller` view is the sales-seat projection (`salesType <> ''`, mig 0177), so a Sales Head — who owns the desk but no field seat — was absent from the pairing picker and the approve gate, and could never pair their own phone. `modules/dialer/roster.ts` is now the one dialer directory: dialer seats (`telecaller` / `team_lead`) plus active `HumanResourcesMember` rows whose designation matches `\bsales head\b`, deduped by employee id and sorted by display name. `GET /api/dialer/pair-agents` serves it to the Controller (`requireCallManager`); the pure seat/head/region rules live in `modules/dialer/roster-pure.ts` (a head matches every region) and the same directory names the live board / hourly report, while `findActiveAgent` / `findAgentName` fall back to the HR row and the device list / call thread `coalesce` the register name. `resolvePairedManagerId` makes `GET /api/dialer/me/live` return the head's own paired phone. Customer push also treats a head as a full-copy target (`listDialerSalesHeads`), so the phone is a real destination, not just a connected device.
- Config lives in Setting `dialer:config`: dispositions, break reasons with limits, timer, shift, retry 2 h × 3, `connectedMinSec`, `trackPhoneCalls`. Call state comes from the phone (`TelephonyManager`; off-hook = live, back on-hook = disposition, a dial that never left the hook = `NotPlaced`), never from the app resuming, and a connected call is never re-dialed. The queue marks an item done only on a server `accepted*`; the retry cap moves it to `unreachable`; scheduled IST break windows lock the phone's dialer.
- **Leads, numbers and the live account (1.2.7, mig 0209)**: `GET /api/android/dialer/queue` items carry `contacts` (`modules/dialer/pure.ts#leadContacts`: queued mobile first, every book phone, secondary contacts with designation, deduped by last 10 digits). The phone offers each number before the call and "Save & call" in the disposition; each attempt is its own `DeviceCall` with disposition and remarks, earlier ones sent with `holdQueue` so only the last settles the lead. `settleQueueRow` is idempotent by `settledBy` (call idempotency key), a reached disposition is always done, and a call without a queue id settles the agent's waiting row for that number. The sync's live state carries `customerId`/`mobile`/`callKey` (`DeviceRegistration.live*`); `modules/dialer/customer-calls.ts` serves `GET /api/dialer/me/live` (the account the agent's phone is on, opened by the app-shell `LiveCallAccount` in the Customer Master drawer) and `GET /api/dialer/customers/:id/calls` (the drawer's Call log thread, matched by queue customer id OR any book number). Phone call state = TelecomManager (all SIMs) OR Telephony OR audio mode; a call ends after 3 idle polls; the manual-dial box / dial pad hold the loop and the disposition timer.
- **Customer push** (mig 0189; since 2026-12-08 `Sales → Campaigns → Manual push`, dials only outside campaign windows): the one way a region's customer book reaches the dialer. `modules/customer-push/` (`types · pure · selection · store · service`) resolves region → state → district → client type over `core_customer` (read-only), previews the exact queue, then writes `CustomerPushBatch` / `CustomerPushLead` and calls `modules/dialer/queue.ts#enqueueLeads` in the same request — a mobile already waiting for that agent is skipped (`already_queued`), never repeated. **The transformed book has no `region` (2026-12-03)**: the region tab owns it, so `pure.ts#zoneForRegion` maps R1–R4 to the Zoho `zone` (North / Central / East / West & South) and every book read scopes `zone = ?`, falling back to the legacy `region` column for older/manual rows; the district step reads the transformed City (`store-parts/book.ts#CITY`), so the pickers and the queue never go blank. Split routing is a stable hash of the MOBILE (not the row position), so a re-push never moves a lead; `single` sends the whole state to one agent, a Team Lead or a Sales Head (`listDialerSalesHeads`). Endpoints `GET /api/customer-push/{states,districts,preview,batches}` + `POST /api/customer-push/push`, gate `requireSalesManager`. There is no chunk runner, no campaign URL and no second target: 0189 renames the historical ledger tables off the vendor name (30 of its 95 batches were dialer pushes whose `DialerQueue.batchId` still points at them) and drops the dead agent table after copying it to `_backup_neodove_agent_20261128`.
- **Dialer campaigns (2026-12-08, mig 0216)**: Sales → Campaigns (sales head/root manage all regions; team leads see all, manage their covered regions). `modules/campaigns/` = `types · pure (schedule: isRunDay/inWindow/isLive/nextRun, collisions, normalize) · route (field-route district rank) · select (candidates per kind) · engine (queue switch) · kpis · access · store · service` + `worker/routes/campaigns.ts`; FE `src/campaigns/` + `components/campaigns/`. `DialerQueue.campaignId` is the switch: `listDue` asks `ensureCampaignMode`, which returns the live campaign for the agent (or `''` = manual queue), materialises the campaign-day once (`DialerCampaignRun` claim) and releases other campaigns' rows (borrowed manual rows go home, fresh unreached rows are recalled; retries/callbacks wait for the campaign's next window). Lead Generation keeps a `cycle`: each run takes `dailyQuota × agents` uncovered clients in route-then-value (or value) order and the next cycle starts once the list is covered. `settleQueueRow` drops a campaign row after its `maxDisconnects`. The Controller payment window (`paymentFollowUp*`, `ensurePaymentMode`) is retired — Payment Follow up is a campaign kind.
- **Client link (2026-12-08, mig 0217)**: Business History, Business Outstanding and the campaigns key on a Customer Master id, so every enquiry and every OPEN estimate now names one. `ClientLink(kind, refId)` (own table — the Zoho bulk-upsert rewrites `Estimate`) stores `customerId` + `matchKind` + candidates. New enquiries: `POST /api/enquiries` runs `client-link/service.ts#planClientLink` BEFORE the row is written (picked account, or a new-account request with name + 10-digit phone; an existing name is a 409) and `applyClientLink` after; requests (`ClientAccountRequest`) are decided in Customer Master by a team lead of the creator's region or the sales head/root — approve creates the account via `master-data/create.ts` or links an existing one, reject needs a note. Open estimates (`sent`/`draft`) are mapped by `client-link/estimates.ts#mapOpenEstimates` after each Zoho bulk-upsert (waitUntil) and before each Estimate campaign run: owning enquiry link → ClientSegment decision → the Debtors region matcher `resolveRegion`; concluded estimates are never back-mapped. The same change fixed the Estimate Follow up selector (it read `e.id`; the key is `estimateId`, so every run queued 0), adds the master phone fallback for payment and estimate rows, lets team leads + sales heads be picked as campaign callers, and opens Manual push to team leads for their regions.
- **core_log = the one application audit table (2026-12-08, mig 0218)**: every audit row is written through `src/shared/core-log.ts` (`writeLog`/`logStatement`, never throws into the action) into `core_log(domain, entityType, entityId, refId, refLabel, action, actorId/Name, note, fromValue, toValue, qty, day, changesJson, createdAt)`. The CRM dispatch trail (`domain='crm-dispatch'`, entity = SO id, ref = line) and the Customer Master trail (`domain='master-data'`, entity = customer id; edits store `fields` + `before` + `after`) both moved in verbatim; `CrmScheduleEvent` and `MasterDataAudit` are now read-only VIEWS over it (old tables kept as `_legacy_*_20261208`), so the order panel, proofs and the locked core order mirror read unchanged. The drawer's **Audit trail** section reads `GET /api/master-data/customers/:id/log` (`worker/routes/customer-log.ts`, master viewers or the live agent - `master-data-access.ts`). Other legacy logs (AuditLog, ReportAudit, OverrideLog, DebtorsExportEvent) still write their own tables. Guard `core-log`.
- **Current estimates + history append (2026-12-08, mig 0219)**: the Customer Master drawer shows the client's OPEN Zoho estimates (sent + draft) with line items and prices in `customer-drawer/CurrentEstimates.tsx`, directly ABOVE Business History (also in the live-call drawer), over `GET /api/master-data/customers/:id/estimates` (`worker/routes/estimate-items.ts`, master viewers or the live agent). An estimate belongs to an account by its ClientLink or by its own Zoho customer id = `core_customer.zohoCustomerId` (also a new `zoho` rung in `mapOpenEstimates`). Items live in `EstimateDetail` (never on `Estimate`, which the sync rewrites): the zoho-sent runner step `scripts/zoho-sync/items.js` runs BEFORE the fingerprint fast path, asks `POST /api/runner/zoho/estimate-items/stale` which rows moved (`last_modified_time`) or just closed, fetches ≤20 details per tick (paced 1.2 s) and posts them. The 15-min cron then calls `client-link/history.ts#appendClosedEstimates`: an estimate accepted/declined on or after `HISTORY_START` (2026-12-08) is folded ONCE (`historyAppendedAt`) into `business_history` for its year — items classified by the KYP v3 catalogue (`history-pure.ts#categoryOf`, fallback `miscellaneous_mill_spares`, never the hidden `miscellaneous`), accepted value from the line amounts — plus a `history-append` core_log row; no account → `no-account`, never retried. Guard `customer-estimates`.
- **Telecaller client edits need approval (2026-12-08, mig 0220)**: a Customer Master viewer without edit rights (telecallers, incl. the live-call drawer) gets **Suggest changes** instead of Edit; the same form (manager fields unlocked) saves a `CustomerChangeRequest` (`modules/master-data/change-requests.ts`, routes `worker/routes/customer-changes.ts`: `POST/GET /api/master-data/customers/:id/change-requests`, `GET /api/master-data/change-requests`, `POST …/:id/approve|reject`) with a `{fields, before, after}` snapshot; one open request per person per client (a newer one supersedes). A team lead of the client's region (`campaigns/access#canManageRegion`, region = row R1–R4 else zone) or the sales head/root decides it in the drawer's pending block or Customer Master's **Client changes** panel; region/sub-area/state/country/district changes (`needsSalesHead`) are sales-head only, and a reject needs a note. Approval applies the stored patch through `service.ts#updateCustomer` (re-typechecked; never a direct `core_customer` write) and every step is a core_log row (`change-requested` / `customer-edit` naming `changeRequestId` / `change-rejected`). Guard `customer-change-requests`.
- **Business outstanding + payment follow-up (2026-12-07, mig 0211)**: receivables now surface in the Customer Master itself. `master-data/BusinessOutstanding` is rendered by `customer-drawer/Sections` right below the year-wise **Business history** block and returns nothing unless the matched debtor row's `grossDue` is positive; it shows total receivable / overdue / net after advances plus invoice count and last invoice, opens the Debtors Tracker ledger through `GET /api/master-data/customers/:id/ledger` (CSV + print), and edits the SAME `PaymentCustomer` situation/promise record the tracker uses (`PUT …/situation` → `updateCustomerSituation` + `mirrorSituationPromise` + a `debtors` broadcast). The bridge (`modules/master-data/outstanding.ts`) resolves `masterCustomerId` first, then the exact `customerKeyOf(company|name)`, then a unique phone/e-mail — an ambiguous match stays hidden, never guessed. Reads are allowed to `canViewMaster` or the paired agent whose active phone is on that customer (`DeviceRegistration.liveCustomerId`); writes need `canEditMaster` (or that live agent). The Controller payment window that used to move phones onto debtors is retired (2026-12-08): a Payment Follow up **campaign** (Dialer campaigns, above) calls the region's overdue, non-Disputed debtors via `pickPaymentRows` (promised first, one row per last-10 phone). `DialerQueue.purpose` ('lead'|'payment') scopes `listDue`, board counts and the batch ledger; a borrowed normal row is restored outside the window, fresh `payment:<day>` rows that never ran are `recalled` (so they cannot block a later push), and payment rows get `max(3, retryMax)` not-connected attempts. `DeviceCall.purpose` is written from the queue row during sync and drives the **Lead log / Payment log** split and Payment badge in the call-log card. New Debtors clients — including the legacy remark path — go through `ensureCustomers`, which region-maps from the Sales Customer Master and mirrors the region onto invoice lines. Guard `dialer-payment-followup`.
- Recordings go to R2 `CALL_RECORDINGS` (lifecycle `calls-90d`) and are served through `/api/call-log/recording/:id`; metadata expires 90 days after upload in the 21:35 UTC cron pass. Recordings keep the phone's real format (AMR is not browser-playable → download).
- **Payroll inactive + salary hidden (2026-12-19)**: `payroll.ts#PAYROLL_ACTIVE = false`; every payroll/salary-template/salary-plan/salary-components route answers `409 { error: 'Payroll is inactive' }` and the employee master API omits every salary field (salary tables stay untouched for reactivation). The Payroll tab shows an `Inactive` badge + panel. **Utility tab**: Contact details (`HumanResourcesUtilityContact`: name/purpose/phone, HR-managed) and a daily Cleaning checklist (`HumanResourcesCleaningTask` + one `HumanResourcesCleaningCheck` per `(taskId, date)` with `UNIQUE(taskId, date)` — ticks reset every day, history by date; mig 0264). **Employee card**: `GET /api/human-resources/members/:id/performance?month=` returns the month attendance/leave summary, task stats and the delegation trail (from → to, due date, status, latest remark), opened from the Employees row, the Delegation team card and `EmployeePerformanceModal`. Guards `hr-payroll-utility`, `employee-performance`.
- Guards: `sales-staff-single-master` · `org-access` · `org-chart-parity` · `org-chart-edit` · `org-sales-head-anchor` · `employee-display-name` · `hiring-kit` · `hr-controller-delete` · `hr-shifts-late` · `hr-attendance-auto` · `hr-payroll-utility` · `employee-performance` · `hr-holiday-calendar` · `hr-attendance-policy` · `dialer-pairing-roster` · `dialer-payment-followup` · `dialer-campaigns` · `customer-push` · `position-workspace` · `no-mis-role`. · `client-link` · `core-log` · `customer-estimates` · `customer-change-requests`

### 5.6 WhatsApp, Chat & Brain

- Ingress has one raw sink and one controller: `POST /webhook` (merged `waba` path, `X-Api-Key` against `WA_ENGINE_API_KEY`, writes `waba_payloads`, enriches media) and `POST /api/whatsapp/webhook` (WA Engine Pro payload → `WhatsAppController.handleWebhook` under `waitUntil`). `waba-worker` buffers the free-tier queue; `local-runner.js` drains it locally.
- Tokens are rows in `Token` (`/api/token/:source`, `/api/token`), never files. Sends go through `/api/whatsapp/send` and `/api/whatsapp-proxy/send`; contacts, messages, picture, note and summarize live on the same route module. Pending items are `/api/pending-items*` (sales follow-up prompts derived from threads).
- Automations: `whatsapp-digest`, `whatsapp-autopilot` (rule-driven replies) and WhatsApp marketing campaigns (`MarketingCampaign` / `MarketingLead`). Campaign pushes always target the in-app dialer queue, with a stable mobile hash for `single` / `split` routing and an append-only ledger.
- Chat: `ChatChannel` / `ChatMessage` / `ChatMember` / `ChatReadState`, with `ChatRoomDO` for typing and presence. Root (`auth_user.isRoot`) is filtered from members, DMs and root-authored messages/typing/reactions; names resolve through the same employee index; DMs are `senior` | `junior` (legacy `manager` → Senior). Unread counts feed the sidebar badge. **@-mentions (2026-12-12, mig 0230)**: `ChatMessage.mentions` is a JSON id array (body keeps `@Name` text); composer `@` popup over channel members/DM peer (↑↓/Enter/Tab/Esc, emails never trigger); accent pill for self-mentions; channel list carries `mentioned` for the @ rail marker; sends + fresh-tag edits queue an employee-key bell (`mention-notify.ts`, never blocks). Guards: `chat-root` · `chat-mentions` · `live-transport` · `enquiry-threads` (shared attachment rules).
- Brain: `BrainContext` rows plus `POST /api/brain/query` (and `/api/ask-founder-ai`) / `GET /api/brain/stats`, and the 30-minute email brain index runner (`/api/runner/brain/sources`, `/api/runner/brain/context`). Ingestion is append-only and retrieval is scoped to the requesting desk; the runner never writes embeddings to env.
- Guards: `chat-root` · `chat-mentions` · `live-transport` · `enquiry-threads` (shared attachment rules).

### 5.7 Notifications

- Rules are data: `hlp_notification_rule` = audience (chart position / department / region / roster type / role / person) + cadence (hourly · everyNMin · daily · weekly · manual, IST windows) + one read-only SELECT with the row contract `telecaller_id` **or** `employee_key`, `value`, `level` 1–5 (+ any alias as a template token) + mustache title/body.
- Delivery goes only through `modules/core/notify.ts#notifyUsers` (the core lock keeps `core_notification` the inbox/audit), plus an `hlp_notification_delivery` sidecar carrying level, colour and metrics, deduped by `UNIQUE(ruleKey, employeeKey, windowKey)`.
- `runNotificationSweep` runs natively in the every-minute cron — no GitHub dispatch, no LLM, and **no quiet-hours gate**. Level 1 = Normal/Resolved: logged, never toasted (an opt-in recovery notice exists).
- `GET /api/notifications` returns the viewer's newest 200 with level colours overlaid from Setting `notifications:levels`. The bell, toasts and panel share one `NotificationProvider` (live on `notifications` plus a 30 s poll).
- The authoring console is the **Notifications dashboard** at `/notifications` (root/admin): Rules · Deliveries · Levels & caps · AI assist. Rules filter by position and live/paused with a per-position summary, every audience selector is the shared searchable `SearchSelect` (never chips), and Test/Run sit under the SQL editor so a dry run returns the query's rows before a rule goes live.
- Guards: `notifications` · `notifications-dashboard`.

### 5.8 Stock — Product Line inventory

- **Identity is the variant, not the SKU row**: `StockItem` carries `productItemId` (a `ProductItem` from the live KYP catalogue), `attrValues` (one JSON column validated by `validateSpecsFor`), a canonical `specKey`, `specLabel`, `missingSpecs` and a partial unique index on `(productItemId, specKey)` where `productItemId <> ''`. Duplicate creates answer `this product + specs already exists as <sku>`. `StockItemSpec` mirrors every answer (indexed `(attrKey, valueNum)` / `(attrKey, valueText)`) so `?spec=brand:PIX&spec=width_mm:>=1000` rides an index instead of a JSON scan; the grammar is `shared/spec-filter.ts`, the same one vendor rates use.
- **The catalogue is the only spec truth**: `GET /api/stock/catalog` serves the slim live catalogue (props/required/enums/defaults). Creating a variant enforces the product's required specs and `UNIT_ENUM`; unknown keys are rejected except `EXTRA_SPEC_KEYS`. Once any movement exists, `attrValues` and `unit` are locked ("create a new variant instead") because the ledger points at that identity.
- **Balances vs caches**: `StockBalance(itemId, locationId)` is the per-location truth; `StockItem.onHand/reserved/avgCost/lastMoveDay` are rollups, and `POST /api/stock/recalc` (admin) rebuilds all of them from the ledger (`avgCost = Σ qty×rate / Σ qty` over receipts). Every write invalidates the `stock:` KV prefix; the overview is cached 60 s and the ABC map 10 min.
- **Movements**: one dated posting with 1..N lines (≤200). `movementSign` owns the direction — receipts (`opening`, `purchase-in`, `return-in`) add, issues (`sales-out`, `scrap-out`) subtract, `transfer` moves between two locations as two legs inside one posting, and `adjustment` is signed and approval-gated (`status = pending`, no balance until `POST /api/stock/movements/:id/approve`). Only pending rows can be voided. WAC is applied on receipts only.
- **Reservations** live on `StockReservation`; `reserved` is summed from open rows and `available = onHand − reserved`. `POST /api/stock/reserve` opens one, `POST /api/stock/reserve/:id/released|consumed` closes it.
- **Scale**: every list is SQL-paged (50/page, ≤100) with server totals, server search and filters (`category`, `product`, `status=out|low|ok|reorder`, `location`, `sort`, repeatable `spec`, `incomplete`, `inactive`). `GET /api/stock/export` streams CSV capped at 5,000 rows. The frontend never slices an array to fake a page.
- **Gate**: `/api/stock/*` requires a viewer; writes need root/admin or the `stock` scope. The legacy hardcoded dashboard and its `fetch`-based payload are gone — the workspace entry is `workspaces/registry.tsx` → `StockDashboard`.
- **SEFAR backfill (2026-12-01, migs 0196/0197)**: the founder's `sahil sir stock sefar.xlsx` (129 rows, 4,179.3 m) became 129 `milling_fabric` variants — `BUI-01..BUI-129`, `attrValues = {grade, grade_number, width_cm}`, brand `SEFAR`, unit `meter`, one `opening` movement + MAIN balance per stocked row (27 rows are zero and carry no movement) — generated by `scripts/gen-sefar-stock-backfill.ts` from `scripts/stock-sefar-20261201.json` and merged with the planning sheet (`scripts/stock-backfill.payload.json` → `Setting stock:planning`). Half grades (8.5XXX, 10.5PA, …) forced one contract fix: `milling_fabric.grade_number` is now `number`, not `integer` (schema JSON + regenerated `0192` seed + `0196` for the already-applied live `KypGuide`), so a decimal grade validates instead of being rounded into a neighbouring cloth. Cost was not in the sheet, so `avgCost`/value stay 0 until receipts carry rates.
- Guards: `stock-queue` · `d1-parity` · `list-paging`.

### 5.9 Field reporting is phone-native (mig 0208; external sources removed 2026-12-12)

The Field Logger phone files visits straight into `FieldReportDraft`
(`modules/field-logger/visits.ts` identity mapping) — there are no configured
form sources anymore. The Sales Controller source console, the sources
backend and the ingestion form branch were deleted with the external
form-source path; the `FieldReportSource` table stays as dead schema (no
migration). `DRAFT_FIELDS` is the review vocabulary (day, region, city,
mill/contact, plant counts, age, requirement, remarks...). Columns can target
a standard Customer Master field or an authored additional-information field
(`extra.<key>`); a field with no target remains reference data in the draft
and the customer's Field reports card. Required mappings are `day`, `region`
and `millName`.

**Draft, not a fake visit.** Mapping is snapshotted into the draft (`mappingJson`, `mappingVersion`) together with `rawJson`, `mappedJson` and `extraJson`. `phones`/`emails` may merge several columns; every other target is one-to-one.

**Matching reuses the Customer Master matcher**, not a second fuzzy implementation: `suggestMillMatch` -> `classifyClients` (exact normalized name, then token-overlap fuzzy >= 0.6; a unique top is fuzzy-unique/fuzzy-best, a tie is ambiguous). The draft stores `matchKind`, `matchSource`, the matched id/name and the candidate list. Region comes from the staffer's posting and the collector is stamped by the phone; zero or ambiguous matches leave the draft in `needs_review`. Review reasons cover missing required facts, unknown region, no/unresolved staff, ambiguous match and invalid targets. `draft` = parsed/staffed/suggested; `needs_review` = a human must resolve something; `confirmed` and `discarded` are closed and immutable.

**Confirmation is one pure preview and the same apply.** `buildPromotionPreview` fills blanks, merges phone/e-mail lists, appends notes with a dated `[Field report <day>]` marker, and refuses a differing non-empty value unless the operator explicitly selects that change. It never renames region/client type/company by default. Existing customers are written through `master-data/service.ts#updateCustomer` with audit action `field-report-update`; additional answers are validated against the union of the customer's selected type schemas, and an answer for a field not on that customer is an error. New customers are refused when an exact/best match already exists (fuzzy needs explicit `allowFuzzy`); they land through the same upsert path with synthetic `FIELD-<draftId>` (the `zohoCustomerId` column is NOT NULL UNIQUE), the source client type, region and `zoneForRegion(region)`, audited as `field-report-create`; extras are validated before the insert so a bad answer cannot leave a half-created customer. Confirm is idempotent and a confirmed row cannot be discarded.

**Surfaces.** The Field Staff tab mounts `DraftInbox` plus per-staff activity cards (staff-scoped query); Sales Controller mounts the same inbox plus the pairing console and expense review. The Customer Drawer mounts read-only `FieldReportsCard` for confirmed reports. All three use `field-reporting/api.ts` and the shared `Drawer`, `ConfirmDialog` and paging primitives.

**Gates.** Viewing/editing a draft follows the sales/field scope. Draft discard and new-customer creation are sales-head/root; confirming an existing customer needs `canEditMaster` (sales-head/root or appointed `master-data-edit`). Capabilities are returned with the list/detail so the UI hides what the API will refuse. Customer search for field staff returns only the minimal picker fields and lives under `/api/field-reporting`, not the master-data surface.

**Known limits.** A phone visit never creates an enquiry, never auto-creates a customer, and does not import form media; the report stays a draft until a human confirms. Re-enabling any external form intake would mean rebuilding the source console, sources backend and ingestion branch — all deleted with their guards.

Guard `field-reporting`: phone identity mapping, mapping/region/date normalization, safe promotion, new-customer extras, draft integrity, no-form-source pins and the review/provenance mounts.
---

### 5.10 Field Logger pairing + city postings (mig 0228)

Field staff pair a phone like attendance (6-digit numeric code, single-use, 10
minutes, max 2 phones) but the console is the **Sales Dashboard**, not HR:
`modules/field-logger/pairing.ts` (codes · devices · postings) + `worker/routes/field-logger.ts`.
A sales head manages every region; a team lead manages the regions their roster
row covers (`campaigns/access#canManageRegion`, same as Manual push).
Issuing a code AND posting the staffer to one region + city is one console
action; the city must sit on the region's route (`routeFor(zoneForRegion)` —
the route JSON is the only list, canonical spelling stored).

Device tokens are namespaced `fl_` (attendance uses `fc_`): a token from one
family is refused by the other (`authenticateFieldDevice` fails closed on the
prefix, then hash, revocation, active `field_staff` seat). The phone door
(`/api/field-logger/{pair,me,unpair}`, `AUTH_EXEMPT`) returns device + member +
posting; visits/expenses read the posting on every call, so a re-posting
re-scopes the phone immediately. `FieldStaffPosting` is one row per member
(`memberId` UNIQUE). Phone visits (`POST /api/field-logger/visits`,
`modules/field-logger/visits.ts`) file into the same `FieldReportDraft`
pipeline with an identity mapping — region/city forced from the posting, the
collector stamped as staff, client search scoped to the posted city.
A worker-shim rule the pairing console learned the hard way: every model the
console/door touches needs its `D1PrismaClient` getter (`shared/d1-prisma.ts`)
or the route 500s on first touch while the gates still answer 401 — the guard
pins all five field getters. Flow e2e lives in
`scripts/field-logger-e2e.mjs` (23 checks against the bundled worker).
Daily expenses ride alongside (`FieldExpenseReport`, one/member/day, server
paise totals, `FieldExpenseReceipt` bytes in R2 `FIELD_RECEIPTS`, console
approve/reject-with-note, per-staff filter for the dashboard cards).
The Field Staff tab is region tabs (R1–R4 catalog) → the region's tour map
(`RouteMap`, Leaflet + OSM, hub + numbered stops, geo vendored from the India
route JSON) → one `StaffActivityCard` per staffer (posting + paired status,
cheap limit-1 counts, shared `DraftInbox` + expense queue on expand); the
legacy FieldVisit book is retired. The Customer Master audit trail already
reads like the CRM order panel (compact 6 + show-all, old → new) — pinned, not rebuilt.
The phone moved to its own website (`web/field-logger`, Vite + Pages, same
`fl_` token — pair screen, Client Visit tab, Expense tab); the in-dashboard
field mode was cut over on founder direction and the dashboard keeps only the
console. Guard `field-logger-pairing`.
---

## 6. Scheduled Execution & GitHub Actions Runners

### 6.1 The router

There is exactly one Cloudflare Cron Trigger, `* * * * *`, handled by `scheduled()` in `src/worker/cron.ts`. It does two things:

1. **Native work** — small, deterministic D1 jobs run inside the Worker with `ctx.waitUntil`.
2. **Dispatch** — `workflow_dispatch` to GitHub Actions for the heavy AI/linkedin/ingestion jobs, chosen by UTC minute alignment.

- Every gate uses `event.scheduledTime`, **never** `new Date()`: delivery can lag 1–2 minutes and a minute-aligned gate would drift or skip a slot.
- Workflow files have **no `schedule:`** of their own; the Worker is the only clock. `inputs.slot` tells a workflow which daily job family fired, and a manual run defaults to `all`.
- `GITHUB_ACCESS_TOKEN` missing = dispatcher disabled (logged, native jobs still run). Dispatch sends `User-Agent` (GitHub rejects without it) and never waits for completion.

### 6.2 Native jobs

Every native job runs all hours — there is no quiet-hours gate any more (Zoho retired 2026-12-16, see §6.3).

| Job | Fires |
| --- | --- |
| Notification sweep (`runNotificationSweep`) | every tick; no-op = one indexed read — round-the-clock escalation |
| Inbound poller (`pollGmail`) | `min % 5 === 0`; every enabled Gmail instance — Gmail has no push API |
| Email outbox (`processDueEmails`) | every tick, CAS-claimed, 10/tick, 5 attempts then dead |
| AI key health sweep | `min % 5 === 0` — telemetry must not sleep |
| Intake retry sweeper (`sweepStuckIntake`) | `min % 15 === 0`, last 24 h, ≤3 intakes/tick |
| Accounts thread maintenance | `02:30` UTC (08:00 IST) |
| Debtors reminder dry-run | `04:30` UTC (10:00 IST) |
| Device-call retention (`expireRecordings`) | `21:35` UTC |

The intake sweeper and the GH intake runner share the same claim keys (`enquiry:intake:claim:<id>` / `enquiry:intake:done:<id>`), so the two can never double-process an enquiry; a run that exits before writing a marker is exactly what the sweeper heals.

### 6.3 Dispatched workflows

| Workflow | Fires when | Jobs |
| --- | --- | --- |
| `cron-every-5min.yml` | `min % 5` (all hours) | `whatsapp-digest`, `whatsapp-autopilot`, `light-triggers` |
| `cron-every-30min.yml` | `min % 30` (all hours) | `email-brain-index`, `enquiry-intake-backstop`, `light-triggers` |
| `cron-daily-ist.yml` | 02:30 / 13:30 / 19:30 / 21:30 UTC | `baseline-freeze`, `data-retention`, `telecalling-distribution`, `morning-brief`, `eod-summary`, `linkedin-daily` |
| `db-backup.yml` | 22:00 UTC (03:30 IST), after retention | D1 export → verify → R2 (see §6.5) |

Daily slots in UTC → IST:

| Slot | IST | Job family |
| --- | --- | --- |
| `02:30` | 08:00 | telecalling distribution + morning brief |
| `13:30` | 19:00 | EOD summary |
| `19:30` | 01:00 | baseline freeze |
| `21:30` | 03:00 | data retention + LinkedIn daily (5 founder drafts) |

The former `15:30` (21:00 IST) telecalling deduction slot is retired: the region model has no individual holds, so there is no EOD deduction machinery. Starter stubs still answer `{retired:true}`.

**No quiet-hours gate** (2026-12-16). `isOpsWindow` and the `cron-every-15min.yml` dispatch are gone with Zoho: every due workflow fires, and a stale 15-min job can no longer hold a tick back. What used to run there — `crm` (the Zoho order sync) and `zoho-sent-analyzer` (the LLM estimate pass) — has no replacement because the CRM floor and the Analyzer now read D1.

### 6.5 Database backup & restore (2026-12-11)

The live database is the single Cloudflare D1 `waba-worker` (`45619af3…`); KV `CHAT_FILES` holds attachments/templates (regenerable cache lives in `CACHE_KV`), R2 `founder-os-call-recordings` holds 90-day call audio. **R2 `founder-os-db-backups` is the single home for backups** (private bucket; replaced the unverified cPanel cron story, which had no script/workflow/log artifact in the repo).

- **Schedule**: Worker cron router dispatches `db-backup.yml` (`workflow_dispatch` only, no `schedule:`) at **22:00 UTC = 03:30 IST daily**, after the 03:00 IST retention run.
- **Pipeline** (`scripts/db-backup-runner.js`): `wrangler d1 export --remote` → three gates → gzip+sha256 → R2 `daily/YYYY-MM-DD.sql.gz` + `latest.sql.gz` (+ `weekly/YYYY-MM-DD.sql.gz` on Sundays, `monthly/YYYY-MM-01.sql.gz` on the 1st, `yearly/YYYY.sql.gz` on Jan 1) with a JSON manifest beside each dump. Gates: (1) **structure** — dump trailer present, table count EQUAL to the live `sqlite_master` count, INSERT floor (`scripts/db-restore-sql.js#dumpStats`, 1 s); (2) **replay** — the dump is rebuilt in dependency order into a scratch SQLite file and `PRAGMA integrity_check` must be `ok` with the same table count (needs the `sqlite3` CLI; auto-skips where it is absent); (3) **drill (1st of month)** — the ordered SQL is imported into a scratch D1 (`waba-worker-drill-<ts>`), counted, then deleted. D1 hard-caps one SQL statement at **100,000 bytes**, and an export can contain rows over that cap (a large BLOB becomes a ~2× hex literal), so the drill imports a copy capped at 95,000 bytes (FK enforcement off, since a child may reference a skipped row) and reports the skipped rows in the manifest (`drill.oversized`; live 2026-12-12: 565 rows — 431 `EnquiryFile` blobs, 66 `Enquiry`, 66 archived, 2 `Setting`). That still proves the schema, views, triggers and 245k rows import; the oversized rows are a documented D1 import limitation, not a dump defect. Every step **streams** (chunked scanner, `createGzip`), and the workdir falls back to disk when `os.tmpdir()` is a RAM-backed tmpfs, so a 400 MB dump never costs 400 MB of RAM (`/tmp` on the dev WSL is 2.9 GB tmpfs). Sundays also snapshot KV `CHAT_FILES` values to `kv/YYYY-MM-DD.tar.gz`. R2 recordings are excluded by design (90-day lifecycle, low restore value).
- **Retention** (server-side R2 lifecycle, configurable; the script never deletes): the runner promotes a copy into `weekly/YYYY-MM-DD.sql.gz` (Sundays), `monthly/YYYY-MM-01.sql.gz` (1st) and `yearly/YYYY.sql.gz` (Jan 1) alongside the daily dump, then writes ONE bucket lifecycle policy derived from Setting `db:backup:retention` (`{dailyDays:14,weeklyWeeks:8,monthlyMonths:12,yearlyYears:5}` by default; `0` turns a tier off and drains it within a day). Defaults keep ≈14 daily + ≈8 weekly + ≈12 monthly + ≈5 yearly snapshots; `latest.*` is never expired. Daily/weekly windows are fixed-length; monthly/yearly are calendar-pinned in `scripts/db-backup-retention.js` (real month lengths and leap years, not a 30/365 approximation), re-derived each run so the cutoff advances exactly one month/year on the 1st / Jan 1. Retention is age-based: it guarantees "nothing older than N periods", not a strict newest-N count (±1 at a boundary). The runner reads the ladder from `GET /api/runner/backup-config` (SHARED_SECRET) so manual and cron runs agree; an unreadable Setting falls back to the compiled default rather than failing the backup, a lifecycle-sync failure is non-fatal (the previous, safer rules stay), and the applied windows are recorded in the manifest and shown on the Settings card.
- **Health**: every run writes Setting `db:backup:latest` (+ `db:backup:<date>`); `GET /api/settings` surfaces it as `preview.backup` and Settings shows the last verified dump (date · tables · MB · KV keys). A failed run exits non-zero (red Actions run) + posts to `SLACK_WEBHOOK_URL` when set.
- **Restore**: <24 h → `wrangler d1 time-travel restore waba-worker` (point-in-time, no dump needed). Older → **never** import the raw dump: D1's exporter emits a TRIGGER on the `MasterCustomer` VIEW before the VIEW exists, so `wrangler d1 execute --file dump.sql` always aborts with `no such table: main.MasterCustomer`. Rebuild it first with `node scripts/db-restore-sql.js <dump.sql> <ordered.sql> --max-bytes=95000` (data → views → triggers → indexes; the cap makes the file importable and prints the oversized rows it skipped), then create a scratch DB, `wrangler d1 execute <scratch> --remote --file <ordered.sql>`, verify counts, then promote. Rows whose single INSERT exceeds 100 KB cannot be re-inserted through D1's SQL API at all (Cloudflare's own import/export guide says splitting the row cannot help) — recover those from D1 Time Travel while inside its window, or re-create them from their source (attachments live in KV `CHAT_FILES`). KV → unpack the tarball over the namespace (`wrangler kv bulk put`), keys map 1:1 via the in-tar `keys.json`.
- **Drill (quarterly)**: restore the latest dump to a scratch D1, run `smoke-worker.mjs` + table counts against it, log the result. An untested backup is not a backup. GH secrets required on the repo: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (wrangler auth), `SLACK_WEBHOOK_URL` (failure alert; unset = red run only). Guard `db-backup` pins the slot, the dispatch-only workflow, the no-delete rule and the restore ordering.

One ingestion job rides this dispatch: `ingestion-batch` in the 5-minute workflow (processes staged `batch` rows), serial and never calling an outside provider itself. Gmail polling is native Worker cron, not a GitHub job (see §9.4).

### 6.4 Runner conventions

- Every runner is `scripts/<job>-runner.js` and imports `scripts/runner-lib.js`: env validation, `workerRequest(path, {method, body, timeoutMs})` with `Authorization: Bearer ${SHARED_SECRET}` (default 90 s), and AI access **only** through `POST /api/ai/complete`. No runner holds an AI key.
- Runners write through `/api/runner/*` only. That surface is 27 secret-gated endpoints (the three ingestion ones live in `worker/routes/integrations-runner.ts`); adding one means adding it to a runner route module, not opening a new public path.
- Long jobs are resumable/idempotent: marker rows or `Setting` claim keys, one row per unit, and a re-run must not duplicate.
- A failed run must exit non-zero so GitHub marks it red; swallow-logging a failure is how a silent stall happens.

---

## 7. Frontend Architecture

### 7.1 Shell and routing

- One static route: `src/app/page.tsx`. Every view is a History-API path parsed by `hooks/useHashRoute` (`/session`, `/session/<slug>`, `/automations`, `/leave`, …), so the export never needs a page per view.
- `components/layout/nav.tsx` is the single nav list (`NAV_ITEMS`, 13 entries: session, workspace, automations, notifications, integrations, delegation, leave, chat, briefing, whatsapp, email, settings, admin). `VIEW_TYPES` drives the `page.tsx` switch, and guard `view-wiring` fails if the two lists disagree — a nav entry without a rendered branch and a default export is a blank page, not an error.
- `auth/permissions.ts#canView` is fail-closed (unknown view = denied) with a slug→scope fallback; the server remains the authority. An unknown path lands on `/automations`; a viewer denied the current view is moved to the first accessible one, and only a viewer with nothing granted sees “Access pending”. Admins land on `/automations`, everyone else on `/session`.
- Legacy `/automations/<slug>` and absorbed slugs redirect once with `replace` to `/session/<canonical>` — no back-button trap. `ViewAsBanner` and an identity `key` on the shell make impersonation visibly read-only.

### 7.2 Workspaces

- `GET /api/session/workspaces` returns the viewer's catalog (server-filtered, ordered). The catalog is `modules/workspaces/catalog.ts` (22 slugs; 20 render, 2 headless providers: `telecalling`, `master-data`); `workspaces/aliases.ts` mirrors the alias table and guard `workspace-catalog` fails on drift. The root `/automations` registry console lists every registered automation **except** the headless providers, so it shows only real dashboards.
- Registry cleanup (2026-12-13, mig 0226): the orphan/retired automation rows `zoho-sent-analyzer` (Analyzer), `whatsapp-digest`, `email-brain-index`, `morning-brief`, `eod-summary`, `telecalling-enquiry-to-dpp`, `neodove-telecaller-report` and `dpp-prices-dashboard` were deleted (three also dropped from `registry-worker.ts` RULES, so boot cannot re-create them). Their GitHub-Actions runners called `/api/runner/*`, never `/api/trigger/*`; the `zoho-sent-analyzer` / `crm` runners were deleted with the provider on 2026-12-16, the local Analyzer and the Dispatch floor live inside the Sales workspace.
- Registry visibility (2026-12-13): `REGISTRY_HIDDEN_SLUGS` (six background jobs + nine secondary dashboards) keeps those automations registered and running while hiding them from `GET /api/automations`, which is the single source for both the `/automations` console and the Users & Permissions dashboard/scope picker. Visibility only — nothing is deleted, and `/session` still opens the ones that own a dashboard.
- Registry cleanup (2026-12-16, mig 0247): the stale `enquiry-procurement` row ("Sourcing Queue (Pre-Sale Vendor Rates)") was deleted. Mig 0245 hard-renamed the workspace to `procurement-panel` (scope stayed `procurement`), leaving the old row with no RULES entry and no renderer — a dead block in `/automations`. The live Sourcing Queue is a tab inside Procurement Panel (`/api/enquiries?view=procurement`), untouched by this delete.
- Rendering: `workspaces/registry.tsx` maps slug → lazy `dynamic()` component; any slug without an entry falls back to the generic `SheetAnalysisDashboard`, so a new automation with `data()` returning `{meta:{analysis:'sheet'}}` gets a dashboard for free. A new dashboard = one catalog entry + one `dynamic()` line + one `RENDERERS` entry.
- Dashboards are host-agnostic: they fetch through `workspaceDataUrl(slug)` and navigate through `useWorkspaceHost().navigate`, never a prop chain or a hardcoded `/api/automations/...` URL. The same component mounts under `/session` and the `/automations` registry console.
- Scoping is server-owned (`modules/workspaces/scoping.ts` + `resolvers.ts`); routes never branch on `if (slug === …)`. Public data is `telecalling` only.
- Known gap (documented, unchanged): the generic workspace data route has no per-slug permission check for the remaining providers, so any signed-in user can read another provider's payload. The Samarth/Sahil overviews depend on that today; tightening it needs a server-side overview aggregator first.

### 7.3 Data, live updates and UI primitives

- All HTTP goes through `api/client.ts` and per-domain hooks (`src/<domain>/api.ts`, `hooks/use*`). Components never call `fetch` directly; the `fe.raw_fetch_api` count is ratcheted down, never up.
- Live data: `hooks/useLiveData.ts` exports `useLiveQuery`, `useLiveDashboard`, `useLiveEvent`, `mapRowInLists`, `patchRowInLists` and `useOptimisticMutation` (paint the optimistic row, roll back on error). `loading` renders a skeleton; `refreshing` never blanks an existing list. A `deps` change keeps the old payload until the new one arrives, with a `seq` guard so only the newest response paints.
- Lists use `hooks/usePagedQuery` + `lib/paging` + `components/ui/Pager` + `ChangesBanner`; a live write surfaces as “N new changes”, never a reload under the cursor.
- Shared primitives are mandatory first stops: `components/ui/*` (Modal, ConfirmDialog, Drawer, Popover, SearchSelect, DateRangePicker, Pager), `lib/format.ts` (one money/date formatter home, guard `format-canonical`), `workspaces/*`, `hooks/*`.
- **Overlays own one layer.** Any `fixed inset-0` root is wrapped in `OverlayPortal` and paints on `OVERLAY_Z` (`components/ui/Overlay.tsx`); menus that open *on* an overlay use `OVERLAY_TOP_Z`/`OVERLAY_PANEL_Z`. `position: fixed` alone does not escape an ancestor stacking context — `.animate-fade-in` keeps one via `animation-fill-mode: forwards`, which is how the Sales tab bar (`z-20`) ended up painted over an open quotation drawer. Nothing outside `Overlay.tsx` may hard-code `z-[200+]`; guard `overlay-layering`.
- Domain mirrors: `frontend/src/<domain>/{queue,lifecycle,normalize,pricing,filters}.ts` mirror backend predicates and **must** reference the backend path in a `mirror:` comment; each has a guard. Money math mirrors come first.

### 7.4 Build, export and deploy artifacts

- `next.config.ts` uses `output: "export"` in production (`images.unoptimized`), and rewrites to `localhost:5000` only in dev. Production and dev builds MUST use webpack (`next build --webpack`); Turbopack drops nested dynamic chunks and OOMs in dev.
- `scripts/prebuild.mjs` clears `out/`. `scripts/postbuild.mjs` then: removes `out/404.html` (its presence disables the Pages SPA fallback) and fails if it survived, fails if `out/index.html` is missing, fails if any asset `index.html` references is absent, fails if more than one `webpack-*.js` runtime exists, and generates `out/sw.js` with a content-hash `VERSION` (never a timestamp).
- `public/_redirects` ends with `/*    /index.html   200`, so a refresh on any deep link serves the shell while `/api/*` still reaches the Pages Function. Guard `pages-spa`.
- `scripts/deploy.mjs` builds, publishes with `wrangler pages deploy out --project-name founder-os-frontend`, then asserts `/`, `/automations`, `/leave`, `/session/leaderboard`, `/crm` return the shell, `/api/status` returns JSON, and `/404.html` is not Next's page. Never publish `out/` by hand.

### 7.5 Frontend invariants

- A view is reachable only if `canView` allows it **and** the server serves its data; client-side gating is UX, never security.
- New UI reuses `components/ui` and `lib/format`; no forked per-department boards (the Accounts↔Digital-Marketing task boards are the known debt to generalise, not copy).
- Components hold staged state and render; data fetching and mutations live in hooks; no business predicate is re-derived inline when a mirror module exists.

---

## 8. Code Discipline, Guards & Deployment

### 8.1 Layering and file discipline

- **One file, one job, ≤400 lines.** Split before growing. The module shape is `types` · `parse` · `queues` · `scopes` · `redaction` · `update` · `routes` · `store`; `src/modules/enquiries/` is the reference.
- `pure.ts` is synchronous and I/O-free (importable without a DB or network); `io.ts` owns DB/cache/network. Split by extraction + re-export, never by rewrite.
- Route handlers are thin: `readBody` → viewer/scope → module call → store → broadcast. Business logic lives in `src/modules/*` or `src/automations/*` so both runtimes share it.
- `src/routes/` (Express) is **frozen**. New endpoints are Worker-only. Shared modules stay dual-runtime; `scripts/build-worker.mjs` redirects Node-only imports to `*-worker.ts` twins (`config`, `logger`, `prisma`, `sse`, queue service, automation registry, rate-limit store, sheets, scheduler, WhatsApp controller, `crypto`, `fs`, `path`). A shared module that imports `fs`/`crypto` directly breaks the Worker build.
- Mirrors are named, commented (`mirror:` + backend path) and guarded. A mirror without a guard is a future divergence.
- One change = one concern. Docs move with code: an `AGENTS.md` line and the matching `architecture.md` section in the same commit.

### 8.2 Duplication ratchet

`node scripts/dup-audit.mjs .` reports cross-file clone counts. `scripts/guards/rewrite-ratchet.test.mjs` compares them to `scripts/guards/rewrite-baseline.json` and fails on regression. When a change removes duplication, lower the baseline in the same commit and record it in `docs/rewrite-log.md`; the ratchet never goes up.

### 8.3 Guards (one table; names are the test file stems in `scripts/guards/`)

| Guard | Locks |
| --- | --- |
| `accounts-access` | Any Accounts-access viewer sees every taskbar section + thread; no lane filtering; Controller/Sync year admin-only; payment writes accounts-only. |
| `accounts-thread` | FY window; one row per task × lane; a missed day stays Not done; 02:30 UTC maintenance. |
| `ai-pool-controls` | Persisted `enabled` filters and health thresholds; auto-disable never auto-recovers. |
| `api-errors` | One JSON `onError` contract; the frontend names the HTTP status when the body is not JSON. |
| `chat-root` | Root is filtered from members/DMs/messages; one shared name index. |
| `core-quote-queue` | Ready-to-quote / open / stale predicates mirror BE↔FE; prefill = management price, never vendor/markup. |
| `core-quote-document-parity` | Line + totals money identical BE↔FE in both GST modes; the document prints the shared template. |
| `core-quote-accept-so` | Accept → one unscheduled local SO; replay → claim → batch → release order; sync skips `localCreatedAt`. |
| `core-quote-edit-rules` | Editable until the client answers (draft/issued/sent); transition matrix; line validation; EST/SO number formats. |
| `quote-analyzer` | The Analyzer reads `/api/core-quotes` + `core-quotes` events (never `/api/estimates` or the `automation` firehose); the model is pure. |
| `sales-org` | Business-unit catalog (mig 0244): additive + re-runnable seed, one active default, per-unit template fallback, agent-chosen enquiry BU (estimate link fills only a blank), BU chips on every Sales view. |
| `sales-panels` | Procurement/Management panel merge (mig 0245): `procurement-panel` hard rename + headless product-line, tiered catalogue capability + concluded lock, Sales Rate + change requests, price chat, history sort/date window. |
| `crm-cache-shape` | Cached floor rows stay JSON-safe (the `Map` → `{}` incident). |
| `crm-cash` | Cash ledger is floor-only; every verb gated root/admin + `crm` + `dispatch` + `accounts`. |
| `crm-lifecycle` | Dispatch-floor counters/validators, both invoice-gate states. |
| `customer-district` | District column, state-aware filters, drill path. |
| `d1-parity` | The D1 shim registries cover every Prisma model (the `Core*` allowlist is the documented gap). |
| `debtors-as-of` | Point-in-time rebuild maths; historical is read-only. |
| `debtors-performance` | Region-wise period roll-forward (opening/invoiced/collections/closing) + period params + FE wiring. |
| `debtors-import-batch` | Bulk `db.batch()` writes, idempotent upserts, resumable cursor. |
| `debtors-invoice-sort` | Trailing-segment numeric compare; stacking appends; finite result. |
| `debtors-top-picks` | Temporary manual pin contract. |
| `employee-display-name` | Legal / character / designation per employee, one rule; character + designation alone, legal on slips. |
| `hr-controller-delete` | A document requirement is deleted, not archived, and only while nothing is filed under it. |
| `enquiry-agent-resolve` | Lead chips resolve through the roster view and the HR second pass. |
| `enquiry-known-rates` | Privileged known-rates picker and `product-rates` payload shape. |
| `enquiry-rate-unit` | Management-only sales-facing rate unit (text, capped, echoed writes pinned). |
| `enquiry-loop-ask-kinds` | Which desk may raise which ask kind. |
| `enquiry-media-removal` | Removal markers survive write scrubbing. |
| `enquiry-procurement-ownership` | Pending predicate until “Enquiry Concluded”; late-quote reopen; anonymous sales brief. |
| `enquiry-query-bypass` | A bypassed item never holds a loop open. |
| `enquiry-bypass-loop` | A bypassed line settles its open ask; queues ignore stranded asks; bypass metadata survives D1 sanitize. |
| `enquiry-rates-union` | Decided-means-done normalisation. |
| `enquiry-region-writeback` | Attribution writes back only on manual override or exact match. |
| `enquiry-sent-revision` | Appending work to a sent/concluded row reopens it. |
| `enquiry-sources` | Source list parity; a marketing lead needs a channel. |
| `enquiry-spec-flag-reply` | A spec flag clears only on the sales send (one Corrected spec box: the text is the new spec AND the reply; attachments optional), never on a field edit; the closed record shows asked + reply in full, no hover-only truncation. |
| `enquiry-threads` | Desk/channel/category visibility, inbox lenses, attachment rules. |
| `estimates-movement` | Range normalisation, `R1–R4`-only buckets, aggregation windows. |
| `format-canonical` | One money/date formatter home; legacy copies stay byte-equal. |
| `gateway-js-parity` | `scripts/ai-gateway.js` keeps the shared pool semantics. |
| `gateway-pool` | Pool parsing, strategy rotation, sticky pin, 429/401 handling. |
| `hiring-kit` | Three document kinds + one cleaned video URL. |
| `integrations` | Connector catalog, hashed tokens, optional HMAC, mapping-as-data, dedupe. |
| `kyp-schema` | Generated catalog pair, JSON invariants, spec validator, preview/confirm/batch titles. |
| `ledger-collapse-parity` | `TelecallerScoreEvent` became `core_credit`; no second table, no flip flag. |
| `list-paging` | 50/page standard, server totals, the documented unpaged exceptions. |
| `live-transport` | The Pages Function returns a `101` upgrade verbatim. |
| `management-access` | Management Review scope gate. |
| `master-data-core-parity` | `MasterCustomer` became `core_customer`; single-table reads + tombstone writes. |
| `master-customer-schema` | Multi-type union schemas, typed answers, BE↔FE typecheck parity, Controller authoring. |
| `master-export-import` | Root-only data transfer, default 22-field export, presence-gated import, protected stores. |
| `no-mis-role` | MIS stays retired; ex-MIS endpoints are root-only. |
| `notifications` | Rule contract, dedupe key, levels, core-only delivery. |
| `notifications-dashboard` | Console shape, gates and selector rules. |
| `org-access` | `canManagePerson` rules and the implied-scope bundle parity. |
| `org-chart-edit` | Top/head rules, cycle and seat checks, position standards. |
| `org-chart-parity` | The D1 chart seed equals `organization.json`. |
| `org-sales-head-anchor` | The sales-head anchor seat stays where the chart says. |
| `pages-spa` | No `out/404.html`, one webpack runtime, every referenced asset present, `_redirects` intact. |
| `position-workspace` | `/workspace` + `/session` person previews stay root/dev-only; staff sheets unchanged. |
| `queue-mirror` | Backend ↔ frontend queue predicates agree on a shared fixture corpus. |
| `rewrite-ratchet` | Duplication never exceeds the baseline. |
| `sales-board-cache` | Board cache key, revisions, drill isolation; the client-type matcher reads the Customer Master as one lean query (never the paged list — 84 s sales-head board, 2026-12-08). |
| `sales-range` | Custom range validation and the resolved-period cache token. |
| `sales-redaction` | Sales never receives vendor or margin fields. |
| `sales-staff-single-master` | The HR employee row is the sales profile; `Telecaller` is a view. |
| `stock-queue` | Backend ↔ frontend stock predicates (status, reorder, MOQ suggestions) agree on a shared fixture corpus. |
| `view-as` | Root-only, never root→root/self, read-only while `actingAs` resolves (stale cookie cleared, never enforced), single overlay point, audit row. |
| `view-wiring` | Every `NAV_ITEMS` view has a mounted branch with a default export. |
| `workspace-catalog` | Catalog, aliases and derived slugs match the frontend mirror. |
| `workspace-scoping` | Per-workspace scoping lives in `scoping.ts`, never in a route. |

### 8.4 Verification

| Check | Command |
| --- | --- |
| Guards (CI) | `node --test "scripts/guards/*.test.mjs"` |
| Core lock | `node founder-os_backend/scripts/core-guard.mjs` |
| Worker build | `cd founder-os_backend && node scripts/build-worker.mjs` |
| Smoke (no DB/AI) | `cd founder-os_backend && node scripts/smoke-worker.mjs` |
| Backend types | `cd founder-os_backend && npx tsc --noEmit` — gate is **no new** errors |
| Frontend types | `cd founder-os_frontend && npx tsc --noEmit` |
| Frontend build | `cd founder-os_frontend && next build --webpack` |
| Duplication | `node scripts/dup-audit.mjs .` |
| Data parity | `scripts/workspace-parity.mjs`, `scripts/route-parity.mjs`, `scripts/session-e2e.mjs` |
| Browser | `scripts/e2e/` |

Guard CI (`.github/workflows/guards.yml`) also runs the Worker build on every push/PR, so a Node-only import in a shared module fails before deploy.

### 8.5 Deploy (standing policy: deploy immediately, backend first)

1. Run the checks above; the pre-commit hook runs `core-guard.mjs` and is never bypassed (`--no-verify` is forbidden).
2. Backend: `cd founder-os_backend && node scripts/build-worker.mjs && node scripts/smoke-worker.mjs && npx wrangler deploy`.
3. Frontend, only after the backend is serving: `cd founder-os_frontend && node scripts/deploy.mjs` (build → publish → deep-link assertions).
4. Live check: `curl -s https://<worker>/health` and `/api/status`; open the affected view and confirm the write took.
5. Never `source ../.env`; read only the variables a command needs (`grep`/`cut`), because the file's shell content is not safe to execute.

Migration order matters: apply the SQL before deploying code that reads the new column, and never edit an applied migration — add the next number (the commit relies on the numbering, the lock and the review trail).

### 8.6 Reporting a change

Every task ends with: `Reused · Added (why) · Removed · Moved to shared · Verified by · Deployed · Follow-ups`. Removed items must be gone from `rg`; a follow-up that needs a founder decision (money, access, data deletion) is stated, not silently taken.

Core changes take the slow path: propose in `docs/core-change-requests/<date>-<topic>.md`, get human review, then `node scripts/core-guard.mjs --sign` **by a human** (the signature records `signedBy`, `signedAt` and the file hashes).

---

## 9. Unified integration gateway & ingestion (mig 0183)

Before this, every outside service had its own door and its own credential story (`sent_estimates.txt` + a coupled Zoho analyzer, a per-portal script, a WABA client reading env). §9 replaces that with **two** primitives: one outbound facade, one inbound staging table. Migration `0183_integrations_and_ingestion.sql` creates `hlp_integration_instance` and `hlp_ingested_data`; the hub from mig 0180 (§5) keeps its own nouns (`IntegrationConnector`/`IntegrationSource`/`IntegrationEvent`) and is **not** replaced — its console is gone, so `/integrations` is the v2 gateway workspace and the 0180 hub is API-only.

### 9.1 Outbound: `call(provider, { instanceKey })`

```ts
const zoho  = await call('zoho', { instanceKey: 'dpg' });  // an account, by key
const indiamart = await call('indiamart');                // that provider's only enabled account
const ai    = await call('openai');                            // thin adapter over §4.1
```

- **Address** = `(provider, instanceKey)`; `hlp_integration_instance` is UNIQUE on that pair and holds `label`, `enabled`, `deliveryMode`, `baseUrl`, `configJson` and `encryptedSecrets` (AES-256-GCM, `VAULT_KEY`, falls back to `SHARED_SECRET` with one warning). Secret values are never returned by any route — the console sees only `secretKeys`.
- **There is no default account (mig 0194)**. An instance IS a named account: `label` is the operator's name for it (2–60 chars, unique per provider, case-insensitive) and `instanceKey` is the slug minted at create (`^[a-z0-9][a-z0-9_-]{1,39}$`) and **immutable afterwards** — live webhook URLs encode it, so renaming a key would silently 404 a customer's push. Ten portal accounts are ten rows, ten keys, ten endpoints; `PATCH` refuses a key change (400 "account key is permanent").
- **Providers are data**: `modules/integrations/manifest.json` (v2.0.0) is the ONLY provider list — 18 providers with `category`, `direction`, `configFields`/`secretFields` (`type`, `required`, `requiredWhen`, `options`, `defaultValue`), `outbound.operations` and `inbound` (`transport`, `allowedDeliveryModes`, `challengeGet`, `verification`, `idempotencyKey`, `fieldMap`, `normalizeQueryToBodyOnGet`, `poller`, `liveEvent`, `quietHoursIst`). `manifest.ts` imports the JSON and hydrates it (flat legacy `fields`, `supportsWebhook`, `webhookPath`, `defaultDeliveryMode`); adding a provider = JSON entry + adapter registration, never an edit to a list. `openai` is a facade over §4.1 (`instanceRequired: false`, falls back to the global pool).
- **Resolution** = manifest → named row (`int:inst:<provider>:<key>:<rev>`, 300 s, `cacheRevs(['integrations'])`) → decrypt → `adapter.connect(instance)`. A named key must exist (404 "has no account named …") and be enabled (409). An OMITTED key resolves the provider's enabled accounts via `int:insts:<provider>:<rev>`: exactly one wins; **two or more is a 400 that lists their labels** ("name one of: …") instead of guessing; zero is a 404 ("has no account connected — add one in Integrations"), except providers with `instanceRequired: false` (`openai`), which fall back to the AI pool. The webhook door maps those resolution errors to 404 so a provider never retries a request we cannot route. Unknown provider 400.
- **Auth per provider**: Zoho OAuth2 (cached `Token` `source = zoho:<instanceKey>`, refresh on expiry/401) OR `authMode: raw_headers_bridge` (parses `secrets.rawCurlHeaders` — JSON, `-H 'k: v'` lines or `k: v` — and sends them verbatim); Gmail OAuth2 cached `gmail:<instanceKey>`; WhatsApp wraps the WABA client with `config.phoneNumberId`/`secrets.accessToken`; OpenAI rotates `secrets.apiKeys` (comma/newline separated) against `config.baseUrl`/`config.model` with `embed()`; Google Maps uses `X-Goog-Api-Key` + per-call `X-Goog-FieldMask` (`places:searchText`, Routes `directions/v2:computeRoutes`); Google Search uses `key`+`cx` with optional `config.baseUrlOverride`; `custom` + portals support `bearer|custom_header|basic|query_param|none`. Runners never see client secrets — `GET /api/runner/integrations/resolve?provider=zoho` returns a fresh token.
- **Webhook URL** comes from `resolveWebhookUrl(origin, provider, instanceKey)` (manifest path + the account's key) and `GET /api/integrations/instances` returns it per row (`webhookUrl` + `source`); the console prints and copies the per-account URL, never a shared one.

### 9.2 Inbound: one door, one staging table

| Provider | Path |
| --- | --- |
| any `inbound.supported` provider (Zoho, WhatsApp, portals, Meta/LinkedIn/Telegram, Google Forms, custom) | `POST /api/webhooks/<source>/<instanceKey>` (the bare `/<source>` form still works while exactly one account is enabled) |
| providers with `inbound.challengeGet` (Meta handshake) | `GET /api/webhooks/<source>?hub.mode=subscribe…` (echoes `hub.challenge` when `hub.verify_token` matches `config.verifyToken`/`secrets.webhookVerifyToken`) |
| GET-only portals with `normalizeQueryToBodyOnGet` | the query string is normalized to a JSON body before verification |

Order is fixed and guarded: manifest lookup (404 when the provider is not an inbound provider) → resolve the named instance (404 if absent or ambiguous) → `verifyInbound(provider, …)` over the **RAW body** (401; `hmac` = `x-hub-signature-256`/`x-ingest-signature`, bare hex/base64/sha1 accepted; `field_match` = e.g. Justdial `parentid`; `optional_header_token` = Zoho/Telegram/Google Forms push tokens; `none`) → `INSERT OR IGNORE` into `hlp_ingested_data` → 202.

- `deliveryMode` is the **instance's** choice. `realtime` processes in `executionCtx.waitUntil` and broadcasts `enquiries` + `integrations`; `batch` leaves the row `pending` for the 5-minute runner. Both answer `202` in milliseconds, so a slow mapper can never make a provider retry a row already stored.
- Dedupe is the partial UNIQUE `(source, externalEventId) WHERE externalEventId IS NOT NULL`; `extractIdempotencyKey` reads the manifest (`path` e.g. WhatsApp `messages.0.id`, `composite` e.g. Zoho `estimate_id`+`last_modified_time`, `config_path`, with optional prefixes). A duplicate answers `duplicate: true` and is **not** reprocessed. `eventType`/`liveEvent` also come from the manifest.
- `status` lifecycle: `pending → processing → processed | pending(retry) → dead_letter` after 3 attempts. A `processing` row older than 15 minutes is reclaimable (a Worker that died mid-flight). `replay` on the console resets a row and re-runs it immediately.
- Raw body is capped at 256 KB (413), stored verbatim in `rawPayload`; `Authorization`/`Cookie` headers are stripped from `headersJson`.

### 9.3 Processing (the only writer)

`modules/ingestion/processor.ts` maps + routes a staged row; `mappers/` is pure. `mapperFor(source)` picks the specialized mapper (`whatsapp`, `zoho-estimate`, `gmail`, portals/social/forms/custom groups) and otherwise falls back to `genericMapper(provider)` — a manifest-driven lead/message mapper (flat / `data.*` / `fields[{label,value}]` / Meta `entry[].changes[]` shapes, `fieldMap` first then fuzzy aliases). Every `inbound.supported` provider therefore has a mapper by construction.

| Canonical | Destination | Rule |
| --- | --- | --- |
| `lead` (portals, forms, Gmail, social lead ads, custom) | `Enquiry` via `enquiryCreate` | Server-side intake, never a core write. Dedupes by `contactPhone` (normalized `+91…` or bare 10 digits) → links the existing enquiry instead of duplicating. `source='B2B'`, `sourceLead='<provider>[:key]'`. **Halted by default (2026-12-03)**: Setting `enquiries:integration_intake` (`on|off`, default `off`) is read by `processor.ts#intakePaused` ABOVE `routeLead`; while off the row is `processed` with `normalizedJson.skipped='intake_paused'` — nothing is created, nothing retries, nothing is lost, and re-enabling never back-floods. Manual (`POST /api/enquiries`) and field-staff leads never pass this gate. |
| `message` (WhatsApp, Messenger/Instagram DM, Telegram) | `Message` | `wahaMessageId = 'wa:<wamid>'` (or the channel's event id) is UNIQUE, so a provider retry is a duplicate success, not a dead letter. |
| `estimate` (Zoho) | link only | Normalized into `normalizedJson`, `coreRefId = estimateNumber || externalId`. The `Estimate` row itself stays owned by `scripts/zoho-sync/persist.js` — one writer for org/status rules (core lock intact). |
| status callbacks / pings | none | `processed` with no `coreRefId`; never routed to a domain table. |

### 9.4 Runners & schedules

- `scripts/ingestion-batch-runner.js` (job `ingestion-batch`, 5-min workflow, serial group): `POST /api/runner/ingestion/claim {mode:'batch'}` → rows, then `POST /api/runner/ingestion/ack {results:[{id}]}`. The **ack** runs `processIngestedRow` server-side, so the mapper never leaves the Worker. A runner that dies leaves `processing` rows that the 15-minute stale rule reclaims.
- Gmail is the ONLY 0183 ingester poller (`modules/ingestion/gmail-poll.ts`, native Worker cron every 5 min, all hours): enabled Gmail instances are listed, the Gmail adapter lists inbox messages since the `lastPollAt` cursor, and each message is staged through `insertIngested` (idempotent on the Gmail message id). Every other 0183 inbound provider is webhook-only — there is no portal poller and no generic `pollUrl` fetch loop.
- **The Zoho Books estimate sync is retired** (2026-12-16). `zoho-sent-analyzer`, `crm-runner`, `zoho-sent-runner`, `scripts/zoho-sync/` and `cron-every-15min.yml` are deleted: Sales reads local quotations, the Analyzer reads `/api/core-quotes`, and the CRM floor runs on `CrmSalesOrder`/`CrmSoItem` in D1. Nothing polls the provider, so there is no quiet-hours gate. The `zoho` entry in the integration manifest stays as an inbound webhook provider (push, not poll) and the saved curl exports under `founder-os_backend/zoho_sent/` remain only until the Estimate-table consumers are repointed.
### 9.5 Console (root-only, /integrations)

The gateway console is the routed `/integrations` workspace (`views/integrations/IntegrationsDashboard.tsx` → `components/integrations/`), NOT a Settings tab. Four views over one manifest payload:

- **Overview** — provider/account/queue/dead-letter KPIs, coverage by category, event ledger and source activity derived from `GET /api/integrations/instances`.
- **Connections** — all 18 manifests as cards carrying the provider's **real brand mark** (`founder-os_frontend/public/integrations/<provider>.svg|png`, monogram fallback on a broken file) and searchable by provider OR integration name. A card shows active/total integrations, last activity and a one-click endpoint copy only while the provider has exactly one. The provider drawer lists its named accounts — each with its OWN endpoint + copy, an `Enabled` switch (no star, no "default"), Test/Edit/Setup/Delete — and **New integration** asks for the operator's name, previews the derived permanent key and URL, then saves.
- **Activity** — the paged `hlp_ingested_data` ledger (source/status/mode filters, whole-table search), raw-vs-normalized **EventDrawer** with headers, and confirmed Replay against the current mapper.
- **AI providers** — the BYOK pool now lives here instead of Settings: the same `AiGatewayPanel` (provider + key toggles, health policy, live pinned-key playground) plus the `ai:strategy` control (`PUT /api/settings/ai:strategy`, `least-used-first` | `round-robin`). `openai` appears in Connections but its card routes to this tab; `SettingsDashboard` no longer mounts the panel (one owner, Setting `ai:providers` unchanged).

The FE mirrors `manifest.ts#validateInstancePayload` client-side (`gateway-pure.ts`); the server re-validates `required`+`requiredWhen` on every save. The legacy 0180 hub remains API-only (no UI): its `/api/ingest/:sourceId/:token` door and tables are untouched for compatibility.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/integrations/manifest` | provider manifests (fields, secret names, webhook path) |
| `GET/POST /api/integrations/instances` · `PATCH/DELETE /api/integrations/instances/:id` | list/upsert/delete (secrets merged; `''` clears a stored key) |
| `POST /api/integrations/instances/:id/test` | adapter health probe |
| `GET /api/integrations/ingested[/stats]` · `GET /api/integrations/ingested/:id` | paged staging log + counts + one raw/normalized row |
| `POST /api/integrations/ingested/:id/replay` | re-stage + reprocess |
| `GET /api/runner/integrations/resolve` · `POST /api/runner/ingestion/claim` · `POST /api/runner/ingestion/ack` | runner surface (`requireSecret`) |

All console paths are root-gated (`adminGuard`); `/api/webhooks/` is in `AUTH_EXEMPT` (the HMAC is the credential) and in `LIVE_NO_AUTO` (the door broadcasts typed events, never a generic `data-changed`).

**Ops.** Apply before deploying: `wrangler d1 execute waba-worker --remote --file migrations/0183_integrations_and_ingestion.sql`, then (2026-12-02, named accounts) `… --file migrations/0194_integration_named_accounts.sql` — it drops `isDefault` + its index and backfills empty labels as `<provider> <instanceKey>`; keys are never rewritten, so every existing webhook URL keeps working. Rotating `VAULT_KEY` makes existing ciphertext undecryptable — re-enter the instance secrets afterwards.

Guard: `scripts/guards/integrations-ingestion.test.mjs` (tables/indexes, shim registration, manifest v2 schema + adapter/mapper parity, verify-before-stage, processor never writes `core_*`, quiet hours, runner/workflow wiring, console mount) + `scripts/guards/integrations-accounts.test.mjs` (mig 0194 drop/backfill, no `isDefault` in code or schema, name uniqueness + permanent key, ambiguity is an error, every provider has a vendored brand file + glyph entry, AI pool mounted only in Integrations).

**Manifest provenance.** The replacement implementation's original v2.0.0 payload was not in version control (the file was deleted before the first commit and `prompt.md` carried a paste placeholder). The checked-in `manifest.json` is a reconstruction from the written spec; the loader validates generically, so swapping in the founder's canonical JSON needs no code change — run the guard afterwards.

## 10. Attendance device punch — pairing + QR/GPS check-in inside HR (mig 0224)

The founder retired the standalone `Attendence_System` app (2026-12-09): *"I do not want a separate dashboard for the HR … all the pairing login along with the attendance checking should happen inside the HR dashboard under attendance dashboard section."* So the employee surface is **this** Pages app in device mode and the console is **HR → Attendance**, modelled on the Auto Dialer's pairing code (Sales Controller issues a code → the agent's phone binds itself).

**Layout.** `HR → Attendance` is one tab strip — **Records · Office QR · Devices**. Records is the long-standing editable month grid (`HumanResourcesAttendance`) with a `📍 HH:mm` chip per punch; Office QR sets the single office site and prints the rotating QR; Devices issues/voids pairing codes and lists/pairs/revokes phones.

**Tables (mig 0224).** `AttendanceSite` (one row: lat/lng, `radiusM` 20–5000, `accuracyFloorM` 10–500, label, timezone), `AttendanceQr` (the live office token; rotating one leaves exactly one `active` row), `AttendancePairingCode` (6 digits, `expiresAt` = +10 min, single use, `consumedAt`), `AttendanceDevice` (`tokenHash`, `memberId`, `label`, `lastSeenAt`, `revokedAt`), `AttendancePunch` (date, `kind` in|out, IST `time`, lat/lng/accuracy, `distanceM`, `qrId`, `deviceId`), `AttendanceQueueOutbox` + `AttendanceQueueEvent` (at-least-once delivery). `HumanResourcesAttendance` is still the ONE attendance record — the punch tables are **evidence**, never a second write.

**Pairing.** `POST …/attendance/pairing-codes` → 6 digits shown once on the HR screen. The code is **digits only** (`randomDigitCode` in `modules/device-calls/tokens.ts`, rejection-sampled so every digit is even) and the phone's field is a numeric keypad (`type="tel"` + `onlyDigits`), so an issued code can always be typed — the dialer's alphanumeric `randomPairCode` is never used here (founder report 2026-12-10). The phone posts them to `POST /api/attendance/pair` with a device label and receives an `fc_*` token, stored in `localStorage` (`fos.attendance.device`) and sent as `Authorization: Bearer`. Only the **hash** is stored. One employee per device, **max 2 phones** (`MAX_DEVICES_PER_MEMBER`); revoking stamps `revokedAt` and the device API answers `401 device_unauthorized` — "Pair this device again to continue."

**The old URL is the employee app.** `attendance-system` → `attendance-system-5ij.pages.dev` is the standalone **employee** surface (`web/Attendence_System/frontend`, Vite + React): pair the phone once with HR's 6-digit code, then check in / check out with the office QR and a live location fix. HR administration is NOT here — it stays in HR → Attendance inside Founder OS; the deleted 2026-12 project's own passcode console, its `/api/hr/*` routes and its separate D1 are gone with it. The app was deleted in `1604e225` and restored 2026-12-10 because its failure was a **connection defect, not a reason to retire it**: `.env.production` pinned `VITE_API_BASE` to `https://attendance-system-api.connect-bui2.workers.dev`, a worker that no longer exists, so every call threw "Could not reach the attendance server. Check your connection and try again." (founder report 2026-12-10). No host is baked now: the build calls same-origin `/api/*`, which its own Pages Function `functions/api/[[path]].ts` proxies to the Founder OS worker (default `https://founder-os-worker.connect-bui2.workers.dev`, `API_WORKER_URL` to override), so the origin survives any API hostname change and needs no CORS. `_redirects` keeps the SPA fallback (`/* /index.html 200`) and sends `/hr*` to `https://founder-os-frontend.pages.dev/human-resources`, so an old HR bookmark lands on the real desk. Device tokens live in `localStorage` per origin — a phone that paired on the dashboard pairs once here; `scripts/guards/hr-attendance-device.test.mjs` pins both surfaces to the same `/api/attendance/*` contract.

**Check-in needs both proofs.** The office QR encodes `FOSA1.<token>`; the phone scans it with `jsqr` (`startQrScanner`) and, in the same press, takes a `getCurrentPosition` fix. `attendance-punch.ts` (framework-free, mirrored byte-for-behaviour at `frontend/src/attendance/punch.ts`) validates in order: payload parse (prefix + token matches the **active** QR) → `isFreshCapture` (fix ≤ 5 min old) → `validateFix` (**accuracy floor first**, then `haversineM ≤ radiusM`) → verdict. The phone renders the same verdict before sending, so a bad fix fails instantly with the Worker's wording; the Worker re-checks everything (the client is never trusted).

**A punch never overwrites an HR edit.** `punchMerge` fills a `HumanResourcesAttendance` row only where `inTime`/`outTime` is blank and flips an absent/empty status to `present`; `saveAttendance` runs `punchFill` then derives `mergedStatus` from the merged in-time (`lateMinutes`), so HR may still type a correction and the next punch cannot erase it. Two sources, one record.

**Queue = the shared `crm` queue.** `wrangler.toml` binds `ATTENDANCE_QUEUE` (producer) and consumes `crm` (`max_batch_size` 10, `max_retries` 3) so there is no second queue. Events: `attendance.punch`, `attendance.hr-edit`, `attendance.device.paired`, `attendance.device.revoked`; each carries `source: 'attendance-system'` + an `eventId`, and `handleAttendanceQueue` **acks anything whose `source` is not ours** (another producer's message must never be retried into a duplicate), dedupes by `eventId`, and only retries its own failures (`delaySeconds: 30`). Emission is outbox-first (`AttendanceQueueOutbox` → `trySend` marks `sentAt`), and `cron.ts` calls `flushAttendanceOutbox` every minute through `ctx.waitUntil` to retry anything the request path dropped (gives up after 20 attempts). Both the `queue` handler and the cron flush load the module through **dynamic `import()`** so the request path never carries it.

**Endpoints.** HR (behind `access(c)` from `hr-route-shared.ts`): `GET/PUT …/attendance/site`, `POST …/attendance/qr` (rotate), `GET/POST …/attendance/pairing-codes`, `DELETE …/pairing-codes/:id`, `GET …/attendance/devices`, `DELETE …/devices/:id`, `GET …/attendance/punches`. Device (token auth, `AUTH_EXEMPT` on `/api/attendance/`): `POST /api/attendance/pair`, `GET /api/attendance/me`, `POST /api/attendance/punch`, `POST /api/attendance/unpair`.

**Frontend.** Domain `src/attendance/` owns every call (`api.ts`), the mirror (`punch.ts`), geolocation (`geo.ts`), token storage (`storage.ts`) and the scanner (`qr.ts`, `useAttendanceScanner.ts`); components never `fetch`. **There is no `/device` route** (founder decision 2026-12-10): `app/page.tsx` wraps the shell in `DeviceGate`, which renders the punch screen at the SAME URL while `fos.attendance.mode` is set in `localStorage` — set by `saveDevice` after pairing and by the sign-in screen's "Check in / check out on this phone", cleared by "Exit attendance mode"/unpair. The dashboard is untouched on every other browser, and "/device" redirects to "/" so an old shortcut still lands on the punch screen. The attendance PWA manifest was removed; "Add to home screen" installs this app and opens the punch screen on a paired phone. HR panels: `components/attendance/{OfficeQr,Devices}.tsx` inside `AttendanceTab`.

**Ops.** Apply `migrations/0224_attendance_device_punch.sql` before deploying. `qrcode` + `jsqr` are frontend dependencies (installed with `--legacy-peer-deps` because of the `@emoji-mart/react` React 18 peer). Guard `scripts/guards/hr-attendance-device.test.mjs` pins the queue ack rule, the `AUTH_EXEMPT` prefix, punch-never-clears, BE↔FE mirror parity, and the one-app device mode (no `/device` route).
---

## 11. Core audit — `core_log` (migs 0218 table · 0225 envelope)

`core_log` is the canonical, queryable history of business activity and the ONLY
audit table (§11.1 records where every domain writes it). One canonical log does not
mean one table performs every logging job: `core_log` owns business activity and
audit; an outbox owns reliable publication (only if the existing queue cannot carry
it); a processing table owns consumer execution, retry and replay (only when a real
consumer exists); `pino` owns application diagnostics and never business audit. The
outbox and processing table are still unbuilt — the preconditions are written down in
`docs/operations-overhaul/01_CANONICAL_EVENT_CONTRACT.md` and unmet.

**Envelope (mig 0225, additive).** `core_log` gains `eventId` (stable business
identity, `UNIQUE` where present), `eventType`, `actorType`, `source`,
`correlationId`, `causationId`, `schemaVersion`, plus indexes for journey /
actor-day / event-kind. The 1,910 rows written before it keep `''` / `NULL` and read
as `UNKNOWN` / legacy: no row is rewritten and **no actor is invented** — an explicit
`actorType` wins, a real `actorId` means `USER`, no `actorId` means `UNKNOWN`.

**Two write contracts, and the difference is enforced.** `logInBatch()` appends the
audit INSERT to the caller's own `db.batch()`, which D1 runs as ONE transaction —
the only sanctioned path for a critical mutation. `writeLog()` stays one
best-effort statement that never throws (an audit hiccup must not fail a dispatch)
and is correct only for non-critical events, because the business row may already
have committed. There is deliberately no `writeAuditOrFail()`: a standalone throwing
insert cannot undo a committed mutation, so it promises atomicity it cannot deliver.
`prisma.$transaction()` is **not** a transaction here (`d1-prisma.ts` awaits its
statements sequentially) and may never satisfy an audit requirement.

**Catalogue.** `src/shared/audit-catalog.ts` is the ONE list of business events —
key, domain, summary, `status` (`covered` | `planned` | `retired`) and `atomic`.
Coverage is honest and, since 2026-12-13, near-total: master-data, the CRM dispatch
trail, enquiries, estimates, quotations, calls, threads, stock, HR, debtors,
accounts and field visits are `covered`; only `messaging` (WhatsApp) and `access`
(role changes / view-as) are still `planned` with a written blocker.
`estimate.accepted` is explicitly never derived from `sent` or from a comment.
The full reference (schema, catalogue, emitters, read SQL) is
`resources/markdown/core_log_ingestion.md`; the human mirror is
`docs/operations-overhaul/02_EVENT_CATALOGUE.md`.

**Read surfaces.** `GET /api/audit` (admin scope) returns one `createdAt`-cursor
page filtered by `domain`, `eventType`, `actorId`, `entityType`, `entityId`,
`correlationId`, `day`; `GET /api/audit/catalogue` serves the same list the guards
check; `GET /api/master-data/customers/:id/log` is the per-record trail. All three
are read-only by construction — no write verb.

**Guard `core-log`** (`scripts/guards/core-log.test.mjs`) pins the contract rather
than pretending a grep proves runtime coverage: catalogue keys unique and
well-formed; every `covered` entry names a real emitter file; every `planned` entry
says what blocks it; `customer.*` / `access.*` may never be non-atomic; no
`writeAuditOrFail` call site; no `$transaction` in audit code; mig 0225 additive
(no `UPDATE` / `DELETE` / `INSERT`); and the audit route admin-gated and read-only.
It also **proves atomicity**: two statements in one batch, the second violating a
constraint, and the first must be absent afterwards (fails if the rollback is
removed). `core-guard` separately fails any `core_*` write outside
`src/modules/core/` that is not on the reviewed exemption list.

**Deferred infrastructure, deliberately:** `core_domain_event`;
`hlp_event_processing`; `core/orders.ts`; `worker/routes/work.ts`; `prisma/core/`;
migrations 0125/0126; and any backfill, deletion or legacy retirement. The *writers*
that were out of Phase 1 scope (dispatch, enquiry, estimate, `core_quote`) are now
covered — see §11.1. Enquiry → Estimate relationship design remains deferred to
Phase 3 and is never inferred from estimate numbers, customer names, timestamps or
fuzzy matching.

**Operations ledger (2026-12-15).** The resolution ledger from
`OPERATIONS_PLATFORM_PLAN.md` is live additively: `hlp_log_consumer/_delivery/
coverage/resolution_queue` (mig 0233), `hlp_event_rule*` (0235), the SQL engine
dropped (0236) and `hlp_task_metadata` (0237). The fast path is
`shared/commit.ts` (`commit` for a request ctx, `commitWith` for a raw env): log
rows first in ONE `db.batch`, then `dispatchOps` inside `waitUntil`. **First
business path (P1-3 slice):** stock `postMovements` / `approveMovement` /
`voidMovement` commit log-first through `commitWith`, with
`stock/audit.ts#stockEntry` as the single entry shaper (stable `eventId`). A
posting larger than the 50-statement D1 batch, or a non-Worker caller, degrades
to the chunked write + best-effort `writeLog`. The Controller type registry
(`master-data/customer-types.ts`) is the second log-first path, via
`commit({ env: { DB: db } }, …)` (the helper's no-Hono-ctx degradation). The
estimate status machine is the third: the shim exposes `updateStatement(args)`
(SQL + params, no log writer in the shim because it also carries `$transaction`,
which the core-log guard forbids beside one) and `applyStatusUpdates` pairs it
with `commitWith`, so an accepted/declined flip cannot land without its entry.
The HR leave apply is the create counterpart: `createStatement(args)` yields the
INSERT + generated id, and the leave row commits with its `hr.leave_requested`
entry. Enquiry threads are the fifth: `insertThreadStatement` /
`saveThreadStateStatement` hand back prepared statements and `startThread` /
`actOnThread` pair them with the `thread.*` entry in one batch (`thread.replied`
is triage-eligible, so it now feeds the console atomically). Quotation Accept
(`core-quote/accept.ts`) is the sixth: its `order.created` + `quote.accepted`
entries are batched **first**, the CRM order rows after — the catalogue's atomic
`file` now names `accept.ts`, and the dead log-last helper is gone. Accounts
cash (create/update/void) is the seventh: `accountsEntry` + the shim builders +
`commitWith`, so a ledger row cannot land without its `accounts.cash_*` entry.
Field-reporting intake is the eighth and the first **conditional** one:
`commitGated()` (`shared/commit.ts`) batches `INSERT OR IGNORE` with
`logStatementIfRow()` (`shared/core-log.ts`), an entry gated on the freshly
minted draft id — the row exists iff this submission created it, so a duplicate
writes neither row and `fieldvisit.received` reaches the console only once.
That gate is row-existence rather than `changes()` **on purpose**: D1 does not
reliably carry SQLite's `changes()` counter between the statements of a
`batch()`, and a counter gate that silently returns 0 would drop audit rows.
The other domains still log after the mutation; the four `core_*` drops remain
blocked on CR-1/CR-2 sign-off.

Debtors-tracker's `updateCustomerSituation` is the tenth: it reuses the
domain's own `paymentCustomerUpdate` statement planner rather than the shim, and
commits `debtor.situation_changed` (triage-eligible) ahead of it, so a promise
or dispute cannot change without a trail and the console sees it once.

CRM is the eleventh, and the first that is a *loop*: `dispatchOrder` plans every
line first, then commits all the item moves with their
`order.dispatched`/`partial_dispatch` entries in ONE log-first batch. Before, a
failure on line 3 left lines 1–2 dispatched **and** logged — a partially applied
dispatch with a trail that looked complete. The `order.*` catalogue mapping moved
to the new `modules/crm/audit.ts` (the domain's single audit home); the other 12
`writeEvent` call sites keep the best-effort writer until their turn.

**The audit writer is idempotent by `eventId` (2026-12-16).** `ux_core_log_eventId`
is a partial unique index (`WHERE eventId IS NOT NULL`), and `logStatement` now
writes `INSERT OR IGNORE` so a replayed event is *dropped* rather than raising
`UNIQUE`. The distinction is not cosmetic: inside a `batch()` a thrown `UNIQUE`
rolls back the business rows committed alongside the entry — a replayed stock
movement would have undone its own movement. Rows without an `eventId` are
outside the partial index and behave exactly as before. The dialer, whose sync
replays, is the caller that now carries a stable key
(`call:<id>:<eventType>[:<outcome>]`); it previously wrote 19 identical rows for
one call in a single millisecond.

**The guard has an order blind spot.** `core-guard` accepts a file when it finds
`logStatement(` **and** `.batch(` anywhere — it never checks that the entry comes
*first*. `client-link/history.ts` therefore passed CI while writing its declared
`atomic: true` `customer.business_history.updated` entry **last**; it is now
log-first, and `ops-ledger` asserts the ordering explicitly. Until P1-7 extends
the locked guard, ordering is pinned per-file by that test, not by the gate.

### 11.1 Whole-application coverage (2026-12-13)

Phase 1 declared the catalogue; 11.1 fills it. Every CRM domain writes `core_log`
through ONE small `src/<domain>/audit.ts` emitter — call sites never build a
`core_log` row by hand and never write raw SQL:

| Domain (`core_log.domain`) | Emitter | Events |
|---|---|---|
| `master-data` | `modules/master-data/store.ts` (`insertAudit`), `modules/client-link/history.ts` | `customer.created/updated/imported/deleted/change_requested/business_history.updated` |
| `crm-dispatch` | `modules/crm/store-parts/io.ts` (`writeEvent`) | `order.created/scheduled/rescheduled/dispatched/amended/item_cancelled/item_removed` |
| `enquiry` | `modules/enquiries/audit.ts` | `created/updated/sent_for_rates/rates_received/concluded/reopened/deleted/comment_added` |
| `estimate` | `modules/estimates/audit.ts` | `created/sent/status_changed/accepted/declined/followup_added` |
| `quote` | `modules/core-quote/audit.ts` | `created/updated/issued/sent/accepted/declined/comment_added` |
| `call` | `modules/dialer/audit.ts` | `call.logged/call.dispositioned` |
| `thread` | `modules/enquiry-threads/audit.ts` | `opened/replied/resolved/reopened` |
| `stock` | `automations/stock/audit.ts` | `moved/approved/voided` |
| `hr` | `automations/human-resources/audit.ts` | `leave_requested/leave_decided/attendance_marked/task_completed/expense_posted/member_saved` |
| `debtor` | `automations/debtors-tracker/audit.ts` | `imported/situation_changed` |
| `accounts` | `automations/accounts/audit.ts` | `task_logged/cash_posted/cash_updated/cash_voided` |
| `fieldvisit` | `modules/field-reporting/audit.ts` | `received/reviewed/confirmed/discarded` |
| `messaging` | — (planned) | `message.sent/failed`, `conversation.assigned` |
| `access` | — (planned) | `role_changed`, `view_as_started` |

**Atomicity where it matters.** `quote.accepted` and `order.created` are written
inside the quotation-Accept `db.batch()` that creates the Sales Order, so the SO, its
lines, the floor event and the quote event commit together or not at all. The bulk
phone-log sync (`dialer/sync.ts#syncPhoneLogCalls`) appends its `call.logged` rows to
the same `db.batch()` as the call inserts, so recording a day of calls costs no extra
round trips. Everything else is `writeLog` (best-effort) at the domain's single write
point (the status machine, the service, the CRUD boundary).

**Operational tables vs audit — the boundary.** `core_log` is the audit mirror, never
a replacement for the payload store. Bodies and binaries stay operational and are
read by features; facts and state transitions become audit and are read by trails:

| Operational table keeps | `core_log` records |
|---|---|
| `DeviceCall` — recording key/bytes, live state, sync idempotency | call duration, disposition, number |
| `Comment` — estimate follow-up prose (Analyzer input) | author + text snippet |
| `EnquiryThread` — message bodies + attachments, desk visibility | lifecycle only |
| `StockMovement` — lines, balances, WAC | movement posted/approved/voided |
| `core_quote` / `Estimate` / `HumanResources*` / `FieldReportDraft` / debtors | `quote.*` / `estimate.*` / `hr.*` / `fieldvisit.*` / `debtor.*` |

**One client trail.** `GET /api/master-data/customers/:id/log` reads
`listEntityTrail` (`shared/core-log.ts`), which unions `entityId | refId |
correlationId` **across all domains**, so a client's edits (entity), calls
(ref/correlation) and field visits appear in one stream — no second bespoke audit
table. The drawer's `AuditTrail` labels each row by `eventType` (falling back to the
legacy `action`) and refetches on `master-data` + `device-calls`.

**Added guard tests.** Every `covered` key must appear as a string literal in a
backend writer (the catalogue file is excluded, so the check is not circular); the
per-domain `audit.ts` modules must exist and route through `shared/core-log` with no
raw `core_log` SQL; and the client route must use the cross-domain `listEntityTrail`.

Full reference (schema, envelope, every key, read SQL, add-an-event checklist):
`resources/markdown/core_log_ingestion.md`.

_Historical context, retired behaviour and the reasoning behind past decisions live in `docs/rewrite-log.md`. Rules and dated founder decisions live in `AGENTS.md`._
