# Quotation Plan — Sales → Quotation + Quick Capture

Status: **approved** · Repo: `/home/sahildev/development/ai_pa`

> **Superseded in part (2026-12-16).** The quotation + sales-order flow below shipped and then moved on: Zoho is fully decoupled from Sales. The current behaviour — **Quotes** 🧾 (the `quotation` tab key kept), `EST-YYMMNNNN` monthly numbering, Create → `sent`, Accept → local `SO-YYMMNNNN` with an SO PDF on the dispatch floor, the Analyzer reading local quotes, and the retired 15-min Zoho cron — is documented in `architecture.md` §5.1a and §6.3. This file stays as the historical plan; the "Zoho is not discarded" decision in §1 is the one line that no longer holds.

Single source of truth for the Sales **Quotation** build: plan, execution order, files, data model, guards, deploy, verification.

> **Naming (founder, 2026-12-09):** the quotation entity is **`core_quote`** — the canonical document table and the `core_quote_*` children below. The earlier draft's `Quote` / `QuoteComment` / `CrmQuoteLink` names are replaced throughout; the module ships as `modules/core-quote/`. The `core_` DDL carries the columns; `prisma/schema.prisma` declares the same fields — **no `@default`, no auto `DateTime`** — because d1-prisma binds model keys straight onto the table and a model-side default would land camel→camel `createdAt`/`updatedAt` next to `CREATE TABLE`'s snake `created_at`/`updated_at`.

## 1. What the founder asked for

> Rename Follow up view to Quotation. Move Quick Capture first and rename it (Enquiries → Quick Capture). Quotation with complete PDF downloadable view, and its status changes to accepted or declined; if marked accepted, automatically create its SO. Quick Capture → Active Quotation flow with PDF for the client. Sales head customises the look and feel; other agents reuse that template. Inside Quotation: daily comments, full PDF rendered on screen, interaction marked in it just like Follow up — used by the sent analyzer. Accepted → directly create an unscheduled Sales Order in CRM dispatch floor. Zoho is not discarded: a quotation sent from Zoho shows as sent from source, with its items and rates in the quotation view.

| # | Confirmed decision |
|---|---|
| 1 | Sales sees the **management final price**, pre-filled under Rate, editable; rate-available items get the agent's own price. Columns **Items No. · Item Name · Rate · Qty · GST · Amount**; column names, default GST % and the GST calculation editable by the **sales head**, inherited by agents. |
| 2 | Quotation has its **own series**, re-basable from the Sales Controller (same pattern as enquiry numbering). |
| 3 | Template fixed for everyone; **only individual items editable**, pre-filled for ease. |
| 4 | **Accept** creates a **local unscheduled Sales Order** on the CRM dispatch floor. |
| 5 | The entity is **`core_quote`** (founder naming, 2026-12-09) — table, module and API naming follow it. |

**Plan correction (recorded, not silently dropped):** an earlier draft preferred `Leaderboard → Campaigns → Analyzer → Quotation → Quick Capture`. Your words are "move follow up next to Quick capture", so this plan uses **`Quotation · Quick Capture · Leaderboard · Campaigns · Analyzer · …`** — the two renamed tabs lead. Keeping Leaderboard first instead is a one-line change in `sales/tabs.ts`.

## 2. Current state (measured)

- Tabs (`frontend/src/sales/tabs.ts`): Leaderboard · Campaigns · Analyzer · Follow up · Enquiries · Customer Master · Dispatch · Field Staff · Objections · Controller.
- **Follow up** = `components/follow-up/FollowUpBoard.tsx` → `GET /api/estimates` → region columns over `sent` Zoho estimates; notes → `POST /api/estimates/:id/comments` writing `Comment` — the same rows `scripts/zoho-sent-runner.js` feeds the Analyzer AI.
- **Enquiries** = `EnquiryTracker` + `EnquiryList` + `EnquiryDetail` + `SpecificationsSection` over `/api/enquiries`.
- **No quotation layer exists.** Repo-wide, the only `quote`-named things are `PriceQuote` (D1-parsed DPP price messages — unrelated) and the ageing `founder-os_backend/src/routes/` Express skeleton (frozen). Nothing is named `core_quote*` today: the name is free.
- Enquiry items carry `rates[]`, `selectedVendor/selectedRateIdx/markup/finalRate`, and `modules/enquiries/redaction.ts#stripMarginFields` **strips them for sales**.
- **CRM has no create endpoint**: orders arrive via `crm-runner` → `syncOrders` → `insertOrders`; `ORDER_COLS` is fixed; `orderMatchesView('unscheduled')` already shows any live order with an unscheduled item — so a local order needs zero CRM-reader changes. `core_sales_order` / `core_so_line` already exist with every field the accept path needs (`referenceNumber`, `lifecycle`, `localCancelled*`, `isLocalAdded`) and `mirrorOrders` projects CRM → core.
- **PDF**: `jspdf ^4.2.1` already installed; `src/hr/salary-slip-pdf.ts` precedent; `components/PdfViewer.tsx` existing viewer.
- **Production D1**: `Enquiry` 927 (913 `sent`, 8 `rate_pending`, 4 `finalized`, 2 `rates_received`), `EstimateDetail` 200, `EnquiryThread` 56, no quote columns.

**Why clear first:** ~740 rows have no usable rate; keeping them fills the new "Ready to quote" board with unquotable rows — the same complaint again.

## 3. Target flow

```
Quick Capture (was Enquiries)                 Quotation (was Follow up)
capture items → procurement quotes →          active quotations in region columns
management decides → every item priced  ──▶  open: PDF on screen + download,
  ── Create quotation ──▶                     per-item edit (pre-filled), daily
                                              comments → Analyzer, Accept/Decline
                                              Accept → CRM floor UNSCHEDULED SO
```

Zoho stays live in the same card: a Zoho-linked quotation shows `Sent (Zoho)`/`Accepted`/`Declined` and renders **Zoho's own items + rates**, read-only.

## 4. Data model

**Migration `0221_enquiry_archive_clear_20261209.sql` (first)**

```sql
CREATE TABLE IF NOT EXISTS Enquiry_archive_20261209 AS SELECT * FROM Enquiry;
CREATE TABLE IF NOT EXISTS EnquiryComment_archive_20261209 AS SELECT * FROM EnquiryComment;
DELETE FROM Enquiry;
UPDATE Setting SET value='0' WHERE key='enquiry:daily:'||date('now','+330 minutes');
```

`Estimate`/`EstimateDetail`/`Comment` untouched; KV `enquiries:queues:v2` deleted; rollback = `INSERT INTO Enquiry SELECT * FROM Enquiry_archive_20261209;` (header comment).

**Migration `0222_core_quote_20261209.sql`** — DDL first, then `prisma/schema.prisma` models + `shared/d1-prisma.ts` registry rows (BOOL/FLOAT/DATE/ID fields + camel getters) so the Worker can read/write them. Exact wiring in §11 — **timestamps are ISO `String` TEXT, never `DateTime`**, so D1 never ends up with a camel `createdAt` beside the DDL's snake `created_at` (why every existing `core_*` table declares camelCase columns).

```sql
CREATE TABLE IF NOT EXISTS core_quote (
  id               TEXT PRIMARY KEY,
  quoteNo          TEXT NOT NULL UNIQUE,          -- QTN-YYYYMMDD-NN
  enquiryId        TEXT NOT NULL DEFAULT '',      -- source enquiry (Quick Capture)
  org              TEXT NOT NULL DEFAULT '',      -- BUI / DPG (letterhead + cert series)
  clientName       TEXT NOT NULL DEFAULT '',
  contactName      TEXT NOT NULL DEFAULT '',
  contactEmail     TEXT NOT NULL DEFAULT '',
  contactPhone     TEXT NOT NULL DEFAULT '',
  shipAddress      TEXT NOT NULL DEFAULT '',
  currency         TEXT NOT NULL DEFAULT 'INR',
  status           TEXT NOT NULL DEFAULT 'draft', -- draft | issued | sent | accepted | declined
  source           TEXT NOT NULL DEFAULT 'app',   -- app | zoho (Zoho-sent quotation, read-only)
  itemsJson        TEXT NOT NULL DEFAULT '[]',
  gstPctDefault    REAL NOT NULL DEFAULT 18,
  subTotal         REAL NOT NULL DEFAULT 0,
  gstTotal         REAL NOT NULL DEFAULT 0,
  total            REAL NOT NULL DEFAULT 0,
  issuedAt         TEXT NOT NULL DEFAULT '',
  issuedBy         TEXT NOT NULL DEFAULT '',
  sentAt           TEXT NOT NULL DEFAULT '',
  acceptedAt       TEXT NOT NULL DEFAULT '',
  declinedAt       TEXT NOT NULL DEFAULT '',
  soId             TEXT NOT NULL DEFAULT '',      -- the created local CrmSalesOrder
  soNumber         TEXT NOT NULL DEFAULT '',      -- SAL-YYMM-NNNN
  zohoEstimateId   TEXT NOT NULL DEFAULT '',
  zohoStatus       TEXT NOT NULL DEFAULT '',      -- sent | accepted | declined | confirmed (mirror)
  region           TEXT NOT NULL DEFAULT '',
  createdBy        TEXT NOT NULL DEFAULT '',
  createdAt        TEXT NOT NULL,
  updatedAt        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_enquiry ON core_quote(enquiryId);
CREATE INDEX IF NOT EXISTS idx_core_quote_status  ON core_quote(status, createdAt);
CREATE UNIQUE INDEX IF NOT EXISTS ux_core_quote_zoho ON core_quote(zohoEstimateId) WHERE zohoEstimateId <> '';

CREATE TABLE IF NOT EXISTS core_quote_item (
  id        TEXT PRIMARY KEY,
  quoteId   TEXT NOT NULL,
  no        INTEGER NOT NULL DEFAULT 0,           -- Items No.
  itemIndex INTEGER NOT NULL DEFAULT -1,          -- source enquiry item (-1 = typed)
  name      TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  qty       REAL NOT NULL DEFAULT 0,
  unit      TEXT NOT NULL DEFAULT '',
  rate      REAL NOT NULL DEFAULT 0,
  gstPct    REAL NOT NULL DEFAULT 18,
  gstAmount REAL NOT NULL DEFAULT 0,              -- stored so the PDF and the SO can never disagree
  amount    REAL NOT NULL DEFAULT 0,              -- rate*qty + gstAmount
  rateSource TEXT NOT NULL DEFAULT 'manual',      -- management | rate-available | manual
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_item_quote ON core_quote_item(quoteId, no);

CREATE TABLE IF NOT EXISTS core_quote_comment (
  id      TEXT PRIMARY KEY,
  quoteId TEXT NOT NULL,
  author  TEXT NOT NULL DEFAULT '',
  text    TEXT NOT NULL,
  kind    TEXT NOT NULL DEFAULT 'note',           -- note | status
  at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_comment_quote ON core_quote_comment(quoteId, at);

CREATE TABLE IF NOT EXISTS core_quote_so_link (
  quoteId   TEXT PRIMARY KEY,                     -- one quotation → one SO (idempotent accept)
  soId      TEXT NOT NULL,
  soNumber  TEXT NOT NULL,
  createdAt TEXT NOT NULL
);

ALTER TABLE CrmSalesOrder ADD COLUMN localCreatedAt TEXT NOT NULL DEFAULT '';
ALTER TABLE CrmSalesOrder ADD COLUMN localCreatedBy TEXT NOT NULL DEFAULT '';
```

Line items are rows (not blob `itemsJson`) because the quotation PDF sums them per GST slab, the Sales Order copies them line-for-line, and the Analyzer can aggregate them — one blob would force three re-parsers. `itemsJson` on `core_quote` stays as the **rendered snapshot** of the version that was issued (what the client received), while `core_quote_item` holds the live editable rows.

Settings: `core_quote:template` (logo, company block, bank, **columnLabels**, **defaultGstPct**, terms, footer), `core_quote:daily:<day>` counter, `so:local:next`.

`core_quote_item` line shape — one shape for HTML **and** PDF:

```ts
interface CoreQuoteItem {
  no: number; itemIndex: number; name: string; description: string;
  qty: number; unit: string; rate: number; gstPct: number;
  gstAmount: number; amount: number;
  rateSource: 'management' | 'rate-available' | 'manual';
}
```

Derived on every write: `gstAmount = round(rate×qty×gstPct/100, 2)`, `amount = rate×qty + gstAmount`; header `subTotal`/`gstTotal`/`total` recomputed in the same batch.

## 5. Backend

`founder-os_backend/src/modules/core-quote/` — `types · parse · queues · scopes · redaction · pure · update · store · routes` (≤400 lines each, `pure.ts` sync-only, handlers ≤20 lines). The directory sits beside `modules/core/` (same document-spine family as `core_sales_order`/`core_so_line`), and its store writes through `prisma.coreQuote*` (d1-prisma), never raw SQL.

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/core-quotes` | telecalling/root | paged list (50/page, `shared/paging`), `status`, `q`, `region`; Zoho status hydration |
| GET | `/api/core-quotes/prefill/:enquiryId` | telecalling/root | per-item prefill (management final → rate-available → blank), qty, unit, gstPct, labels — **no vendor** |
| POST | `/api/core-quotes` | telecalling/root | create from enquiry (409 if a live quotation exists); allocates `quoteNo` in the same batch |
| GET | `/api/core-quotes/:id` | telecalling/root | quotation + items + comments + document input |
| PATCH | `/api/core-quotes/:id` | telecalling/root | header + **individual item** edits while draft/issued; 409 after accepted/declined |
| POST | `/api/core-quotes/:id/comments` | telecalling/root | daily note → `core_quote_comment`; mirrored into `Comment` when a Zoho estimate is linked |
| POST | `/api/core-quotes/:id/issue` | telecalling/root | draft → issued (refuses with 0 items; freezes `itemsJson` snapshot) |
| POST | `/api/core-quotes/:id/send` | telecalling/root | issued → sent (PDF handed to the client; stamped `sentAt`) |
| POST | `/api/core-quotes/:id/accept` | telecalling/root | accepted **+ local unscheduled SO** (idempotent) |
| POST | `/api/core-quotes/:id/decline` | telecalling/root | declined (stamp only) |
| GET/PUT | `/api/core-quotes/template` | read: any quote viewer · write: sales-head/root | letterhead, labels, default GST, terms |
| GET/PUT | `/api/core-quotes/numbering`, `POST …/numbering/rebase` | sales-head/root | next number + re-base (same semantics as `/api/enquiries/numbering`) |

**Price visibility:** `modules/enquiries/redaction.ts` is not loosened globally — `prefill`/`:id` project `quoteRate` from `finalRate` (fallback: rate-available/shared rate); `selectedVendor`, `markup`, vendor identity never included.

**Accept → SO**

```
POST /api/core-quotes/:id/accept
 1 guard: status ∈ {draft, issued, sent} (already accepted → return the existing SO: idempotent)
 2 guard: items > 0, qty > 0, rate ≥ 0
 3 one D1 batch():
     INSERT CrmSalesOrder   soNumber 'SAL-YYMM-NNNN' (from so:local:next), referenceNumber = quoteNo,
                            customerName, region, salesperson = issuer, value = total,
                            orderStatus/shippedStatus/invoicedStatus/paidStatus = 'local',
                            sourceState='active', lifecycle='unscheduled', zohoId='',
                            localCreatedAt/localCreatedBy, createdDate = IST today
     INSERT CrmSoItem ×n    lineKey 'local:<no>', name, description, qty, rate, itemTotal,
                            dispatchState='unscheduled', tentativeDispatchDate NULL
     INSERT CrmOrderAction  ('created-from-quotation')
     INSERT core_quote_so_link  (quoteId → soId, soNumber)
     UPDATE core_quote      status='accepted', acceptedAt, soId, soNumber
 4 mirrorOrders([soId]) + invalidateCrmFloorCache()   5 notifyLive(Crm)
```

Sync safety: the runner's miss-count tombstone and false-delete confirm **skip rows with `localCreatedAt`**; `upsertItems` already ignores `local:` line keys.

**Zoho origin (request #6):** the list/detail read hydrates `zohoEstimateId`/`zohoStatus` from `Estimate` by `estNumber`/`estimateId` (the existing `attachZohoStatus`) and upserts a `core_quote` row with `source='zoho'` when a sent Zoho estimate has no app quotation — items come from `EstimateDetail.itemsJson` (real rates, real GST), status from the estimate. That row renders read-only; when ops send the same quotation from Zoho, the app-created row flips to **Sent (Zoho)** with no reconciliation job.

## 6. Frontend

| File | Change |
|---|---|
| `src/sales/tabs.ts` | rename + reorder: `quotation` ("Quotation" 📄), `quick-capture` ("Quick Capture" ⚡) first; one-time storage migration for `followup`/`enquiries` |
| `SalesWorkspace.tsx`, `views/workspace/SalesHeadDashboard.tsx` | host map under the new keys |
| `src/core-quote/` (new) | `api.ts`, `types.ts`, `queue.ts` (FE mirror), `document.ts` (pure), `template.ts`, `render.ts` + `render-parts.ts` + `render-css.ts` + `paginate.ts` (the HTML renderer), `print.ts`, `sample.ts`, `words.ts`, `useTemplateAsset.ts` |
| `components/core-quote/` (new) | `QuotationBoard`, `QuotationCard`, `QuotationDrawer`, `QuoteDocumentView` (the rendered document; jsPDF `QuotationDocument` deleted), `QuoteItemEditor`, `ZohoQuoteView` |
| `components/quote-template/` (new) | `TemplateBuilder` (full-screen shell: 6-tab nav · accordion drawer with Layout/Labels · live preview), `GeneralSection`, `HeaderFooterSection`, `TransactionSection`, `TableSection`, `TotalsSection`, `OtherSection`, `LabelsPanel`, `TemplatePreview`, `TemplateAssetField`, `AddressFormatModal`, `RichContentModal`, `controls.tsx` |
| `components/QuickCapturePanel.tsx` | today's boards + **Ready to quote** tab with **Create quotation** |
| `components/SalesControllerPanel.tsx` | **Quotation template** + **Quotation numbering** sections |

No `fetch` in components (all via `core-quote/api.ts`), `ui/*` + `lib/format` reused, live events `["core-quotes","estimates","enquiries"]`.

## 7. Guards

`core-quote-queue` (BE↔FE predicate parity) · `core-quote-document-parity` (one `QuoteDocument` input for HTML + PDF) · `core-quote-template-builder` (one renderer for preview/screen/print, paper + inch margins, 1 MB PNG/JPEG/BMP assets, design round-trip, builder surface) · `core-quote-accept-so` (exactly one unscheduled SO, idempotent replay; decline writes nothing; `localCreatedAt` set) · `core-quote-edit-rules` (item edits allowed while draft/issued, refused after accepted/declined, GST clamps 0–100) · `core-quote-zoho-readonly` (Zoho-sourced rows never write back). Existing 632 tests must stay green.

## 8. Execution order (with gates)

1. Migration **0221** (archive + clear) → verify `Enquiry`=0, archive=927, `Estimate` unchanged; delete KV `enquiries:queues:v2`.
2. Migration **0222** (`core_quote*` DDL + `CrmSalesOrder.localCreated*`) → `prisma/schema.prisma` + `d1-prisma.ts` registry → verify a `SELECT` through the Worker returns the rows.
3. Backend `modules/core-quote` + routes + guards → `tsc --noEmit` (no new errors) → `build-worker.mjs` → `smoke-worker.mjs` (89/0) → push staging (Deployment Manager handles deploys; production is human-only).
4. Frontend rename + panels → `tsc --noEmit`=0 → build → push staging (owner promotes to production via Deployment Manager).
5. Live verify on e6d6: enquiry → Ready to quote → Create quotation → edit one item → PDF → comment → Accept → CRM **Unscheduled** shows `SAL-…` with the same lines; second Accept is a no-op returning the same SO.
6. `docs/rewrite-log.md` row + `AGENTS.md` paragraph (rename, clear, `core_quote` model, local-SO rule, template ownership), commit backend first then frontend, push.

## 9. Risks & explicit calls

| Risk | Handling |
|---|---|
| Data loss on the enquiry clear | full table copy first; rollback SQL in the migration header |
| Zoho clobbering a local SO | `localCreatedAt` rows skipped by tombstone; `local:` line keys ignored |
| Sales seeing margin | only the decided price is projected; vendor/markup never leave |
| "Ready to quote" flooding the board | priced = `finalRate` **or** `rateAvailable`. Management-finalise-only is a one-line change in `core-quote/queues.ts` |
| Zoho vs app drift | Zoho rows are `source='zoho'`, rendered from Zoho, read-only; the app never writes back |
| Template locked to sales-head | enforced server-side (403), not just hidden in the UI |
| Name collision with `PriceQuote` | different system (DPP message prices); `core_quote*` never touches it |
| `core_` DDL vs Prisma drift | all timestamps are explicit `TEXT` written by the app (ISO string); d1-prisma stores `DATE_FIELDS` members as `new Date()` → same text; no column relies on a SQL default |
| prisma schema shape | models mirror the DDL field-for-field with **no `@default(now())` and no `DateTime`**; `d1-prisma.ts` gets empty BOOL/FLOAT/DATE lists for the four models, its `ID_FIELDS`, and the camel getters (`coreQuote`, `coreQuoteItem`, `coreQuoteComment`, `coreQuoteSoLink`) — all timestamps stay ISO `String` TEXT (§11) |

## 10. Out of scope

Auto-posting the local SO into Zoho Books · emailing the PDF from the app (download + share is in; Print / Save PDF is the browser's dialog) · editing after accepted/declined · a read-only archive screen over `Enquiry_archive_20261209` · GST e-invoice/GSTR-1 export.

**Template builder (2026-12-09, shipped after the first release).** The template became `schemaVersion:2` + a nested `design` (one Setting, no migration, flat aliases still derived on save) and got the Zoho-Books-style **Edit Template** builder in Sales Controller: paper/orientation/margins, typography, watermark, header/footer letterhead bands with uploaded or built-in artwork and custom rich content, company + logo + address format, Bill To/Ship To, metadata labels, the column manager, totals, notes/bank/terms/signature. Preview, on-screen document and Print / Save PDF share ONE HTML renderer (`core-quote/render.ts`); jsPDF and `QuotationDocument.tsx` were deleted. Deliberately still out of scope because the quotation row has no such data: **HSN/SAC column, line-level discounts, shipping/SAC, a per-quote subject/description, place of supply and custom item fields** — the builder shows those controls disabled and says why instead of inventing a field or a money change.

## 11. Prisma + d1-prisma wiring (the one place `core_` and Prisma meet)

The D1 Driver never renames columns: `buildData`/`buildWhere` bind model keys as-is and `deserialize` returns the row as stored. That is why `core_enquiry`/`core_so_line`/`core_sales_order` keep camelCase TEXT columns — their DDL declares them camelCase. `core_quote*` follows the same rule, and its Prisma models carry **no `@default`**:

```prisma
model core_quote {
  id             String  @id
  quoteNo        String
  enquiryId      String  @default("")
  org            String  @default("")
  clientName     String  @default("")
  contactName    String  @default("")
  contactEmail   String  @default("")
  contactPhone   String  @default("")
  shipAddress    String  @default("")
  currency       String  @default("INR")
  status         String  @default("draft")
  source         String  @default("app")
  itemsJson      String  @default("[]")
  gstPctDefault  Float   @default(18)
  subTotal       Float   @default(0)
  gstTotal       Float   @default(0)
  total          Float   @default(0)
  issuedAt       String  @default("")
  issuedBy       String  @default("")
  sentAt         String  @default("")
  acceptedAt     String  @default("")
  declinedAt     String  @default("")
  soId           String  @default("")
  soNumber       String  @default("")
  zohoEstimateId String  @default("")
  zohoStatus     String  @default("")
  region         String  @default("")
  createdBy      String  @default("")
  createdAt      String
  updatedAt      String
}
```

(String columns may keep a `@default("")` — it matches the DDL exactly and never produces a second column. The rule that matters is: **no `@default(now())`, no `DateTime`**, because those are the two that would bind a different value than the declaration wrote.)

`core_quote_item`, `core_quote_comment` and `core_quote_so_link` follow the same pattern (`createdAt`/`updatedAt`/`at` as `String`), and the register in `shared/d1-prisma.ts` adds:

```ts
// BOOL_FIELDS / FLOAT_FIELDS
core_quote: [], core_quote_item: [], core_quote_comment: [], core_quote_so_link: [],
// DATE_FIELDS — none (all timestamps are ISO TEXT)
// ID_FIELDS
core_quote: 'id', core_quote_item: 'id', core_quote_comment: 'id', core_quote_so_link: 'quoteId',
// getters
get coreQuote() { return this.model('core_quote'); }
get coreQuoteItem() { return this.model('core_quote_item'); }
get coreQuoteComment() { return this.model('core_quote_comment'); }
get coreQuoteSoLink() { return this.model('core_quote_so_link'); }
```

The accept batch is the one place that needs cross-table atomicity, and `prisma.$d1.batch([...])` takes raw statements there (same shape `modules/crm/store-parts/io.ts#insertOrders` already uses) — every column named explicitly, never a model-side default.