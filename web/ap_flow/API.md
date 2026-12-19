# ap_flow API Reference

Complete programmatic surface for ap_flow: WhatsApp Cloud API messaging and marketing, unified inbox, leads and contacts, lead sources, marketplaces, Meta Ads and tracking, email marketing, admin, inbound webhooks and outbound event webhooks.

- **Base URL:** `https://ap-flow.connect-bui2.workers.dev`
- **Version:** `0.2.0`
- **OpenAPI 3.1:** [`openapi.json` served at `/api/openapi.json`](https://ap-flow.connect-bui2.workers.dev/api/openapi.json) — in-app viewer at `/api-docs`
- **Machine-readable spec source:** `src/lib/openapi.ts`
- **All API v1 responses:** success `{ "data": ..., "meta"?: ... }`, error `{ "error": { "code": "...", "message": "...", "details"?: ... } }`

---

## 1. Authentication and scopes

Create workspace keys under **Settings → API & Webhooks** (`/settings/api`) or via `POST /api/v1/api-keys` with an `admin` key.

Keys look like `apf_live_...` and are shown **once**. Only a SHA-256 hash is stored in D1. Send either header:

```http
Authorization: Bearer apf_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

`X-API-Key: apf_live_...` is also accepted.

| Scope | Grants |
| --- | --- |
| `read` | All GET endpoints |
| `leads:write` | Create/ingest leads, update leads, contacts and identities |
| `inbox:write` | Open conversations, rename, mark read, mode changes |
| `whatsapp:send` | Send messages, test templates, upload media |
| `whatsapp:manage` | Templates, read/typing, subscribe, suppressions |
| `campaigns:write` | Campaigns, imports and campaign actions |
| `email:write` | Email campaigns, audience, suppressions, test send |
| `ads:write` | Meta Ads campaigns/status/sync, tracking links |
| `sources:manage` | Lead sources and marketplace connectors |
| `webhooks:manage` | Outbound webhook subscriptions, deliveries, events |
| `admin` | Everything, including settings, API keys and admin routes |

`GET /api/v1/health` is public. All other `/api/v1/*` endpoints require a valid key with the operation's scope. A key with `admin` passes every scope check.

### Idempotency

Send `Idempotency-Key: <unique-value>` on any non-GET request to make retries safe. The first response is stored for `(key, method, path)` and replayed with header `Idempotent-Replayed: true`.

### Errors

```json
{
  "error": {
    "code": "WINDOW_CLOSED",
    "message": "The 24-hour customer service window is closed. Send an approved template and wait for the customer to reply."
  }
}
```

Common codes/statuses:

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_JSON`, `INVALID_BODY`, `VALIDATION_ERROR`, `INVALID_PHONE`, `MISSING_VARIABLES`, `INVALID_MEDIA_URL` | Bad input |
| 401 | `UNAUTHORIZED` | Missing/invalid/revoked API key |
| 403 | `FORBIDDEN_SCOPE` | Key lacks the required scope |
| 404 | `NOT_FOUND` | Resource does not exist |
| 409 | `WINDOW_CLOSED` | Free-form WhatsApp message outside the 24-hour customer service window |
| 409 | `OPTED_OUT` | Number is suppressed |
| 409 | `CHANNEL_READ_ONLY` | Conversation is not a WhatsApp thread |
| 429 | `SYNC_SKIPPED` | Marketplace pull rate limit not elapsed (`details.retryAt`) |
| 502 | `MEDIA_UNAVAILABLE`, `SEND_FAILED`, `META_ERROR`, `SYNC_FAILED` | Upstream Meta/provider failure |

Meta Cloud API errors retain the Meta code/title where available, e.g. `code: "META_131047"`. A closed window from Meta is translated to `409 WINDOW_CLOSED`.

### Pagination and filtering

List endpoints accept `limit` (where relevant max 100–200) and `offset` (or `page` for campaign recipients), plus documented filters (`status`, `channel`, `source`, `assignee`, `q`, `before`). Where totals are available they appear in `meta.total`.

---

## 2. Quick start: direct WhatsApp messaging

All sends enforce opt-out suppressions and the 24-hour window. Templates must be `APPROVED` in ap_flow.

### Send free-form text

```bash
curl -X POST https://ap-flow.connect-bui2.workers.dev/api/v1/whatsapp/messages/text \
  -H "Authorization: Bearer $APFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"to":"+919876543210","text":"Hello from ap_flow"}'
```

### Send a template by id or name

```bash
curl -X POST https://ap-flow.connect-bui2.workers.dev/api/v1/whatsapp/messages/template \
  -H "Authorization: Bearer $APFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "+919876543210",
    "templateName": "order_update",
    "language": "en_US",
    "params": {"1": "Aarav", "2": "ORD-1042"}
  }'
```

Use `templateId` instead of `templateName` + `language`, or `{{name}}` keys for named templates. Media-header templates accept `mediaUrl` (public HTTPS).

### Send media

```bash
curl -X POST https://ap-flow.connect-bui2.workers.dev/api/v1/whatsapp/messages/media \
  -H "Authorization: Bearer $APFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "+919876543210",
    "mediaType": "image",
    "mediaUrl": "https://example.com/photo.jpg",
    "caption": "Your order is packed"
  }'
```

`mediaType`: `image | video | document | audio | sticker`. Provide `mediaUrl`/`link` (HTTPS) or `mediaId` from `POST /api/v1/whatsapp/media`. For documents add `filename`.

### Send interactive buttons / list / CTA URL

`interactive` is the WhatsApp Cloud API `interactive` object.

```json
{
  "to": "+919876543210",
  "interactive": {
    "type": "button",
    "body": { "text": "Confirm your appointment?" },
    "action": {
      "buttons": [
        { "type": "reply", "reply": { "id": "yes", "title": "Confirm" } },
        { "type": "reply", "reply": { "id": "no", "title": "Reschedule" } }
      ]
    }
  }
}
```

```json
{
  "to": "+919876543210",
  "interactive": {
    "type": "list",
    "body": { "text": "Choose a service" },
    "action": {
      "button": "Open menu",
      "sections": [
        {
          "title": "Services",
          "rows": [{ "id": "install", "title": "Installation", "description": "On-site setup" }]
        }
      ]
    }
  }
}
```

### Location, contacts, reaction, read/typing

```bash
curl -X POST .../api/v1/whatsapp/messages/location -d '{"to":"+919876543210","latitude":28.6139,"longitude":77.2090,"name":"Office","address":"New Delhi"}'
curl -X POST .../api/v1/whatsapp/messages/contacts -d '{"to":"+919876543210","contacts":[{"name":{"formatted_name":"Support","phones":[{"phone":"+911234567890"}]}}]}'
curl -X POST .../api/v1/whatsapp/messages/reaction -d '{"to":"+919876543210","messageId":"wamid.xxx","emoji":"👍"}'
curl -X POST .../api/v1/whatsapp/messages/read -d '{"messageId":"wamid.xxx","typingIndicator":true}'
```

### Unified send endpoint

`POST /api/v1/whatsapp/messages` accepts every type via `"type"`:

```json
{ "to": "+919876543210", "type": "text", "text": "Hello" }
{ "to": "+919876543210", "type": "template", "templateId": "...", "params": {"1": "Aarav"} }
{ "to": "+919876543210", "type": "image", "mediaUrl": "https://...", "caption": "..." }
{ "to": "+919876543210", "type": "interactive", "interactive": { "...": "..." } }
{ "to": "+919876543210", "type": "location", "latitude": 28.6, "longitude": 77.2 }
{ "to": "+919876543210", "type": "contacts", "contacts": [ ] }
{ "to": "+919876543210", "type": "reaction", "messageId": "wamid.xxx", "emoji": "👍" }
```

### Window / opt-out checks

```bash
curl "https://ap-flow.connect-bui2.workers.dev/api/v1/whatsapp/window?phone=%2B919876543210" \
  -H "Authorization: Bearer $APFLOW_API_KEY"
```

Response data: `{ phone, window_open, expires_at, opted_out, conversation_id, lead_id }`.

### Media upload and download

```bash
curl -X POST https://ap-flow.connect-bui2.workers.dev/api/v1/whatsapp/media \
  -H "Authorization: Bearer $APFLOW_API_KEY" \
  -F "file=@invoice.pdf"
# -> { "data": { "media_id": "123456789", "mime": "application/pdf", "size": 54321 } }

curl "https://ap-flow.connect-bui2.workers.dev/api/v1/whatsapp/media/123456789" \
  -H "Authorization: Bearer $APFLOW_API_KEY" -o received.bin
```

---

## 3. Endpoint reference (`/api/v1`)

Every route below is also in the OpenAPI spec with required scope and parameters.

### System

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | public | Database health check |
| GET | `/api/v1/me` | read | API key identity, scopes, last use |
| GET | `/api/v1/settings` | read | Masked workspace settings |
| PUT | `/api/v1/settings` | admin | Update `meta`, `metaAds`, `email`, `sending` |
| GET | `/api/v1/overview` | read | Cross-channel marketing overview |
| GET | `/api/v1/dashboard` | read | WhatsApp dashboard metrics and recent campaigns |

`PUT /api/v1/settings` body uses the same keys as the dashboard settings form: `{ "meta": { "wabaId", "phoneNumberId", "appId", "graphVersion", "verifyToken", "accessToken", "appSecret", "clearToken" }, "metaAds": {...}, "email": {...}, "sending": { "defaultCountry", "maxRate" } }`.

### Leads and contacts

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/leads` | read | List/search leads (`status`, `channel`, `assignee`, `source`, `q`, `limit`, `offset`) |
| POST | `/api/v1/leads` | leads:write | Create/ingest a lead — idempotent on `(sourceId, externalId)` |
| GET | `/api/v1/leads/{id}` | read | Lead + contact + identities + timeline |
| PATCH | `/api/v1/leads/{id}` | leads:write | Stage, priority, assignee, title, description, value, note |
| GET | `/api/v1/leads/{id}/events` | read | Lead event log |
| GET | `/api/v1/contacts` | read | Search unified contacts (`q`, `limit`, `offset`) |
| POST | `/api/v1/contacts` | leads:write | Find/create a contact by channel identity |
| GET | `/api/v1/contacts/{id}` | read | Contact + identities |
| PATCH | `/api/v1/contacts/{id}` | leads:write | Name, company, email, phone, notes |
| POST | `/api/v1/contacts/{id}/identities` | leads:write | Link another channel identity |

Create lead example:

```json
{
  "channel": "WEB",
  "sourceId": "builtin:web",
  "externalId": "form-991",
  "title": "Pricing enquiry",
  "description": "Need 500 units",
  "contact": { "name": "Meera", "phone": "+919876543210", "email": "meera@example.com", "company": "Acme" },
  "value": 25000,
  "priority": "HIGH",
  "occurredAt": "2026-12-19T10:00:00Z"
}
```

### Inbox and conversations

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/conversations` | read | List conversations with filters (`filter=all|unread|open|needs_template`, `channel`, `status`, `source`, `assignee`, `q`, `limit`, `offset`) |
| GET | `/api/v1/conversations/counts` | read | All/unread/open/needs-template counts |
| POST | `/api/v1/conversations` | inbox:write | Open/create WhatsApp conversation `{ phone, name? }` |
| GET | `/api/v1/conversations/{id}` | read | Conversation, messages, lead detail |
| PATCH | `/api/v1/conversations/{id}` | inbox:write | Rename contact `{ name }` |
| POST | `/api/v1/conversations/{id}/read` | inbox:write | Mark read |
| POST | `/api/v1/conversations/{id}/mode` | inbox:write | `{ "mode": "AUTO" | "HUMAN" }` |
| GET | `/api/v1/conversations/{id}/messages` | read | List messages (`before`, `limit`) |
| POST | `/api/v1/conversations/{id}/messages` | whatsapp:send | Send any supported type in-thread; body accepts `kind` or `type` + send fields |
| GET | `/api/v1/conversations/{id}/messages/{messageId}/media` | read | Authenticated inbound media proxy |

Non-WhatsApp conversations return `409 CHANNEL_READ_ONLY` on send.

### WhatsApp direct capabilities

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/whatsapp/window?phone=` | read | Window and suppression check |
| GET | `/api/v1/whatsapp/phone` | read | Connected phone number details |
| GET | `/api/v1/whatsapp/status` | read | Test WABA + phone connection |
| POST | `/api/v1/whatsapp/subscribe` | whatsapp:manage | Subscribe app to WABA, returns subscribed apps |
| POST | `/api/v1/whatsapp/messages` | whatsapp:send | Unified send |
| POST | `/api/v1/whatsapp/messages/text` | whatsapp:send | Free-form text |
| POST | `/api/v1/whatsapp/messages/template` | whatsapp:send | Approved template |
| POST | `/api/v1/whatsapp/messages/media` | whatsapp:send | Image/video/document/audio/sticker |
| POST | `/api/v1/whatsapp/messages/interactive` | whatsapp:send | Buttons/list/CTA URL |
| POST | `/api/v1/whatsapp/messages/location` | whatsapp:send | Location |
| POST | `/api/v1/whatsapp/messages/contacts` | whatsapp:send | Contact cards |
| POST | `/api/v1/whatsapp/messages/reaction` | whatsapp:send | Reaction |
| POST | `/api/v1/whatsapp/messages/read` | whatsapp:manage | Mark read + optional typing indicator |
| POST | `/api/v1/whatsapp/media` | whatsapp:send | Multipart upload to Meta media id |
| GET | `/api/v1/whatsapp/media/{mediaId}` | read | Download media |
| GET | `/api/v1/whatsapp/suppressions` | read | List opt-outs |
| POST | `/api/v1/whatsapp/suppressions` | whatsapp:manage | Add `{ phone, reason? }` |
| DELETE | `/api/v1/whatsapp/suppressions?phone=` | whatsapp:manage | Remove opt-out |

### WhatsApp templates

Template creation body matches the builder (`parseTemplateBody`): `name`, `language`, `category` (`MARKETING`|`UTILITY`), `header_type` (`NONE`|`TEXT`|`IMAGE`|`VIDEO`|`DOCUMENT`), `header_text`, `header_media_url`, `body_text`, `footer_text`, `buttons[]`, `samples{}`, `submit` (default true).

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/whatsapp/templates?status=` | read | List templates + counts |
| POST | `/api/v1/whatsapp/templates` | whatsapp:manage | Create (and optionally submit) |
| GET | `/api/v1/whatsapp/templates/{id}` | read | Template + review events |
| PATCH | `/api/v1/whatsapp/templates/{id}` | whatsapp:manage | Update draft |
| DELETE | `/api/v1/whatsapp/templates/{id}` | whatsapp:manage | Delete draft |
| POST | `/api/v1/whatsapp/templates/{id}/submit` | whatsapp:manage | Submit to Meta |
| POST | `/api/v1/whatsapp/templates/{id}/duplicate` | whatsapp:manage | Duplicate as draft |
| POST | `/api/v1/whatsapp/templates/{id}/test` | whatsapp:send | Test send `{ to, params?, mediaUrl? }` |
| POST | `/api/v1/whatsapp/templates/sync` | whatsapp:manage | Sync statuses from Meta |

### WhatsApp campaigns and imports

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/whatsapp/campaigns` | read | List campaigns |
| POST | `/api/v1/whatsapp/campaigns` | campaigns:write | Create from `importId` **or** inline `recipients[]`; optional `start: true` |
| GET | `/api/v1/whatsapp/campaigns/{id}` | read | Campaign, stats, recipients page (`page`, `status`) |
| POST | `/api/v1/whatsapp/campaigns/{id}/action` | campaigns:write | `{ "action": "start"|"pause"|"resume"|"cancel" }` |
| GET | `/api/v1/whatsapp/campaigns/{id}/recipients` | read | Recipient page |
| GET | `/api/v1/whatsapp/campaigns/{id}/export` | read | CSV recipient report |
| POST | `/api/v1/whatsapp/imports` | campaigns:write | Multipart `file` (`.xlsx`/`.csv`) + `templateId` |
| GET | `/api/v1/whatsapp/imports/{id}` | read | Import summary + preview |
| POST | `/api/v1/whatsapp/imports/{id}/validate` | campaigns:write | Validate with `{ mapping: { phone, vars, media?, optIn? } }` |
| GET | `/api/v1/whatsapp/imports/{id}/export` | read | Invalid rows CSV |

Inline campaign example:

```json
{
  "name": "Diwali offers",
  "templateId": "tpl_xxx",
  "rate": 20,
  "start": true,
  "recipients": [
    { "phone": "+919876543210", "params": { "1": "Aarav", "2": "DIWALI" } },
    { "phone": "+919876543211", "params": { "1": "Meera", "2": "DIWALI" } }
  ]
}
```

`rate` is messages per second (1–80). Suppressed numbers are queued as `SKIPPED`. Sending starts immediately via `after()` and continues through the every-minute cron with retries for transient errors.

### Lead sources (custom website forms)

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/lead-sources` | read | List built-in and custom sources with lead counts |
| POST | `/api/v1/lead-sources` | sources:manage | Create custom source `{ name, description?, preset?, mapping?, allowedIps?, cors?, dedupeWindowMinutes?, enabled? }` |
| POST | `/api/v1/lead-sources/preview` | read | Preview `{ payload, mapping }` |
| GET | `/api/v1/lead-sources/{id}` | read | Get custom source |
| PATCH | `/api/v1/lead-sources/{id}` | sources:manage | Update source/config/rotation-independent settings |
| DELETE | `/api/v1/lead-sources/{id}` | sources:manage | Delete, or archive if it has leads |
| POST | `/api/v1/lead-sources/{id}/rotate` | sources:manage | Rotate secret (old URL stops working) |

Presets: `custom`, `contact-form-7`, `elementor`, `webflow`, `zapier`. Mapping fields: `externalId`, `name`, `phone`, `email`, `company`, `message`, `title`, `occurredAt` (dot paths supported).

### Marketplaces

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/marketplaces/connectors` | read | List connectors, webhook URLs, pull state |
| PUT | `/api/v1/marketplaces/connectors/{provider}` | sources:manage | Save connector (`enabled`, `allowedIps`, `credentials`, `pollEnabled`, `everyMinutes`, `backfillDays`, `rotateSecret`) |
| POST | `/api/v1/marketplaces/connectors/{provider}/sync` | sources:manage | Manual pull sync (`indiamart`, `tradeindia`) |

Providers: `indiamart` (push + pull), `tradeindia` (pull), `alibaba` (push bridge/import), `justdial` (push), `generic` (push/import).

### Meta Ads and tracking

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/ads` | read | Overview: connection, hierarchy, responses, links, events, stats, daily |
| GET | `/api/v1/ads/connection` | read | Test Meta Ads connection |
| POST | `/api/v1/ads/sync` | ads:write | Mirror campaigns/ad sets/ads from Meta |
| POST | `/api/v1/ads/campaigns` | ads:write | Create full campaign hierarchy (`mode` `LEAD_FORM`|`WHATSAPP`|`LANDING`) |
| POST | `/api/v1/ads/status` | ads:write | `{ level: "campaign"|"adset"|"ad", id, status: "ACTIVE"|"PAUSED" }` |
| GET | `/api/v1/ads/lead-forms` | read | List Meta lead forms |
| POST | `/api/v1/ads/lead-forms` | ads:write | Create lead form `{ name, customQuestion?, privacyPolicyUrl? }` |
| GET | `/api/v1/ads/responses?type=` | read | List responses (`LEAD_AD`|`CTWA`|`LANDING_FORM`) |
| GET | `/api/v1/ads/tracking-links` | read | List `/t/<slug>` links with clicks/leads |
| POST | `/api/v1/ads/tracking-links` | ads:write | Create tracking link |
| PATCH | `/api/v1/ads/tracking-links/{id}` | ads:write | Update tracking link |
| DELETE | `/api/v1/ads/tracking-links/{id}` | ads:write | Delete tracking link |

### Email marketing

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/email` | read | Overview: settings, stats, audience, warmup, campaigns, suppressions, events |
| GET | `/api/v1/email/campaigns` | read | List campaigns |
| POST | `/api/v1/email/campaigns` | email:write | Create draft `{ name, subject, preheader?, fromName?, fromEmail?, replyTo?, htmlBody?, textBody? }` |
| GET | `/api/v1/email/campaigns/{id}` | read | Campaign + recipients |
| DELETE | `/api/v1/email/campaigns/{id}` | email:write | Delete draft |
| POST | `/api/v1/email/campaigns/{id}/action` | email:write | `{ "action": "start"|"pause"|"resume"|"cancel" }` |
| GET | `/api/v1/email/audience` | read | Unified email audience |
| POST | `/api/v1/email/audience` | email:write | Add contact `{ name?, email, company? }` |
| GET | `/api/v1/email/suppressions` | read | List suppressions |
| POST | `/api/v1/email/suppressions` | email:write | Add `{ email, reason? }` |
| DELETE | `/api/v1/email/suppressions?email=` | email:write | Remove suppression |
| GET | `/api/v1/email/deliverability` | read | SPF/DKIM/DMARC + warmup state + webhook URL |
| POST | `/api/v1/email/test` | email:write | Send test email `{ to, subject? }` |

### Schedules

Every marketing activity can be scheduled. The same schedule engine powers the `/schedules` page, the inline controls in the WhatsApp campaign wizard, campaign detail, inbox composer/template picker, email campaigns and Meta Ads setup/hierarchy, and the API below.

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/schedules` | read | List schedules. Filters: `status`, `kind`, `targetId`, `upcoming=true`, `limit`, `offset` |
| POST | `/api/v1/schedules` | schedules:manage | Create a schedule `{ name?, kind, targetId?, payload, runAt, timezone?, scheduleType?, recurrence? }` |
| GET | `/api/v1/schedules/kinds` | read | Activity kinds with payload fields, examples and recurrence support |
| POST | `/api/v1/schedules/preview` | read | Preview next runs `{ runAt?, timezone?, recurrence, count? }` |
| GET | `/api/v1/schedules/{id}` | read | Schedule, linked target, next runs and recent runs |
| PATCH | `/api/v1/schedules/{id}` | schedules:manage | Edit name/payload/time/recurrence while `SCHEDULED` or `PAUSED` |
| DELETE | `/api/v1/schedules/{id}` | schedules:manage | Cancel a schedule |
| POST | `/api/v1/schedules/{id}/cancel` | schedules:manage | Cancel a schedule |
| POST | `/api/v1/schedules/{id}/pause` | schedules:manage | Pause a recurring schedule |
| POST | `/api/v1/schedules/{id}/resume` | schedules:manage | Resume a paused recurring schedule |
| POST | `/api/v1/schedules/{id}/duplicate` | schedules:manage | Duplicate, optionally with a new `{ name, runAt }` |
| POST | `/api/v1/schedules/{id}/run-now` | schedules:manage | Execute one occurrence immediately |
| GET | `/api/v1/schedules/{id}/runs` | read | Run history (`limit`) |

Activity kinds:

| Kind | Target | Recurring | Payload |
| --- | --- | --- | --- |
| `whatsapp.message` | none | Yes | Any direct-send payload: `{ to, type, text }`, `{ to, type:"template", templateId, params, mediaUrl? }`, media, interactive, location, contacts or reaction |
| `whatsapp.campaign.action` | WhatsApp campaign id | No | `{ "action": "start" \| "pause" \| "resume" \| "cancel" }` |
| `email.campaign.action` | Email campaign id | Start on a `DRAFT` only | `{ "action": "start" \| "pause" \| "resume" \| "cancel" }` |
| `ads.status` | none | No | `{ "level": "campaign" \| "adset" \| "ad", "id": "238...", "status": "ACTIVE" \| "PAUSED" }` |
| `ads.hierarchy.status` | none | No | `{ "campaignId"?, "adsetId"?, "adId"?, "status": "ACTIVE" \| "PAUSED" }` (at least one id) |

Timing and recurrence:

- `runAt` is an ISO date/time. For one-time schedules it must be in the future.
- `timezone` is an IANA zone (for example `Asia/Kolkata`); it defaults to `UTC`.
- `recurrence` is `{ "frequency": "daily" \| "weekly" \| "monthly", "interval": 1, "time": "09:00", "weekdays": [1,3,5]?, "dayOfMonth": 1? }`. `weekdays` uses `0` = Sunday … `6` = Saturday. `time` is local to `timezone`.
- Recurring schedules are supported only for `whatsapp.message` and `email.campaign.action` with `action=start`. A recurring email start clones the draft campaign for every run, then starts the clone.
- `scheduleType` can be `once` or `recurring`; sending `recurrence` implies `recurring`.
- Meta Ads setup with a schedule is always created `PAUSED`; the schedule activates the campaign, ad set and ad together.
- A scheduled WhatsApp send is evaluated at run time. If the 24-hour window is closed or the contact opted out, the run fails clearly in the run history and `schedule.failed` webhook — no message is sent, no template is substituted and the run is not silently skipped.
- Schedules execute from the every-minute cron (`POST /api/jobs/tick`) under the existing job lock. One-time schedules become `COMPLETED`; recurring schedules advance to the next occurrence. Failed runs become `FAILED` and are not retried automatically.
- `schedule.created`, `schedule.updated`, `schedule.cancelled`, `schedule.paused`, `schedule.resumed`, `schedule.executed` and `schedule.failed` are emitted as outbound webhook events.

Inline scheduling on existing endpoints: add `scheduledAt` (or a `schedule` object with `runAt`/`timezone`/`recurrence`) to `POST /api/v1/whatsapp/messages*`, `POST /api/v1/conversations/{id}/messages`, `POST /api/v1/whatsapp/campaigns` (with `start`), `POST /api/v1/whatsapp/campaigns/{id}/actions`, `POST /api/v1/email/campaigns/{id}/action`, `POST /api/v1/ads/campaigns` and `POST /api/v1/ads/{level}/{id}/status`. The response then contains `{ "schedule": ... }` instead of performing the action immediately. Without a schedule field the endpoint behaves exactly as before.

Example — schedule a template, then a recurring email start:

```bash
curl -X POST "$BASE/api/v1/schedules" \
  -H "Authorization: Bearer $APF_KEY" -H "Content-Type: application/json" \
  -d '{
    "name": "Order follow-up",
    "kind": "whatsapp.message",
    "payload": { "to": "+919876543210", "type": "template", "templateName": "order_update", "language": "en_US", "params": { "1": "Aarav" } },
    "runAt": "2027-01-05T04:30:00.000Z",
    "timezone": "Asia/Kolkata",
    "scheduleType": "recurring",
    "recurrence": { "frequency": "weekly", "interval": 1, "time": "10:00", "weekdays": [1, 4] }
  }'

curl -X POST "$BASE/api/v1/schedules/preview" \
  -H "Authorization: Bearer $APF_KEY" -H "Content-Type: application/json" \
  -d '{ "timezone": "Asia/Kolkata", "recurrence": { "frequency": "daily", "interval": 1, "time": "09:00" }, "count": 5 }'
```

### Admin: API keys and outbound webhooks

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/api-keys` | admin | List keys (prefixes only) |
| POST | `/api/v1/api-keys` | admin | Create key `{ name, scopes? }` — secret returned once |
| DELETE | `/api/v1/api-keys/{id}` | admin | Revoke key |
| GET | `/api/v1/webhooks/events` | webhooks:manage | Event catalog |
| GET | `/api/v1/webhooks/subscriptions` | webhooks:manage | List subscriptions |
| POST | `/api/v1/webhooks/subscriptions` | webhooks:manage | Create `{ name, url, events: ["lead.created"]|["*"], channels?, enabled? }` |
| GET | `/api/v1/webhooks/subscriptions/{id}` | webhooks:manage | Get subscription |
| PATCH | `/api/v1/webhooks/subscriptions/{id}` | webhooks:manage | Update subscription |
| DELETE | `/api/v1/webhooks/subscriptions/{id}` | webhooks:manage | Delete subscription |
| POST | `/api/v1/webhooks/subscriptions/{id}/rotate` | webhooks:manage | Rotate signing secret (returned once) |
| POST | `/api/v1/webhooks/subscriptions/{id}/test` | webhooks:manage | Send `test` event |
| GET | `/api/v1/webhooks/deliveries` | webhooks:manage | List deliveries (`subscriptionId`, `status`, `limit`) |
| GET | `/api/v1/webhooks/deliveries/{id}` | webhooks:manage | Get delivery |
| POST | `/api/v1/webhooks/deliveries/{id}/replay` | webhooks:manage | Reset attempts and deliver now |

---

## 4. Inbound webhooks (platform → ap_flow)

All receivers are dedicated and idempotent where the underlying domain is idempotent. Existing legacy URLs continue to work.

| Platform | Dedicated endpoint | Auth / verification |
| --- | --- | --- |
| Meta WhatsApp Cloud API | `GET/POST /api/webhooks/whatsapp` | GET `hub.mode=subscribe` + `hub.verify_token`; POST `X-Hub-Signature-256` HMAC-SHA256 of raw body using Meta app secret |
| Meta Lead Ads | `GET/POST /api/webhooks/meta-leads` | Same Meta verify/signature; only `leadgen` field processed |
| Meta combined (legacy) | `GET/POST /api/webhook` | Same as above, handles `messages`, `message_template_status_update` and `leadgen` |
| Marketplaces | `POST /api/webhooks/marketplaces/{provider}/{secret}` | Secret path (timing safe), optional IP/CIDR allowlist, provider must be enabled |
| Custom website forms | `POST /api/webhooks/lead-sources/{id}/{secret}` | Per-source secret path, optional IP allowlist and CORS; JSON or form-encoded |
| Email provider | `POST /api/webhooks/email` (alias of `/api/email/webhook`) | `?secret=` / `x-apflow-secret` / `Authorization: Bearer` |
| Landing tracker | `POST /api/webhooks/tracking` (alias of `/api/track`) | Public CORS, slug-based |
| Landing click redirect | `GET /t/{slug}` | Public 302 with UTM/fbclid forwarding + `apf_sid` |
| Pixel | `GET /api/track/pixel` | Public 1×1 GIF |
| Tracking script | `GET /api/track/script?slug=` | Public JS snippet |
| Unsubscribe | `GET/POST /api/email/unsubscribe?token=` | Public token; POST is RFC 8058 one-click |

### Meta WhatsApp payload handling

`POST /api/webhooks/whatsapp` accepts the standard Cloud API envelope:

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "WABA_ID",
    "changes": [{
      "field": "messages",
      "value": {
        "messaging_product": "whatsapp",
        "contacts": [{ "wa_id": "919876543210", "profile": { "name": "Meera" } }],
        "messages": [{
          "from": "919876543210",
          "id": "wamid.inbound.xxx",
          "timestamp": "1766148000",
          "type": "text",
          "text": { "body": "Hi" }
        }]
      }
    }]
  }]
}
```

Processing: records every change in `webhook_events`; resolves/creates contact, conversation and lead; stores message and media metadata; opens a 24-hour service window (`last_inbound_at + 24h`); increments unread; detects `STOP`/`unsubscribe`/`opt-out` into `suppressions`; records CTWA referrals (`message.referral`) as `CTWA` responses and best-effort CAPI `LeadSubmitted`; handles statuses (`sent`, `delivered`, `read`, `failed`) for both messages and campaign recipients; handles `message_template_status_update`; handles `leadgen` on `/api/webhooks/meta-leads` and legacy `/api/webhook`.

Always returns `200 EVENT_RECEIVED` after processing so Meta does not replay batches (except invalid signature `401` or malformed JSON `400`).

### Marketplace payload handling

`POST /api/webhooks/marketplaces/{provider}/{secret}` accepts single objects, arrays, and provider list wrappers (`RESPONSE`, `inquiries`, `lead_list`, `data`, `result`, …). Parsers normalize IndiaMART (`UNIQUE_QUERY_ID`), TradeIndia (`rfi_id`), Alibaba bridge, JustDial and generic field names into `{ externalId, title, description, contact, occurredAt, payload }`, then call the shared idempotent lead ingestion. Authenticated push failures are tracked; connectors auto-disable after 48 hours of continuous failures. The secret URL is a bearer secret — rotating invalidates it immediately.

### Custom lead-source payload handling

`POST /api/webhooks/lead-sources/{id}/{secret}` accepts JSON object/array, common wrappers (`data`, `lead`, `fields`, `payload`, `submission`, …), list keys or form-encoded bodies. Field mapping uses configured dot paths first, then auto-detection. Duplicate protection uses `(source, externalId)` or a `source + contact + canonical payload` SHA-256 fingerprint inside the source's configurable dedupe window (default 10 minutes).

### Email provider payload handling

`POST /api/webhooks/email` (or `/api/email/webhook`) accepts a single event, an array, or `{ "events": [...] }`:

```json
{ "email": "user@example.com", "type": "bounce", "campaignId": "cmp_xxx", "reason": "hard bounce" }
```

Types: `bounce` / `hard_bounce`, `complaint` / `spam`, `unsubscribe` / `unsub`, `delivered`. Bounce/complaint/unsubscribe suppress the address; bounce/complaint update recipient status; delivered marks recipient delivered and campaign counts refresh.

---

## 5. Outbound webhooks (ap_flow → your endpoint)

Create subscriptions under **Settings → API & Webhooks** or `POST /api/v1/webhooks/subscriptions`.

Available event types (`GET /api/v1/webhooks/events`):

- `lead.created`, `lead.updated`
- `conversation.created`
- `message.inbound`, `message.outbound`, `message.status_updated`
- `campaign.status_changed`
- `template.status_changed`
- `email.campaign_status_changed`, `email.event`
- `marketplace.lead_ingested`
- `tracking.lead_created`
- `*` wildcard

Optional `channels[]` filter limits events by channel/source (e.g. `WHATSAPP`, `META_ADS`). Leave empty to receive all matching events.

### Delivery envelope

```json
{
  "id": "evt_...",
  "type": "lead.created",
  "created_at": "2026-12-19T10:15:00.000Z",
  "data": { "lead": { "...": "..." } }
}
```

Headers:

```http
Content-Type: application/json
User-Agent: ap-flow-webhooks/1.0
X-Apflow-Event: lead.created
X-Apflow-Delivery: dlv_...
X-Apflow-Event-Id: evt_...
X-Apflow-Timestamp: 1766148900
X-Apflow-Signature: sha256=<hex hmac>
```

Signature = `HMAC-SHA256(secret, timestamp + "." + rawBody)` hex, prefixed `sha256=`.

Node verification:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verifyApflowWebhook(rawBody, headers, secret) {
  const timestamp = headers["x-apflow-timestamp"];
  const expected = "sha256=" + createHmac("sha256", secret)
    .update(timestamp + "." + rawBody)
    .digest("hex");
  const a = Buffer.from(headers["x-apflow-signature"] || "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

Retries: first attempt runs immediately via `after()`; the minute cron drains pending deliveries. Up to 6 attempts with backoff 1m, 5m, 30m, 2h, 6h. Each attempt is stored in `webhook_deliveries` with HTTP status and response snippet. Replay manually via API/UI. Return any `2xx` to acknowledge.

---

## 6. Public tracking and email links

### `GET /t/{slug}`

302 redirect to the tracking link's destination. Merges link UTM defaults with incoming UTM/fbclid (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`), appends a fresh `apf_sid` session id, records a `CLICK` tracking event, increments link clicks.

### `POST /api/track` (alias `POST /api/webhooks/tracking`)

CORS `*`. Body:

```json
{
  "slug": "abc12345",
  "event": "LEAD",
  "sessionId": "apf_sid",
  "url": "https://landing.example/thank-you",
  "referrer": "https://facebook.com/...",
  "meta": { "utm_source": "meta", "fbclid": "..." },
  "lead": { "name": "Meera", "phone": "+919876543210", "email": "meera@example.com", "company": "Acme", "message": "Need pricing" }
}
```

Events: `CLICK`, `PAGE_VIEW`, `FORM_SUBMIT`, `LEAD`, `WHATSAPP_CLICK`, `CONVERSION` (aliases like `VIEW`, `SUBMIT`, `PURCHASE` normalize). `LEAD`/`FORM_SUBMIT` with contact details creates a `META_ADS` lead, a `LANDING_FORM` response and increments link leads.

### Unsubscribe

`GET /api/email/unsubscribe?token=...` renders a confirmation page (or JSON when `Accept: application/json`). `POST` handles RFC 8058 one-click (`List-Unsubscribe-Post`). Every campaign email includes the tokenized link plus one-click headers.

---

## 7. Legacy dashboard API (session-cookie authenticated)

These remain for the built-in UI and scripts that reuse a browser session cookie (`waba_session`). Prefer `/api/v1` with an API key for integrations. All paths below are implemented and unchanged in behavior.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/auth/login`, `POST /api/auth/logout` |
| Health/settings | `GET /api/health`, `GET/PUT /api/settings`, `POST /api/settings/test`, `GET/POST /api/settings/webhook` |
| Dashboard | `GET /api/dashboard` |
| Leads | `GET/POST /api/leads`, `GET/PATCH /api/leads/{id}` |
| Inbox | `GET/POST /api/inbox`, `GET /api/inbox/counts`, `GET/PATCH /api/inbox/{id}`, `GET/POST /api/inbox/{id}/messages`, `POST /api/inbox/{id}/mode`, `POST /api/inbox/{id}/read`, `GET /api/inbox/{id}/media/{messageId}` |
| Templates | `GET/POST /api/templates`, `GET/PATCH/DELETE /api/templates/{id}`, `POST /api/templates/{id}/submit`, `POST /api/templates/{id}/duplicate`, `POST /api/templates/{id}/test`, `POST /api/templates/sync` |
| Imports/campaigns | `POST /api/imports`, `GET /api/imports/{id}`, `POST /api/imports/{id}/validate`, `GET /api/imports/{id}/export`, `GET/POST /api/campaigns`, `GET /api/campaigns/{id}`, `POST /api/campaigns/{id}/action`, `GET /api/campaigns/{id}/export`, `GET /api/sample-excel` |
| Media | `POST /api/media`, `GET /api/media/{id}` |
| Suppressions | `GET/POST/DELETE /api/suppressions` |
| Lead sources | `GET/POST /api/lead-sources`, `PATCH/DELETE /api/lead-sources/{id}`, `POST /api/lead-sources/{id}/rotate`, `POST /api/lead-sources/preview` |
| Marketplaces | `GET /api/connectors`, `PUT/POST /api/connectors/{provider}` |
| Meta Ads | `GET /api/ads`, `POST /api/ads/sync`, `POST /api/ads/campaigns`, `POST /api/ads/status`, `GET/POST /api/ads/lead-forms`, `GET/POST /api/ads/tracking-links`, `PATCH/DELETE /api/ads/tracking-links/{id}` |
| Email | `GET /api/email`, `GET/POST /api/email/campaigns`, `GET/DELETE /api/email/campaigns/{id}`, `POST /api/email/campaigns/{id}/action`, `GET/POST /api/email/audience`, `GET/POST/DELETE /api/email/suppressions`, `GET /api/email/deliverability`, `POST /api/email/test` |
| Admin UI extras | `GET/POST /api/api-keys`, `DELETE /api/api-keys/{id}`, `GET/POST /api/webhook-subscriptions`, `GET/PATCH/DELETE /api/webhook-subscriptions/{id}`, `POST /api/webhook-subscriptions/{id}/rotate`, `POST /api/webhook-subscriptions/{id}/test`, `GET /api/webhook-deliveries`, `POST /api/webhook-deliveries/{id}/replay` |
| Scheduler UI | `GET/POST /api/schedules`, `GET/PATCH/DELETE /api/schedules/{id}`, `POST /api/schedules/{id}/action` (`cancel`, `pause`, `resume`, `duplicate`, `run-now`) |
| Cron (secret) | `POST /api/jobs/tick` with `x-cron-secret: $CRON_SECRET` |
| Public | `GET/POST /api/webhook`, `POST /api/track`, `OPTIONS /api/track`, `GET /api/track/script`, `GET /api/track/pixel`, `GET /t/{slug}`, `GET /api/media/{id}`, `GET/POST /api/email/unsubscribe`, `POST /api/email/webhook`, `POST /api/webhooks/lead-sources/{id}/{secret}`, `POST /api/webhooks/marketplaces/{provider}/{secret}`, `GET/POST /api/webhooks/whatsapp`, `GET/POST /api/webhooks/meta-leads`, `GET/POST /api/webhooks/email`, `POST/OPTIONS /api/webhooks/tracking`, `GET /api/openapi.json` |

---

## 8. Limits and operational notes

- **WhatsApp 24-hour window:** free-form text/media/interactive/location/contacts/reactions require an open window (`409 WINDOW_CLOSED` otherwise). Templates are allowed outside the window; Meta may still reject unapproved content. Opt-outs return `409 OPTED_OUT`.
- **Template rules:** body max 1,024 chars, footer max 60, text header max 60, max 20 variables (all positional in order or all named lowercase), sample value per variable, at least 10 chars of static text when variables exist; button limits 10 quick reply, 2 URL, 1 phone, 1 copy code; address labels and URL/phone rules enforced. Media samples up to 1.6 MB stored in D1 for template review.
- **Campaigns:** rate 1–80 messages/second; retries for retryable Meta errors up to 3 attempts per recipient; stale `SENDING` claims reclaimed after 2 minutes within a 60-minute campaign retry window; fatal Meta codes fail the campaign.
- **Marketplaces:** IndiaMART/TradeIndia pull at most one call per 5 minutes, max 7 days per call, 365-day history, 5-minute overlap; credentials and secrets encrypted AES-256-GCM.
- **Email:** Cloudflare `send_email` binding `EMAIL`; warmup ramps `warmupStartLimit + (day-1)*warmupIncrement` capped by `dailyLimit`, per-minute cap `minuteLimit`; suppressed addresses skipped at send; retries up to 5 on transient provider errors; fatal config errors fail the campaign.
- **D1 limits:** rows are kept under the 2 MB D1 limit (media assets capped 1.6 MB). Bulk writes use D1 batches.

---

## 9. Deployment and configuration

```bash
cd web/ap_flow
npm install
npm test
npm run typecheck
npm run dev        # local OpenNext worker + D1
npm run deploy     # opennextjs-cloudflare build + wrangler deploy
```

Secrets: `SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`; vars: `APP_URL`, `META_GRAPH_VERSION`, `META_VERIFY_TOKEN`, `DEFAULT_COUNTRY`; bootstrap admin: `ADMIN_EMAIL`, `ADMIN_PASSWORD`. The first request creates schema tables (including `api_keys`, `webhook_subscriptions`, `webhook_deliveries`, `api_idempotency`) and runs migrations automatically.
