# ap_flow

One inbox for every lead and conversation. ap_flow runs WhatsApp campaigns and a 24-hour-compliant human inbox, with one global pool that unifies leads from WhatsApp, marketplaces, ads and email under a shared contact identity.

> Official Meta WhatsApp Cloud API only. No WhatsApp Web pairing, no QR-code automation, no unofficial libraries.

**Live app:** https://ap-flow.connect-bui2.workers.dev

**API docs:** See [`API.md`](./API.md) for the complete API reference, or open `/api-docs` in the app. The OpenAPI 3.1 spec is served at `/api/openapi.json`. Use **Settings → API & Webhooks** (`/settings/api`) to create `apf_live_...` API keys for `/api/v1/*`, manage outbound webhook subscriptions and inspect deliveries. Dedicated inbound webhook receivers live under `/api/webhooks/*` (WhatsApp, Meta Leads, marketplaces, lead sources, email, tracking).

## What it does

- **Template workflow** — write a template, attach an image, video or PDF sample directly from your device, preview it in a WhatsApp-style phone, submit it to Meta and track PENDING / APPROVED / REJECTED / PAUSED / DISABLED status.
- **Template test sends** — send an approved template to any WhatsApp number, with live variable and media-header previews, then jump into the resulting inbox conversation.
- **Excel / CSV imports** — auto-map phone and variable columns, normalise numbers to E.164, deduplicate and filter opt-outs.
- **Campaign builder** — choose an approved template, validate the audience, set a sending rate and launch or save a draft.
- **Live delivery monitoring** — sent, delivered, read and failed counts, per-recipient status and downloadable reports.
- **Lead Sources** — a registry of every capture path, with one secret webhook per website form. Create a source per form, map its fields, preview a sample payload and route each form separately in the Global Inbox. Marketplace, WhatsApp, email and Meta Ads sources are listed read-only with links to their integrations.
- **Global Inbox** — one pool for conversations and leads across channels. Filter by channel, lead stage, source and assignee, open a lead drawer with contact identities and a combined interaction timeline, and reply on WhatsApp inside the 24-hour window. Non-WhatsApp leads are read-only until their connector send path is enabled. Incoming WhatsApp images, documents, audio, shared contact cards and locations render inline.
- **Leads and contacts** — every conversation is linked to a lead (stage, priority, assignee, source, value) on a unified contact resolved by channel identity. Ingest leads through `POST /api/leads` (idempotent on source + external id), move stages, assign, add notes and track lead events.
- **Marketplaces** — one connector hub for IndiaMART (push webhook + pull API), TradeIndia (pull), Alibaba.com (bridge webhook/import), JustDial (push) and any other marketplace via the generic webhook bridge. Secret webhook URLs, optional IP allowlists, encrypted pull credentials, automatic cron polling with cursor backfill, manual sync and per-source lead counts at `/settings/integrations/marketplaces`.
- **Meta Ads** — set up lead-form, click-to-WhatsApp and landing-page campaigns in Meta from `/ads` (campaign, ad set, creative and ad created together, paused by default with an explicit activate toggle). Mirror campaigns/ad sets/ads, pause or activate, inspect ad responses and track stage conversions on the lead timeline. Meta lead-form webhooks and WhatsApp CTWA referrals ingest into the Global Inbox automatically.
- **Landing tracking** — first-party `/t/<slug>` redirect links forward UTM/fbclid parameters, append a session id, and offer a drop-in script or pixel snippet. Landing form submissions create leads in the Global Inbox under Meta Ads.
- **Inbox commands** — type /intervene, /release or /help directly in the composer. Plain text sends normally when the window is open.
- **Email Marketing** — write HTML + plain-text email campaigns, snapshot the unified email audience, and send with per-minute throttling and a gradual daily warmup ramp at `/email`. Every email carries a visible unsubscribe link plus `List-Unsubscribe` and one-click `List-Unsubscribe-Post` headers. Bounces, complaints and unsubscribes suppress the address automatically through a secret webhook. A pluggable SPF/DKIM/DMARC deliverability panel runs live DNS-over-HTTPS checks, and a content linter gives advisory notes that never block a save or send.
- **Scheduler** — schedule every marketing activity from `/schedules` or inline: WhatsApp direct messages and template sends (one-time or recurring in any IANA timezone), WhatsApp campaign start/pause/resume/cancel, email campaign actions (recurring starts clone the draft), Meta Ads setup activation and entity pause/activate. The every-minute cron runs due schedules under a job lock, records every run and fails clearly with no send when the WhatsApp window is closed or the contact opted out.
- **Opt-out manager** — maintain a suppression list and apply it to every import and send.
- **Public API + webhooks** — versioned `/api/v1` REST API with scoped Bearer API keys covering every channel, direct WhatsApp Cloud API messaging (text, template, media, interactive, location, contacts, reactions, read/typing), templates, campaigns/imports, leads/contacts/inbox, lead sources, marketplaces, Meta Ads/tracking, email and unified scheduling (`/api/v1/schedules*` + inline `scheduledAt`); dedicated inbound webhook receivers per platform; outbound signed event webhooks with cron retries; OpenAPI 3.1 spec and in-app `/api-docs`.
- **Configuration** — integrations are separated from the daily workspaces. WhatsApp Cloud API, Meta Ads, Email sending and Marketplaces each have their own page under `/settings/integrations`, with a status hub and a General settings page for workspace defaults. API keys and outbound webhooks live at `/settings/api`.

## Navigation

- **Leads** — Global Inbox, Lead Sources, Audience.
- **Marketing** — WhatsApp Campaigns, WhatsApp Templates, Email Marketing, Meta Ads, Schedules.
- **Configuration** — Integrations (WhatsApp, Meta Ads, Email, Marketplaces) and General Settings.

`/connectors` redirects to `/settings/integrations/marketplaces` so old links keep working.

## Stack

- Next.js 16 App Router, React 19, TypeScript
- Tailwind CSS v4 with hand-rolled UI primitives
- Cloudflare Workers through OpenNext
- Cloudflare D1 as the only database
- A Cloudflare cron trigger every minute for campaign sending
- ExcelJS, csv-parse, libphonenumber-js
- Meta Graph API v27.0

There is no PostgreSQL, Redis, BullMQ, Docker or tunnel process in the runtime. The app deploys and runs entirely on Cloudflare.

## Run and deploy

```bash
npm install
npm run dev       # local Worker runtime with D1
npm test
npm run typecheck
npm run deploy    # builds and deploys to Cloudflare
```

For a local run, copy the variables you need into `.dev.vars` (gitignored). In production they live in `wrangler.jsonc` and Workers secrets.

Open https://ap-flow.connect-bui2.workers.dev and sign in with the admin email and the password stored in `ADMIN_PASSWORD` (or the password provided with this deployment). The password is never committed to the repository.

Rotate `SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET` and the admin password before sharing the workspace with anyone else.

## Cloudflare resources

```text
Worker:      ap-flow
D1 database: apflow-db
D1 id:       e7d765b1-a801-40b0-a255-8de43ebd3f8c
Cron:        * * * * *
Email:       send_email binding EMAIL (Cloudflare Email Service)
```

The first request creates any missing tables in D1, applies pending migrations, and creates the admin user when the `users` table is empty. There is no demo content — an empty database stays empty until you create templates and campaigns. To inspect it:

```bash
npx wrangler d1 execute apflow-db --remote --command "SELECT name FROM sqlite_master WHERE type='table'"
```

### Secrets

Set the following once per Cloudflare account. The same values go in `.dev.vars` for local development.

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put CRON_SECRET
```

The scheduled handler calls `/api/jobs/tick` with `CRON_SECRET`. If the secret is missing, campaign ticks return 401 and only the immediate post-start runner runs.

## Environment variables

| Name | Purpose |
| --- | --- |
| `APP_URL` | Public Worker URL; used in links and Meta callback copy |
| `SESSION_SECRET` | Signs session cookies |
| `ENCRYPTION_KEY` | AES-256-GCM key for stored Meta tokens |
| `CRON_SECRET` | Protects the scheduled campaign tick |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin created when the `users` table is empty |
| `META_WABA_ID`, `META_PHONE_NUMBER_ID` | WhatsApp Business account and sender |
| `META_ACCESS_TOKEN`, `META_APP_SECRET` | Meta credentials; can also be saved in Settings |
| `META_VERIFY_TOKEN` | Webhook verification value |
| `META_GRAPH_VERSION` | Graph API version, default `v27.0` |
| `DEFAULT_COUNTRY` | Country used when normalising local numbers |
| `EMAIL_FROM_NAME`, `EMAIL_FROM_EMAIL`, `EMAIL_DOMAIN`, `EMAIL_FOOTER_ADDRESS` | Optional defaults for Email Marketing; normally set in Settings |

Meta Ads settings (ad account, Page, pixel, business ID, optional dedicated token) are stored in the `settings` table under `meta_ads`, encrypted with `ENCRYPTION_KEY`.

## Meta setup

1. Open Settings and enter the WABA ID, phone number ID, access token and app secret. Tokens are encrypted with AES-256-GCM before storage. Use a permanent System User token; the short-lived token on Meta's API Setup page expires after 24 hours.
2. Add the callback URL in the Meta app: `https://ap-flow.connect-bui2.workers.dev/api/webhook`.
3. Use the verify token shown in Settings.
4. Subscribe to the `messages` webhook field.
5. Send a test template, then reply from the receiving phone. The reply appears in Inbox and opens the 24-hour window.

## Marketplace lead ingestion

Open **Configuration → Integrations → Marketplaces** (`/settings/integrations/marketplaces`) to enable a connector, copy its secret webhook URL, optionally restrict inbound IPs/CIDRs, save pull credentials and click **Sync now**. The minute cron polls due pull connectors inside each provider's rate limit; a cursor window backfills history at most 7 days per call and dedupes reruns by provider inquiry id (`UNIQUE_QUERY_ID`, `rfi_id`, etc.), unifying contacts by phone or email.

- **IndiaMART** — paste the generated webhook URL in the CRM Push API settings, or add the Pull API key from Lead Manager → Import/Export Leads → Pull API. Pull allows one call every 5 minutes, 7 days max per window, 365 days of history; the key expires after 7 idle days. Enabling the connector works with either path.
- **TradeIndia** — pull-only. Copy User ID, Profile ID and Key from Inquiries & Contacts → My Inquiry API. Each poll overlaps the last window and dedupes by inquiry id.
- **JustDial** — paste the webhook URL into JustDial lead notifications. Common field names (`lead_id`, `mobile`, `customer_name`, `query`, …) map automatically.
- **Alibaba.com** — direct ICBU auto-sync needs an approved International Open Platform ISV app; until then forward payloads to the bridge webhook or import through `POST /api/leads`.
- **Other marketplaces** — use the generic webhook bridge or `POST /api/leads` with `sourceId: "builtin:other"`. Common field names (`name`, `phone`, `email`, `company`, `title`, `description`, `externalId`) map automatically.

Credentials and webhook secrets are encrypted with AES-256-GCM in D1. A webhook URL is a bearer secret: rotating it invalidates the old URL immediately. Authenticated pushes that keep failing auto-disable the connector after 48 hours of continuous failures.

## Lead Sources and website form webhooks

Open **Lead Sources** (`/lead-sources`) to give every website form its own capture endpoint. Each source has a name, a form preset, an optional field mapping and its own secret webhook, so three forms produce three distinct sources in the Global Inbox instead of one lumped "Other" bucket.

- **Create** — pick a preset (Contact Form 7, Elementor, Webflow or Zapier/generic), or leave the mapping blank to auto-detect common names such as `name`, `email`, `phone`, `company`, `message`, `subject` and `submission_id`. Mapping values support dot paths for nested payloads.
- **Preview** — paste a sample JSON payload and see the contact, title, submission id and any warnings before saving.
- **Webhook** — `POST /api/webhooks/lead-sources/<sourceId>/<secret>` (or the `/api/v1` equivalent with API key docs in `API.md`) accepts JSON, arrays, wrapper objects (`data`, `lead`, `fields`, `payload`, `submission`), or form-encoded bodies. The secret is part of the URL path.
- **Duplicate protection** — submissions with a mapped submission id are deduped by source + id; otherwise retries are absorbed by a source + contact + payload fingerprint inside the configurable duplicate window (default 10 minutes).
- **Controls** — copy or rotate the URL, restrict source IPs, optionally allow browser CORS (off by default; the URL secret becomes visible), disable/enable the source, and delete it. Sources with leads are archived instead of deleted so attribution is preserved.
- **Inbox routing** — every source appears in the inbox source filter, and each source card links to `/inbox?source=<id>`.
- **Built-in sources** — WhatsApp, email, marketplaces, Meta Ads and manual entry stay listed for reference with links to the relevant integration.

## Meta Ads and response tracking

Open **Meta Ads** (`/ads`) to build and manage campaigns. Add your ad account ID, Facebook Page ID, optional pixel ID and business ID under **Configuration → Integrations → Meta Ads** (`/settings/integrations/meta-ads`); leave the token blank to reuse the WhatsApp System User token, or save a dedicated token. The System User needs `ads_management`, `ads_read`, `leads_retrieval`, `pages_show_list`, `pages_manage_ads` and `pages_manage_metadata`.

- **Campaign setup** — choose Lead form (`OUTCOME_LEADS` / `LEAD_GENERATION`), Click to WhatsApp (`OUTCOME_ENGAGEMENT` / `CONVERSATIONS`) or Landing page (`OUTCOME_TRAFFIC` / `LINK_CLICKS`). Fill names, daily budget, countries, age, gender and creative; the API creates campaign, ad set, creative and ad in one call. Campaigns are created `PAUSED` unless you tick **Activate immediately**.
- **Campaigns tab** — mirrored hierarchy with pause/activate buttons for campaign, ad set or ad, and **Sync from Meta** to pull existing entities.
- **Responses tab** — lead-form leads, CTWA chats and landing submissions with attribution and a link into the inbox conversation/lead.
- **Tracking links tab** — create `/t/<slug>` links (UTM defaults + destination URL), copy the script or pixel snippet, inspect clicks/leads and recent events.
- **Lead form webhook** — subscribe the Meta app to `leadgen` on your Page; new form submissions are fetched from Graph and ingested through `POST /api/leads` under `builtin:meta_ads`.
- **CTWA** — the WhatsApp webhook captures `referral.ctwa_clid` on the first inbound message, records the ad response and sends a best-effort `LeadSubmitted` conversion to the Conversions API for Business Messaging when a pixel ID is configured.
- **Landing pages** — `/t/<slug>` returns a 302 to the destination with forwarded tracking parameters and `apf_sid`, then records a click. The script posts `PAGE_VIEW`, `FORM_SUBMIT`, `WHATSAPP_CLICK`, `LEAD` and `CONVERSION` to `POST /api/track` (CORS `*`); a `LEAD` creates a contact + lead and lands in the inbox. `/api/track/script` and `/api/track/pixel` serve the snippet and 1×1 GIF.
- **Stage conversions** — moving a lead to `QUALIFIED` or `WON` reports `QualifiedLead` / `Purchase` with lead value and currency to Conversions API when attribution exists.

## Email Marketing

Open **Email Marketing** (`/email`) to draft and send email campaigns. Add sender identity, sending domain and warmup limits under **Configuration → Integrations → Email sending** (`/settings/integrations/email`); live delivery uses the Cloudflare `send_email` binding named `EMAIL`, so the sending domain must be onboarded in Cloudflare Email Service first. Drafts, audiences and suppression handling work before the domain is ready.

- **Campaigns** — the composer takes a name, subject, preheader, from/reply-to, HTML body and plain-text fallback. Starting a campaign snapshots the current email audience into `email_recipients`, skips suppressed addresses, and queues the rest. Pause, resume, cancel and draft delete are supported; drafts can be deleted, completed campaigns stay as a record.
- **Audience** — every contact with an email (or an `EMAIL` channel identity) is eligible. Add contacts manually from the panel; they are created as unified contacts in the Global Inbox.
- **Suppressions** — manual, unsubscribe, hard-bounce and complaint entries live in `email_suppressions`. Suppressed addresses are skipped at send time even if a campaign is already queued.
- **Deliverability** — live SPF, DKIM and DMARC checks via DNS-over-HTTPS for the configured domain and DKIM selector, a warmup/throttling panel (sent today vs today's limit, per-minute cap, daily cap, start limit and daily increment), the provider webhook URL, and a test-email button.
- **Provider webhook** — `POST /api/email/webhook?secret=…` (or header `x-apflow-secret` / `Authorization: Bearer`) accepts `{ email, type, campaignId?, recipientId?, reason? }` where `type` is `bounce`, `complaint`, `unsubscribe` or `delivered`; arrays and `{ events: [...] }` also work. Bounces and complaints suppress the address and update recipient status; deliveries mark recipients delivered.
- **Unsubscribe** — `GET/POST /api/email/unsubscribe?token=…`. The GET renders a small confirmation page (JSON when the client asks for it) and the POST is the RFC 8058 one-click endpoint used by mail clients.
- **Sending loop** — the minute cron tick and a post-Start `after()` slice both run `runEmailSlice`, gated by a job lock and a stale-`SENDING` reclaim so an interrupted isolate never strands recipients.

## Inbox and the 24-hour window

Open **Global Inbox → New chat** to create a conversation with any WhatsApp number, even one you have never messaged. A new conversation starts template-only until the customer replies; ap_flow opens the template picker automatically. Use the filter chips (All, Unread, Open, Needs template) plus the channel, lead stage, source and assignee filters, search by name, number, company, source or title, and the contact drawer to rename a contact, copy the number, update the lead or switch between automatic and human mode. Open counts WhatsApp chats with an active window and non-WhatsApp leads not yet won, lost or marked spam; needs-template counts WhatsApp chats with a closed window that are not opted out.

WhatsApp allows free-form text only for 24 hours after the customer last messaged you. ap_flow enforces this on the server:

- Window open: the composer sends plain text.
- Window closed: the API returns `409 WINDOW_CLOSED` and the UI offers an approved template instead.
- Customer opted out: the API returns `409 OPTED_OUT` and nothing is sent.

Incoming replies appear automatically through the Meta webhook. Images, stickers, documents, video and voice notes render inline through an authenticated media proxy; shared WhatsApp contact cards show the name, organisation, phone numbers and email addresses, and locations open in Maps. Settings includes an **Incoming message health** card showing whether the app is subscribed to the WABA and when the last webhook event arrived. If it says no events have arrived, click **Subscribe in Meta**, then send a WhatsApp message to your business number. The webhook also records `messages` statuses and customer `STOP` replies as suppressions.

Media headers in the template builder take a file straight from your device. ap_flow stores the sample, exposes a stable HTTPS URL to Meta for review, and reuses that same URL when the approved template is sent. Images are resized in the browser when needed; samples must be under 1.6 MB because they are stored in D1.

`/intervene` switches the conversation to HUMAN mode and focuses the composer. `/intervene <message>` switches mode and sends that message. `/release` returns the chat to AUTO. `/help` lists the commands. Human mode is an explicit takeover; ap_flow does not run an automatic reply bot.

## Project layout

```text
wrangler.jsonc                         Worker, D1, cron and runtime variables
cloudflare-entry.mjs                   Worker fetch + scheduled entry
open-next.config.ts                    OpenNext Cloudflare config
src/app/(app)                          authenticated product pages
src/app/(app)/inbox                    Global Inbox workspace (SSR filters + selected lead)
src/app/(app)/connectors               Legacy redirect to /settings/integrations/marketplaces
src/app/(app)/ads                      Meta Ads workspace (setup, hierarchy, responses, tracking links)
src/app/(app)/email                    Email Marketing workspace (campaigns, deliverability, activity)
src/app/(app)/lead-sources             Lead source registry and custom form webhook management
src/app/(app)/schedules                Unified schedule list, editor and run history
src/app/(app)/settings                 General settings plus the integration status hub
src/app/(app)/settings/integrations    WhatsApp, Meta Ads, Email and Marketplaces configuration
src/app/api/inbox                      list/search counts and new WhatsApp chat
src/app/api/inbox/[id]                 thread, messages and lead detail; rename
src/app/api/inbox/[id]/media           authenticated proxy for inbound WhatsApp media
src/app/api/leads                      list and ingest leads
src/app/api/leads/[id]                 lead detail, stage, priority, assignee, notes
src/app/api/connectors                 list marketplace connectors
src/app/api/connectors/[provider]      save connector config and manual pull sync
src/app/api/webhooks/marketplaces      secret-path push webhooks (IndiaMART, JustDial, bridges)
src/app/api/ads                        overview, sync, campaign create, status, lead forms, tracking links
src/app/t/[slug]                       public first-party tracking redirect
src/app/api/track                      public CORS tracking endpoint, script and pixel
src/app/api/media                      template sample upload and public asset serving
src/app/api/webhook                    Meta inbound and delivery-status webhook
src/app/api/email                      campaign CRUD/actions, audience, suppressions, deliverability, test send
src/app/api/email/webhook              secret provider events (bounce/complaint/unsubscribe/delivered)
src/app/api/email/unsubscribe          public one-click unsubscribe (RFC 8058) and confirmation page
src/app/api/lead-sources               custom source CRUD, secret rotation and payload preview
src/app/api/webhooks/lead-sources      public per-form webhook (secret path, IP allowlist, duplicate window)
src/app/api/schedules                  authenticated schedule list/create, edit and actions for the UI
src/app/api/v1                         public REST API including `/schedules*` and inline schedule fields
src/app/api/jobs/tick                  cron-protected schedule dispatch, campaign tick, marketplace polling, email and webhooks
src/components/inbox                   workspace, list, thread, filters, lead/contact panels, composer
src/components/connectors              connector hub cards, webhook copy/rotate, pull forms
src/components/ads                     campaign setup, hierarchy, responses, tracking links, daily chart
src/components/email                   email workspace, composer, campaigns, audience, deliverability
src/components/lead-sources            source registry cards and the create/edit form with mapping preview
src/components/scheduler               schedule editor dialog, timezone/recurrence builder and workspace
src/components/settings                integration hub, WhatsApp Cloud API, API/webhooks and workspace defaults
src/components/audience                unified WhatsApp/email audience workspace
src/lib/db.ts                          D1 adapter, schema exec and migrations
src/lib/schema.ts                      SQLite schema for D1
src/lib/migrations.ts                  ordered additive migrations
src/lib/job-locks.ts                   lease so cron jobs never overlap
src/lib/jobs.ts                        background campaign scheduling
src/lib/runner.ts                      bounded campaign sending slices
src/lib/leads.ts                       lead records, stage/assignee edits and events
src/lib/lead-sources.ts                builtin channel source registry
src/lib/lead-ingest.ts                 idempotent multi-channel lead ingestion
src/lib/lead-utils.ts                  pure channel/stage/priority helpers and timeline merge
src/lib/contacts.ts                    unified contacts and channel identities
src/lib/marketplace-catalog.ts         marketplace provider metadata and modes
src/lib/marketplace-types.ts           connector and marketplace lead types
src/lib/marketplace-parsers.ts         pure payload parsers for each marketplace
src/lib/marketplace-request.ts         IP allowlists, IST dates, pull window and URLs
src/lib/marketplaces.ts                encrypted connector config and public connector view
src/lib/marketplace-push.ts            push auth, ingestion, failure tracking
src/lib/marketplace-pull.ts            pull providers, cursor backfill and cron polling
src/lib/meta.ts                        Cloud API client
src/lib/ads-types.ts                   Meta Ads, response and tracking types
src/lib/ads-utils.ts                   pure validation, leadgen/referral parsing, CAPI and UTM helpers
src/lib/meta-ads-api.ts                Meta Marketing API campaign setup, sync, forms and CAPI posts
src/lib/ads-store.ts                   D1 mirror for campaigns/adsets/ads and ad responses/stats
src/lib/meta-leads.ts                  leadgen webhook ingestion, CTWA referral and stage conversions
src/lib/tracking.ts                    tracking link CRUD and /t redirect handling
src/lib/tracking-public.ts             public landing events and lead creation
src/lib/tracking-script.ts             generated landing-page tracking snippet
src/lib/email-types.ts                 email campaign, recipient, suppression and deliverability types
src/lib/email-utils.ts                 pure email validation, content building, linter, warmup and error mapping
src/lib/email-settings.ts              encrypted email sender settings and warmup defaults
src/lib/email-campaigns.ts             campaign lifecycle, recipient queueing and stats
src/lib/email-audience.ts              email audience and suppression list
src/lib/email-sender.ts                bounded sending slice, binding client and test send
src/lib/email-events.ts                provider webhook processing and one-click unsubscribe
src/lib/email-dns.ts                   live SPF/DKIM/DMARC checks over DNS-over-HTTPS
src/lib/scheduler                      unified schedule timezone/recurrence math, store, service, executors and cron dispatcher
src/lib/lead-source-types.ts           custom source configuration, mapping and public types
src/lib/lead-source-utils.ts           pure payload unwrapping, field mapping, presets and preview
src/lib/lead-source-dedupe.ts          source + contact + payload duplicate fingerprint
src/lib/lead-source-custom.ts          custom source CRUD, webhook auth and ingestion
```

## Compliance and limits

- Bulk campaigns require opt-in consent. ap_flow filters the suppression list automatically but cannot prove consent for you.
- WhatsApp template categories, quality ratings and per-conversation pricing are controlled by Meta.
- The free-form service window is strictly 24 hours from the last inbound customer message; templates are required outside it.
- Marketing messages on the Cloud API are scheduled to sunset on 13 October 2027, with `marketing_messages` as the successor endpoint. Utility and authentication templates remain unaffected.
- Email campaigns must only go to contacts who consented to email. ap_flow always appends an unsubscribe link and one-click headers, and never blocks a send on message wording.
- Cloudflare Email Service is documented for transactional mail and states that marketing or bulk campaigns are not permitted on the platform. Confirm your provider policy or point the sending step at an approved ESP before running large promotional sends; a dedicated provider decision is still open.

