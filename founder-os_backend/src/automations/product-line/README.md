# Product Line

Vendor-quote catalogue built from the founder-authored KYP schema.

> **Schema v3 is the sole truth (2026-12-01).**
> `resources/json/kyp/bui_milling_vendor_kyp_schema_v3.json` defines products
> (103), categories (11), aliases (453), the per-product spec contract and the
> prose ask prompts. Products and the spec-ask are GENERATED from it:
>
> ```
> node scripts/gen-kyp-catalog.mjs          # resources/json/kyp/*.json →
>                                           #   src/automations/product-line/kyp-catalog.ts
>                                           #   migrations/0192_kyp_catalog_v3_seed.sql
> node scripts/gen-kyp-catalog.mjs --check  # what the kyp-schema guard runs
> ```
>
> Never hand-edit those two outputs, and never hand-type a product. Guard
> `scripts/guards/kyp-schema.test.mjs` fails on drift and asserts the JSON's own
> invariants (one `allOf` branch per definition, category bound, aliases present,
> `specs.$ref` self-targeting, required ⊆ props, rules target real keys).

> **Data wipe 2026-11-22 (founder decision).** `ProductItem` (products),
> `KypGuide` (the spec-ask checklist) and `VendorRate` (vendor quotes) were all
> deleted (migration `0154`), together with the Product Line AI agents
> (knowledge copilot + "Add vendor rates" intake) and their photos. The
> `Vendor` master was kept. `0156` then seeded the v2 catalogue. Seed `0046`
> re-populates a fresh DB with the OLD 136-item list, so re-run `0154` + `0155`
> + `0156` there.

> **Schema v3 swap 2026-12-01 (founder decision).** v3 rewrites the per-product
> spec contract (652 → 490 asks; many keys renamed), so no v2 answer survives
> the new typechecker: `0191` deletes `VendorRateSpec`, `VendorRate`,
> `RateBatch`, `KypGuide` and `ProductItem` (the `Vendor` master is kept) and
> `0192` seeds the v3 catalogue. The live-cache key is `product-line:catalog:v5`
> (v3/v4 are deleted on invalidation for rollback), so a stale cache is never
> read after a swap.

> **Conditional spec fields 2026-12-15.** A selected value decides whether
> ANOTHER spec is `required` / `optional` / `active` / `inactive`. Rules ride the
> existing `condition` JSON next to the numeric bounds; no new column (mig
> `0239` drops the short-lived `parentKey`). Nothing is hidden, so the
> dashboard, the rate drawer and stock always render the same fields — inactive
> just means greyed, not editable, not required, and its value is kept and
> ignored. Operators cover numeric ranges, value lists, text matches, choice
> arrays, "is answered" and "is not answered" (`eq|neq|in|notin|gt|gte|lt|lte|between|contains|startswith|has|hasany|notempty|empty`).
> Write validation (unknown spec / self-reference / bad op / incomplete value)
> is in `spec-conditions.ts` + `catalog-write.ts`; an invalid non-empty rule is
> a 400, never a silent `condition: null`. The KYP export writes
> `x-conditions` per property and `gen-kyp-catalog.mjs` reads them back, so
> download → commit → regenerate round-trips.

> **Product media attachments (mig 0281, 2026-12-25).** Every product can carry
> images, PDFs, videos, arbitrary files and pasted links. `ProductItem.typeSpecKey`
> optionally names one choice spec (for example `coupling_type`) whose enum values
> become attachment tabs beside **General**. Uploaded bytes live in the private R2
> bucket (`ENQUIRY_FILES`) under `product-line/`; `ProductAttachment` rows hold
> metadata. Pasted YouTube / Google Drive / direct image / PDF / video links are
> parsed by `attachment-links.ts` (FE mirror + guard) into preview, embed and
> download targets. Uploads are capped at 25 MB; arbitrary files download safely
> (HTML/SVG never render inline). Deleting a spec with attachments, removing a
> choice with attachments, or changing the type spec while type-scoped media exists
> is blocked. Attachments stay editable by catalogue writers after a product is
> concluded; the type-spec setting follows the concluded definition lock. The
> Digital Marketing workspace's **Product Database** tab reuses the same table,
> R2 objects and shared `AttachmentLibrary` UI (gated by `digital-marketing`
> scope for media only, with product definitions read-only there).

## Tables

- `ProductItem` — one row per schema product: `id = pi_<product_key>`,
  `key` = schema `product_key`, `name` = derived label ("Milling Fabric"),
  `category` from the schema branch (`transmission_belt` seeds under
  `conveying_accessories`, founder call), `aliases` = the schema's discovery
  words (Indian mandi + Western OEM names, prompt hints only for the AI
  resolver), `active`, and the management-owned `concluded/concludedAt/
  concludedBy` lock (mig 0245).
- `KypGuide` — one row per (product, spec key): `attrKey` is the schema key
  (`width_mm`), `question` its derived label ("Width (mm)"), `isRequired` from
  the definition's `required`, `condition` the flattened `if/then` bounds
  (`[{whenKey, whenValue, key, min, max}]`) **plus** conditional field rules
  (`[{key, whenKey, op, whenValue|whenValues, effect}]`), `sortOrder` the
  property order, and typed columns `type/enumJson/minNum/maxNum/defaultValue`.
  Answers are flat (`attrValues[attrKey]`), so the spec index and `?spec=` are
  untouched.
- `Vendor` — supplier master (name, contacts, location, type, year). Brand is
  NOT a vendor: `brand` lives in the quote's spec document.
- `VendorRate` — **vendor quote, never a selling price.** `pricePerUnit` =
  vendor price before discount, `discountPercent` separate, `baseRate` =
  stored derived net (`price × (1 − d/100)`). Customer price is computed at
  read in `match.ts` (`effectivePrice` → `applyMarkup`, +25%): changing markup
  never rewrites stored rates.
- `SellingRate` (mig 0245) — management-authored final **selling** price per
  product/spec ("Sales Rate"), used as the default quote-line rate for a blank
  rate-available line. Distinct from `VendorRate`.
- `PriceRequest` (mig 0245) — procurement's change request (`modify_spec` /
  `new_product`) that management approves or rejects.
- `RateBatch` — one bulk paste (vendor or `kind='selling'`), with failures and
  undo (`VendorRate.batchId`).
- `ProductAttachment` (mig 0281) — media metadata per product + optional
  `(specKey, specValue)` type scope; `source='upload'` rows point at R2
  `storageKey`, `source='link'` rows store `externalUrl` + parsed provider/kind.

## Specs: one JSON column + a typed query index

`VendorRate.attrValues` holds the schema `specs` object as JSON — the single
source of truth for a quote's specs. `brand`, and `material` /
`machine_make_model` on products whose branch does not declare them, live
INSIDE it (`EXTRA_SPEC_KEYS` in `kyp-schema.ts` is the allowlist that keeps
that legal against `additionalProperties: false`).

Fast, flexible spec queries ride `VendorRateSpec` (migration `0155`): one typed
row per (quote, spec key) with `valueText` + `valueNum`, indexed on
`(attrKey, valueNum)` and `(attrKey, valueText)`, written in the same D1 batch
as the quote (`spec-index.ts`). Any key is queryable without one index per key
(259 keys × 103 products would be absurd):

```sql
-- brand = PIX, width ≥ 1000
SELECT rateId FROM VendorRateSpec
WHERE (attrKey = 'brand' AND valueText = 'PIX')
   OR (attrKey = 'width_mm' AND valueNum >= 1000)
GROUP BY rateId HAVING COUNT(DISTINCT attrKey) = 2;
```

HTTP: `GET /api/product-line/rates?spec=brand:PIX&spec=width_mm:>=1000&spec=material:in:ss,gi`
(`eq`, `in:`, `>=`, `<=`, `a..b`; repeatable, all filters must match).

## Editing the catalogue (dashboard, 2026-11-23)

Everything the export contains is editable in the UI, and D1 is the working copy:

| Layer | Where | Notes |
|---|---|---|
| product name / category / aliases | `ProductEditor` | category rename = bulk update on every product using it |
| spec label / type / enum / min / max / required / order / add / remove | `SpecsEditor` | `attrKey` immutable; delete blocked while quotes answer the spec (error carries the count) |
| KYP JSON | `GET /api/product-line/schema.json` | `schema-export.ts` rebuilds v3 from D1, downloads as a file |

`catalog-live.ts` turns those rows into the same contract as the compiled seed (cached in
`product-line:catalog:v5`, busted by every write) and `rate-specs.ts` typechecks quote writes against it —
so an edit changes validation immediately. Guards: `scripts/guards/kyp-schema.test.mjs` (generator parity,
spec typechecker, export round-trip, filter vocabulary).

## Rate intake: prompt -> chat model -> paste (2026-11-23)

`prompt.ts` keeps an editable prompt (Setting `product-line:rate-prompt`); its
`{{ACTIVE_VENDORS}}` placeholder becomes "name — city" for active vendors. The model answers with:

```
{ "create_vendors": false,
  "rates": [ { "product_key": "milling_fabric", "vendor": "…", "unit": "meter",
               "price_per_unit": 120, "discount_percent": 10, "moq": "100 m",
               "delivery_days": 5, "delivery_max_days": 7, "quoted_at": "2026-11-20",
               "specs": { "grade": "GG", "grade_number": 40 } } ] }
```

`rate-import.ts` (pure parsing in `rate-import-parse.ts`) resolves the product by **exact canonical**
id/key/name only (no alias or loose matching), the vendor by name (creating it only from an explicit
operator decision), then validates through the same typechecker, `missingSpecs` recompute and spec-index
write as the drawer. Rows fail independently.

## Batches: one paste = one undoable unit (2026-11-23)

`rate-batch.ts` owns the trace: `createBatch` (source, actor, label, row count) → quotes written with
`VendorRate.batchId` → `finishBatch` (created/failed counts, vendor names, failures). `listBatches` joins a
live count, `deleteBatch` removes exactly those quotes (+ spec-index rows) and keeps the row as `deleted`.

`rate-import.ts` is two-phase: `previewImport` resolves + typechecks without writing and names the vendors
that would be created (the review step), then `importRates` lands it under one batch using the operator's
`vendors: [{ name, action: create|map|skip, …fields }]`. A vendor is created only from an explicit `create`
decision — `is_new_vendor` from the agent is a candidate flag, never an instruction.

## Typecheck on write

`rate-specs.ts` runs `validateSpecs` (type, enum, min/max/exclusiveMinimum,
required, if-then) on every quote write before the D1 write: a schema violation
is a 400, and a required value that is simply unknown stays EMPTY and is
recorded in `missingSpecs` (founder call — never invent a number).
`validateEnvelope` does the same for the non-spec columns (unit enum, integer
MOQ, positive price, 0–100 discount, lead-time range).

## Reads / writes

Reads: `GET /api/session/workspaces/product-line/data` (the headless
workspace provider — products, guide, vendors and COUNTED totals: `rateTotal`,
per-product `rateCount` + `bestPrice`, per-vendor `rateCount`, all GROUP BY
over the whole table). The same payload is available through the deprecated
`GET /api/automations/product-line/data` alias. Rates are NOT in it (2026-11-21,
founder paging standard): `GET /api/product-line/rates?page=&limit=&q=&productId=&vendorId=&status=&spec=`
pages them server-side (default 100, max 500) with whole-table search and
filters (`service-parts/rates-page.ts` on `shared/paging.ts`; index migration
0150). `GET /api/product-line/products/:id` returns `getProductSummary`
(identity + guide + counts); `GET /api/product-line/rates/:id` returns one
quote with the live spec contract; `GET /api/product-line/catalog` returns the
live catalogue. All Product Line reads are scope-gated (`requireCatalogueRead`
+ the `product-line` workspace scoper): root/admin, `product-line`,
Management Panel (`enquiry-management`) or `procurement`.

Writes (2026-12-16 tiered capability, mig 0245; never express mirrors — Worker
only): `full` = root/admin, `product-line` or Management Panel; `restricted` =
`procurement`. `full` only: product create/delete, categories, conclude/reopen,
Sales Rate, request decisions. `restricted` + `full`: product/guide edits for a
NOT-concluded product (a concluded product is frozen and raises a
`PriceRequest`), vendors, vendor rates, prompt, photo uploads, product media
attachments (also on concluded products), rate import / batch undo, price chat.
Every write emits `LiveEvent.ProductLine` and busts the live
catalogue/index/rates caches.

## Scale path (20K+ rows)

Hot paths NEVER read the dashboard payload. They use these targeted,
per-product cached queries from `service.ts` instead:

- `getProductIndex()` → slim `{id, category, name, aliases, active}` for
  catalogue matching (`product-line:index:v1`).
- `getProductDetail(id)` → product + guide + **all** its rates, no take-cap
  (`product-line:detail:v1:<id>`).
- `getRatesForProduct(id)` → all rates for one product, vendor names joined
  (`product-line:rates:v1:<id>`).
- `getVendorIndex()` + `countRatesForVendor(id)` → slim vendor list with
  per-hit accurate quote counts.

`update.ts` `touched()` busts the index + per-product rates caches alongside
the monolith/detail keys, so reads stay fresh after every write.

## Catalogue resolution (`ai-resolve.ts` + `ai-resolve-pure.ts`)

ONE shared AI-first resolver for product identification (vision intake,
known-rates picker, sales chat, reclassification). Exact canonical identity
(`productId` id/key or exact product name) is a free shortcut; exact alias
equality does NOT bypass AI. Everything else goes into ONE batched model call
that returns an exact ACTIVE `productId` directly from the live catalogue
(`getLiveCatalog()`), validated against the active rows and confidence-gated
at `0.65` (`RESOLVE_CONFIDENCE_MIN`). Below the gate stays unmatched; the
model's validated alternatives are exposed only as manual-picker suggestions.
There is NO alias/substring/token/grade code matcher and no name/category
resolve-back. Aliases in `ProductItem` are prompt hints only (the deleted
intake grade/family terms moved into aliases as data, mig 0266).

Ambiguous lines (catalogue family but multiple plausible products, e.g. a
5-groove V pulley) MUST return 1–5 validated active `alternatives`; generic
family wording prefers the general-purpose variant (e.g. generic conveyor →
Black Rubber Conveyor Belt). Unrelated/custom lines return no alternatives.
Those alternatives become `aiInferredProducts` on the enquiry item; sales pick
one or keep it unclassified (see `modules/enquiries/classify-item.ts`).

Optimisations: unresolved lines are batched in one call; per-input results are
KV-cached (prefix `catalogue:resolve:v3:`) keyed by the catalogue revision
(`catalogue-resolve`), bumped by every Product Line write via
`invalidateLiveCatalog`; confident hits keep 6h TTL, misses only 30 min so a
prompt/model improvement or retry is never locked out; the configured AI chain
is tried in order with JSON mode, `temperature: 0`, `reasoningOff: true`,
streaming (`completeJsonStream`); resolution stats are logged. On AI unavailability/miss intake leaves the row
Uncategorized (no `kypItem`, no flags); known-rates returns validated
suggestions + the full active catalogue for a manual pick; sales chat returns
suggestions or routes to procurement.

## Pricing & scoring (`match.ts`)

Pure, framework-free pricing/scoring over live D1 rows (Worker + Express
share it): `scoreRates()` (spec overlap ONLY → 0–1 confidence; recency and
exact hits are reported but carry no weight), `salesSafeQuote()` (vendor fields
stripped BEFORE the LLM sees anything), `applyMarkup()` (flat +25%, same
ceil5/rupee-round as frontend `src/enquiry/pricing.ts` — change both together).
It intentionally carries no catalogue matcher any more.

Imports (`rate-import.ts`, `selling-rates.ts`) accept only exact canonical
`productId`/product key/name; unknown values fail clearly. Quote prefill uses
stored `productId` or exact canonical name only (no AI call).
