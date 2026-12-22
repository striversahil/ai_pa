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

_To be filled with the completed file-level changes and verification results._
