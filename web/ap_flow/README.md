# ap_flow

WhatsApp operations, handled. ap_flow is a focused WhatsApp Cloud API console for templates, bulk campaigns, audience cleaning and a real human inbox.

> Official Meta WhatsApp Cloud API only. No WhatsApp Web pairing, no QR-code automation, no unofficial libraries.

**Live app:** https://ap-flow.connect-bui2.workers.dev

## What it does

- **Template workflow** — write a template, attach an image, video or PDF sample directly from your device, preview it in a WhatsApp-style phone, submit it to Meta and track PENDING / APPROVED / REJECTED / PAUSED / DISABLED status.
- **Template test sends** — send an approved template to any WhatsApp number, with live variable and media-header previews, then jump into the resulting inbox conversation.
- **Excel / CSV imports** — auto-map phone and variable columns, normalise numbers to E.164, deduplicate and filter opt-outs.
- **Campaign builder** — choose an approved template, validate the audience, set a sending rate and launch or save a draft.
- **Live delivery monitoring** — sent, delivered, read and failed counts, per-recipient status and downloadable reports.
- **Human inbox** — receive customer replies, view inbound images, documents, audio, shared contact cards and locations, track unread counts and the 24-hour service window, then take over with free-form text.
- **Inbox commands** — type /intervene, /release or /help directly in the composer. Plain text sends normally when the window is open.
- **Opt-out manager** — maintain a suppression list and apply it to every import and send.
- **Meta settings** — encrypted token storage, webhook URL and connection test.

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

## Meta setup

1. Open Settings and enter the WABA ID, phone number ID, access token and app secret. Tokens are encrypted with AES-256-GCM before storage. Use a permanent System User token; the short-lived token on Meta's API Setup page expires after 24 hours.
2. Add the callback URL in the Meta app: `https://ap-flow.connect-bui2.workers.dev/api/webhook`.
3. Use the verify token shown in Settings.
4. Subscribe to the `messages` webhook field.
5. Send a test template, then reply from the receiving phone. The reply appears in Inbox and opens the 24-hour window.

## Inbox and the 24-hour window

Open **Inbox → New chat** to create a conversation with any WhatsApp number, even one you have never messaged. A new conversation starts template-only until the customer replies; ap_flow opens the template picker automatically. Use the filter chips (All, Unread, Open, Needs template), search by name or number, and the contact drawer to rename a contact, copy the number or switch between automatic and human mode.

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
src/app/(app)/inbox                    conversation list and chat workspace
src/app/api/inbox                      list, thread, read, mode and send routes
src/app/api/inbox/[id]/media           authenticated proxy for inbound WhatsApp media
src/app/api/media                      template sample upload and public asset serving
src/app/api/webhook                    Meta inbound and delivery-status webhook
src/app/api/jobs/tick                  cron-protected campaign tick
src/components/inbox                   composer, template picker, workspace
src/lib/db.ts                          D1 adapter, schema exec and migrations
src/lib/schema.ts                      SQLite schema for D1
src/lib/migrations.ts                  ordered additive migrations
src/lib/job-locks.ts                   lease so cron jobs never overlap
src/lib/jobs.ts                        background campaign scheduling
src/lib/runner.ts                      bounded campaign sending slices
src/lib/meta.ts                        Cloud API client
```

## Compliance and limits

- Bulk campaigns require opt-in consent. ap_flow filters the suppression list automatically but cannot prove consent for you.
- WhatsApp template categories, quality ratings and per-conversation pricing are controlled by Meta.
- The free-form service window is strictly 24 hours from the last inbound customer message; templates are required outside it.
- Marketing messages on the Cloud API are scheduled to sunset on 13 October 2027, with `marketing_messages` as the successor endpoint. Utility and authentication templates remain unaffected.

