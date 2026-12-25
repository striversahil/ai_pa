# Digital Marketing

Single-manager daily taskbar — BUI digital marketing KRA/KPI.

Files:

- `index.ts` — `handler()` rolls today's task instances forward; `data` serves `GET /api/automations/digital-marketing/data`.
- `service.ts` — everything: roster, templates, log instances, dashboard agg + numeric metrics (Meta/B2B/Whatsapp/Email). Per-day model: not done by EOD stays as "not done" in the Incomplete tab (no overdue rewrite); remark/metrics/time/owner autosave while typing, Done / Not Done / Pending only.
- `rule.json` — handler, daily `30 3 * * *` (03:30 IST rollover), scope `digital-marketing`.

## Concepts

- **DigitalMarketingManager** — roster row (`name, role manager, order, deleted`). MIS maps manager.
- **DigitalMarketingTaskTemplate** — recurring definition (`title, frequency daily|weekly, ownerRole manager|either, ruleType/ruleJson`). MIS-owned.
- **DigitalMarketingTaskLog** — one instance per `(templateId, dueDate)`. Logs `done|skipped` + `remark` + structured `metricsJson` (Meta category/inquiries/leads, B2B 4 sources, Whatsapp counts, Email counts) + attachments.

Due grammar same as Accounts: `not_applicable` (daily Mon-Sat), `weekday` (Monday..Thursday for posts), etc. `variable_per_item` never instantiates.

## Product Database tab (2026-12-25)

Digital Marketing has a horizontal **Product Database** tab that reads the live
Product Line catalogue (active products, categories, aliases and each product's
optional type-selection choices) without rates or pricing, and reuses the
shared `ProductAttachment` media library (`components/attachments/AttachmentLibrary.tsx`).
DM users with the `digital-marketing` scope (and admins) can add/modify/delete
General and type-wise images, videos, PDFs, files and pasted links; anything
added here is immediately visible in Product Line and vice versa. Product
identity/specs/type spec remain read-only in this tab.

- `GET /api/digital-marketing/product-database` — `requireDigitalMarketing`;
  returns catalogue + attachment counts (`automations/digital-marketing/product-database.ts`).
- Media routes stay `routes/product-line-attachments.ts` with
  `requireAttachmentRead` / `requireAttachmentWrite` (Product Line writers OR
  `digital-marketing` OR admin). Product Line rates/catalogue write routes keep
  their stricter guards.

## Endpoints (worker `routes/digital-marketing.ts`, mirrored in Express)

- `GET /api/automations/digital-marketing/data?date=YYYY-MM-DD`
- `GET /api/digital-marketing/roster` (MIS) · `POST/PUT/DELETE /api/digital-marketing/roster`
- `GET /api/digital-marketing/templates` (MIS) · `POST/PUT/DELETE /api/digital-marketing/templates`
- `PATCH /api/digital-marketing/logs/:id` — log status + remark + metricsJson
- `POST /api/trigger/digital-marketing` — daily rollover (secret-gated)
