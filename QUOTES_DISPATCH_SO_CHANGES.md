# Quotes, Dispatch Filters & Sales Order Edit Details — Plan and Implementation

## Scope

1. **Master vs sub filters**
   - Master filters stay as visible horizontal tabs (never inside the filter popover).
   - Sub filters (regions, business units) use the shared `FilterPopover` with counts, saved views and active chips.
   - CRM Dispatch Floor: horizontal status tabs restored; popover holds regions + business units.
   - Sales Dispatch: horizontal `Incomplete / Completed` tabs plus the CRM-floor status tabs; popover holds regions + business units.
   - Quotes: status tabs stay horizontal; regions/business units move into `FilterPopover`; search moved to the wide left-aligned layout used by dispatch.
   - Backend supports multi-select region/org filters on quotes and a combined `view` + `bucket` filter on dispatch.

2. **Packaging & Forwarding**
   - Remove the helper line and `charge · not scheduled` chip from the order panel.
   - GST applies like any other item; rate is editable per order, defaulting from the accepted quote/template GST.
   - SO PDF prints `Packaging & Forwarding` in Title Case with a larger `📦` in the `#` column instead of a row number, and prints base + GST.

3. **Quote → Edit Details**
   - Rename `Edit items` to `Edit Details`.
   - Editable: Customer Master link + contact/addresses (billing + shipping), item add/remove/reorder + section headers, transaction discount (before/after tax), shipping charge (template GST), round-off, customer notes & terms, and quote-level attachments (carried to the accepted SO).
   - All charges flow into the accepted SO value and SO PDF (round-off shows the rounded amount).

## Data changes (migration `0269_quote_edit_details_and_packaging_gst.sql`)

- `core_quote`: `billingAddress`, `notes`, `terms`, `txDiscountMode`, `txDiscountKind`, `txDiscountValue`, `shippingCharge`, `shippingGstPct`, `roundOff`.
- `core_quote_item`: `kind` (`item` | `section`).
- `core_quote_attachment`: quote-level attachments (metadata; bytes in `CHAT_FILES`).
- `CrmSalesOrder`: `packagingGstPct`, `txDiscountMode`, `txDiscountKind`, `txDiscountValue`, `shippingCharge`, `shippingGstPct`, `roundOff`, `notes`, `terms`.

## Implementation

### Backend
- `founder-os_backend/migrations/0269_quote_edit_details_and_packaging_gst.sql`: adds quote charge/address/notes columns, `core_quote_item.kind`, `core_quote_attachment`, and CRM order charge/packaging GST columns. Applied to remote D1 `waba-worker`.
- `founder-os_backend/prisma/schema.prisma` + `src/shared/d1-prisma.ts`: models/fields registered (IDs, floats, attachment getter).
- `modules/core-quote/types.ts` + `pure.ts`: new quote/charge/attachment shapes; `computeTotals(items, charges)` money mirror; section-header normalization; audit labels.
- `modules/core-quote/store.ts`: maps all new fields; multi-select region/org filters via the shared normalizers; attachment listing.
- `modules/core-quote/service.ts`: create defaults (template GST for shipping), full header/charge/item PATCH, customer link re-derives region and auto-fills contact/addresses, detail returns attachments.
- `modules/core-quote/accept-rows.ts` + `accept.ts`: sections/charge lines skipped on SO lines; accepted charges, notes/terms, packaging GST and billing/shipping addresses copied to the order; quote attachments copied to `SoAttachment`.
- `modules/core-quote/attachments.ts` + `worker/routes/core-quote-attachments.ts`: quote attachment upload/list/delete/file serving; registered before the generic quote action route.
- `modules/crm/*` + `worker/routes/crm.ts`: order charge/packaging fields mapped; packaging GST % validation/save; `bucket` filter combined with `view`; summary facets bucket-aware; list-page passes bucket.

### Frontend
- Filters/search: `FilterPopover` status section optional; `CrmDashboard` horizontal status tabs + region/BU popover; `SalesDispatchPanel` horizontal Incomplete/Completed tabs + CRM status tabs + popover; `QuotationBoard` status tabs + popover regions/BUs + wide left search.
- Packaging: `OrderPanel` helper text/chip removed, Title Case row, GST % editor saved via API; `so-document.ts` prints `Packaging & Forwarding` with base + GST split, larger 📦 in `#`, and aligned total; order totals reconcile to `payableOrderValue`.
- Quote Edit Details: `QuotationDrawer` tab renamed `Edit Details`; new `QuoteEditDetails.tsx` (Client Master picker, contact/addresses, items + section headers, transaction discount before/after tax, shipping + GST, round-off auto helper, notes/terms, attachments); `QuoteItemEditor.tsx` section add/reorder; `document.ts` charges mirror, section rows, billing address, notes/terms override, adjusted slabs; renderers print discount, shipping GST, round-off and 📦 charge rows; `api.ts`/`useQuote.ts` save+attachment calls.
- CRM FE: `crm/types.ts`, `api.ts`, `hooks.ts` carry new fields, packaging GST payload, bucket query and summary bucket.

### Guards and verification
- Updated `crm-filters`, `crm-packaging`, `crm-sales-redaction`, `quote-item-reorder`, `sales-org`; added `quote-edit-details.test.mjs`.
- `node --test "scripts/guards/*.test.mjs"` → **1741 pass, 0 fail**.
- `node founder-os_backend/scripts/core-guard.mjs` → **core lock intact**.
- `node founder-os_backend/scripts/build-worker.mjs` + `node founder-os_backend/scripts/smoke-worker.mjs` → pass.
- `npx tsc --noEmit` backend: no new errors in touched files; frontend **clean**.
- Frontend production build: `next build --webpack` succeeded (no turbopack chunks), deployed via `node scripts/deploy.mjs`.
- D1 migration 0269 applied remotely; verified new `core_quote` / `CrmSalesOrder` columns and `core_quote_attachment` table.
- Live checks: worker `/health` → 200 `ok`; frontend `/api/status` → 200 healthy; `POST /api/core-quotes/x/attachments` without auth → 401 (route reachable, auth gated).
- Deployed backend `founder-os-worker` (version `57412be3-f786-4d8e-b6d3-10702627dcbb`) then frontend `https://founder-os-frontend.pages.dev` (deployment `https://0a5aceaa.founder-os-frontend.pages.dev`).

### Follow-ups
- Package/forwarding source sync keeps `packagingGstPct` default 0 for legacy externally-synced orders until edited; accepted local quotes default from template/charge GST.
- Consider adding a template-level toggle for section-header styling and a bulk upload progress indicator for very large quote attachments.
