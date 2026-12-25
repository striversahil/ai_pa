# Management Panel Plan — Discount Fix + Mobile-Native Responsive

Date: 2026-12-22
Scope: Enquiry No 11 - 22 DEC TL discount investigation/fix, discount audit for existing affected items, and mobile-native responsiveness for all four Management Panel tabs.

---

## 1. Enquiry No 11 - 22 DEC TL — Findings

Live D1 data for **Sourcewell Flours Pvt Ltd** (dailyNo 11, 22 Dec, id `435d0102-9f89-42ee-809c-28a8121b9cd4`), **Item 3 — MS Bucket · 8 Inch · 150 Pcs**:

| Field | Stored value |
|---|---|
| Quotes | **M/S PREM INDUSTRIAL CORPORATION ₹108** (`discountPercent: 31`, selected, `selectedRateIdx: 0`); ARUN TRADING CORPORATION ₹88 |
| Decision | `finalRate: 105`, `markup: -3`, `finalizedAt: 2026-12-22T09:32:20.806Z` |
| Customer discount | `finalDiscountPercent` — **missing** |
| Bypass state | `rateAvailable: true` (set later at `09:46:13Z`), `finalRate` still `105` |

### Root causes

1. **The 31% vendor discount was never applied to the decision.**
   - `computeItem` prices off `finalDiscountPercent` (customer discount), not the quote row's `discountPercent` (vendor discount).
   - Stored math proves it ran at 0%: base `₹108 × (1 − 0%) = ₹108`, final `₹105`, markup `−₹3`.
   - The quote's `discountPercent: 31` is info-only unless someone presses **"Use vendor 31%"**.
2. **Decided views only print `finalDiscountPercent`.**
   - Closed summary (`ManagementRatesPanel.tsx` ~line 680), committed card (~line 1124), and Sales-facing card (`SpecificationsSection.tsx` ~line 599) render a discount only when `finalDiscountPercent` exists.
   - The vendor discount badge exists only on the editable quote row. Once the item is decided, the 31% disappears from the decided rate.
3. **Systemic, not one-off.**
   - Since 15 Dec, **15 of 17 items** whose selected quote carried a vendor discount have no `finalDiscountPercent`; only the 2 items with a manually typed custom discount persisted.
4. **`rateAvailable` hides the decided card.**
   - With BOTH `rateAvailable: true` and `finalRate: 105`, `ManagementRatesPanel` hits the `if (it.rateAvailable)` branch (~line 717) and renders "Decided · rate available" with no rate at all.
   - The Decided/closed tab also hides the closed summary because `closedSummary={active === "all"}` in `ReviewDrawer`.
5. **Backend stale save can wipe the discount.**
   - `normalizeItemWrites` only restores stored decision fields when the incoming payload has no decision.
   - A privileged stale save carrying `selectedVendor`/`finalRate` but omitting `finalDiscountPercent` deletes it.
   - `buildItems` deletes `finalDiscountPercent` whenever the discount input is blank.

### Founder decisions (confirmed)

1. **Auto-fill the customer discount** from the vendor discount when selecting a quote that carries one (still editable/clearable).
2. **Repair existing affected items** via a per-item **Discount review** list in Management (apply or skip), and fix Enquiry 11 Item 3.
3. **Mobile-native transform covers all four tabs**:
   - Review Queue (including ReviewDrawer + ManagementRatesPanel)
   - Quotes (including QuotationDrawer + Edit Details/item editor)
   - Product Line (including drawers/importers/rate sheets)
   - Dispatch (including OrderPanel + Edit Details)
   Desktop layout stays unchanged.

---

## 2. Part 1 — Discount Fix (urgent, first deploy)

### 2.1 Backend integrity

- Treat **omitted** `finalDiscountPercent` on a privileged save as **"keep stored"**; explicit `0` clears it.
- Add `finalVendorDiscountPercent` snapshot in item JSON (no migration needed):
  - parsed in `modules/enquiries/parse.ts` (read + write allowlists)
  - carried by `store-parts/pure.ts#sanitize`
  - management-only; stripped from Sales payloads in `modules/enquiries/scopes.ts#stripMarginFields`
  - preserved on non-privileged writes and stale privileged writes
- Add `discountReviewSkippedAt` marker for the Discount review list (management-only, stripped from Sales).
- **Decided wins over bypass:** a line with `finalRate > 0` cannot remain `rateAvailable: true`; clear `rateAvailableNote`/`rateAvailableAt` on normalize.
- Audit: on discount repair apply/skip, write `logEnquiry` note with the full breakdown:
  - vendor rate, vendor discount, discounted base, markup, customer discount, list rate, final rate.

### 2.2 Discount audit module + routes

- New pure module `modules/enquiries/discount-audit.ts`:
  - `selectedRateOf(it)` — selected quote row (index first, else vendor name)
  - `vendorDiscountOf(it)` — snapshot first, else selected quote `discountPercent`
  - `missingCustomerDiscount(it)` — decided, no positive customer discount, vendor discount > 0, not skipped
  - `discountAuditRows(enquiries)` — flat list of affected decided lines
  - `applyDiscountRepair(items, itemIndex, action, discount, nowIso)` — apply/skip one line, recompute stored markup over discounted base, clear bypass flags
- Worker routes in `worker/routes/enquiries.ts`:
  - `GET /api/enquiries/discount-audit` — management-only (`canManageRates`), reads cached management queues, returns `{ rows }`
  - `POST /api/enquiries/:id/discount-repair` — management-only, body `{ itemIndex, action: 'apply' | 'skip', discount }`; saves through normal `enquiryUpdate` path, logs audit + busts queues + broadcasts.
- Frontend:
  - New `components/management-rates-panel/DiscountAudit.tsx` shown above Review Queue stages (`ManagementReview.tsx`).
  - Each row: enquiry label, client, item, qty, vendor rate → final rate, vendor discount badge, **Apply X% to customer**, **Skip**.
  - Uses live refreshes; filters itself out when empty.

### 2.3 Decided-rate visibility (Management + Sales)

- Add shared helpers `selectedQuoteRow(it)` and `vendorDiscountOf(it)` in `enquiry/pricing.ts` (mirror backend `discount-audit.ts`, labelled mirror).
- `ManagementRatesPanel`:
  - **Init/prefill:** if stored `finalDiscountPercent` is absent and selected quote has `discountPercent > 0`, prefill the input with the vendor discount.
  - **Selecting a quote:** selecting a vendor row sets the customer discount to that quote's vendor discount (or clears it if that quote has none).
  - **Known-rate staging:** prefill discount from staged known rate.
  - **`buildItems`:** send `finalDiscountPercent: finalDisc ?? 0` (explicit clear semantics), snapshot `finalVendorDiscountPercent`, clear `discountReviewSkippedAt`, clear `rateAvailable` once decided.
  - **Closed summary:** show vendor discount + discounted base, customer discount + list, and "customer discount not recorded" when vendor discount exists but customer discount does not.
  - **Committed card:** show vendor rate, vendor discount, discounted base, customer discount, list → final; warn when vendor discount was not recorded.
  - **Decided wins:** the `rateAvailable` card branch only renders when there is no `finalRate`.
  - **Sales-facing card:** keeps showing customer discount when present; vendor discount remains hidden from Sales.
- Shared money math:
  - `finalDiscountPercent = vendor discount` → list `= final ÷ (1 − d)` (existing `listRateFromNet`); net unchanged.
  - Stored `markup` recomputed as `finalRate − vendorRate × (1 − d/100)`.

### 2.4 Data repair for Enquiry No 11 Item 3

For Item 3 (31% intended):
- Set `finalDiscountPercent = 31`, `finalVendorDiscountPercent = 31`
- Recompute `markup = 30.48` (`₹105 − ₹74.52`)
- Keep `finalRate = 105` and `sharedFinalRate = 105`
- Clear `rateAvailable`, `rateAvailableNote`, `rateAvailableAt`
- Resulting presentation: vendor ₹108 − 31% = ₹74.52 base; customer discount 31%; list ₹152.17 − 31% = net ₹105; markup +₹30.48 (+40.9%).

Other 14 affected lines: remain in the Management **Discount review** list for apply/skip.

### 2.5 Discount guards/tests

Add/extend guard tests:
- Omitted `finalDiscountPercent` is preserved on a privileged save; explicit `0` clears.
- Non-privileged writes and `stripMarginFields` never leak `finalVendorDiscountPercent`/`discountReviewSkippedAt` to Sales.
- Decided item cannot stay `rateAvailable: true` after normalize.
- `missingCustomerDiscount` / `discountAuditRows` / `applyDiscountRepair` (apply, skip, markup recompute, clear bypass).
- `vendorDiscountOf`/`selectedQuoteRow` mirror parity.
- Decided views render vendor + customer discount; `rateAvailable` branch cannot hide a decided card.
- Auto-fill logic in `ManagementRatesPanel`.

---

## 3. Part 2 — Mobile-Native Management Panel (all four tabs)

Goal: every Management Panel surface works comfortably on a phone (narrow width, touch) with no desktop-only fixed grids/tables or horizontal page overflow; desktop stays as-is. Shared shell (mobile header, bottom nav, drawers) already exists — extend it, do not fork.

### Phase 0 — Shared mobile foundations

- Shared `Drawer` full-screen on mobile with sticky header and safe-area padding; body padding responsive.
- Sticky offsets correct under mobile header height; safe-area bottom padding above bottom nav.
- Inputs `font-size: 16px` on mobile (prevent iOS zoom) while desktop keeps small text.
- Touch targets ≥ 44px for primary controls; no hover-only actions.
- Keep intentional horizontal chip/tab scrolling; no horizontal table scroll as the only mobile path.

### Phase 1 — Review Queue (Management Review)

- Replace the `min-w-[640px]` `Table` with mobile **enquiry cards** (`md:hidden`), desktop table stays `hidden md:block`:
  - EST/enquiry label, title, client, item desk summary, decisions progress, updated date.
  - Tap opens full-screen `ReviewDrawer`.
- Stage tabs + desk filters remain horizontally scrollable; header counts wrap.
- `DiscountAudit` cards stack vertically with full-width actions.
- `ReviewDrawer`:
  - Full-screen sheet on mobile; compact 2-column/1-column client facts.
  - Sticky item tabs with correct top offset inside drawer.
  - `ManagementRatesPanel` mobile layout:
    - Item title/qty wrap cleanly; specs/media/order brief readable.
    - Vendor quote rows full-width, badge wrapping; radio + vendor + size + rate + discount + actions stacked.
    - Price block vertical: discount input, "Use vendor X%", markup/Final toggle, markup/final input, sales price preview, breakdown lines.
    - Inputs full-width; buttons full-width; no `ml-auto` overflow.
    - Closed/decided summary cards stack.
    - Sticky bottom Save/Finalize bar inside the drawer on mobile.
  - `ItemPriceFacts` stack (`grid sm:grid-cols-3`), `LoopCards`/`ItemQueries`/`SharedRatePrice`/`SalesExtras`/`FixSpecDraft` wrap/full-width controls.

### Phase 2 — Quotes tab

- `QuotationBoard`: header actions wrap; KPI grid stays 2-col mobile; status/filter chips scroll/wrap; search/filter row stacks; summary text wraps.
- `QuotationCard` is card-based — verify spacing and tap targets on mobile.
- `QuotationDrawer`:
  - Full-screen on mobile.
  - Action bar wraps; primary actions remain reachable.
  - Document/Edit Details tabs scrollable; facts side column stacks (`lg:` already handles this).
  - `QuoteDocumentView`: document preview readable on phone (scale/scroll within its own container, not page overflow).
  - `QuoteEditDetails`: address/notes/charges blocks single-column on mobile; attachments row wraps.
- `QuoteItemEditor` (shared with dispatch Edit Details):
  - Keep desktop table.
  - Add mobile **card editor** for each line: name, spec/description, qty/unit, rate, GST (discount hidden on SO; optional on quote), amount, remove; add item/section full-width.
  - This removes the `min-w-[760px]` requirement on phones.

### Phase 3 — Product Line tab

- `ProductLinePanel`: header actions wrap into rows; KPI grid 2-col mobile; tab row horizontally scrollable.
- Convert desktop fixed-grid tables to mobile cards (desktop grids unchanged):
  - `ProductsTab` (`grid-cols-[…]` → mobile cards with product, category, aliases, spec/rate counts; tap opens editor drawer).
  - `SalesRateTab` fixed grid → mobile cards.
  - `RatesSheet` (`min-w-[1080px]`) → mobile card list; keep desktop table.
  - `VendorsTab` → mobile cards.
  - `RequestsTab` → card rows with wrapping actions.
  - `RateImporter` fixed grids → stacked cards/preview rows with full-width actions.
  - `SpecFieldGrid` 2-col fixed → single-column stacked labels/inputs on mobile.
- All Product Line drawers (`ProductEditor`, `RateDrawer`, `RateImporter`, `PromptDrawer`, `BatchLogDrawer`, `CategoryManager`) full-screen on mobile with sticky footer actions.

### Phase 4 — Dispatch tab

- `SalesDispatchPanel`: header/KPIs/status chips/filters wrap; order cards mobile spacing/tap targets; `SalesOrderCard` readable.
- `OrderPanel`:
  - Full-screen sheet on mobile; header identity wraps; actions wrap.
  - Working item table → mobile line cards (name, spec, qty/unit, scheduled/dispatched state, progress, actions).
  - Schedule/dialog/date blocks stack; sticky primary action bar on mobile.
  - `EditDetails` inherits mobile `QuoteItemEditor` card layout; charges/notes blocks stack; reason + save full-width.
  - `DispatchCash` table → mobile cards.
  - Proof docs/media/lightbox touch-friendly.

### Phase 5 — Verification & deployment

For each part:
- Guards: `node --test "scripts/guards/*.test.mjs"`
- `node founder-os_backend/scripts/core-guard.mjs`
- Backend: `npx tsc --noEmit` (no NEW errors; baseline 48), `node scripts/build-worker.mjs`, `node scripts/smoke-worker.mjs`
- Frontend: `npx tsc --noEmit`, webpack production build (`npm run build`)
- Mobile check at 390×844 and 768×1024 on all four tabs and their drawers/editors: no horizontal overflow, controls reachable, readable prices/discounts.
- Deploy via Deployment Manager only: agents push to `staging`; production promotion is human-only.
- Update `architecture.md` / module READMEs for discount behaviour and mobile rules.
- Add responsive guard where practical (mobile fallbacks present for fixed desktop grids/tables; pages avoid desktop-only min-widths without a mobile card path).

---

## 4. Files touched (planned/current)

### Backend
- `founder-os_backend/src/modules/enquiries/types.ts` — new item fields
- `founder-os_backend/src/modules/enquiries/parse.ts` — parse allowlists
- `founder-os_backend/src/modules/enquiries/store-parts/pure.ts` — sanitize
- `founder-os_backend/src/modules/enquiries/update-parts/pure.ts` — normalize preservation + decided-wins bypass
- `founder-os_backend/src/modules/enquiries/scopes.ts` — strip management-only discount fields from Sales
- `founder-os_backend/src/modules/enquiries/discount-audit.ts` — new pure audit/repair module
- `founder-os_backend/src/worker/routes/enquiries.ts` — audit + repair routes

### Frontend
- `founder-os_frontend/src/types/index.ts` — item fields
- `founder-os_frontend/src/enquiry/normalize.ts` — normalize new fields
- `founder-os_frontend/src/enquiry/pricing.ts` — `selectedQuoteRow`, `vendorDiscountOf`
- `founder-os_frontend/src/components/ManagementRatesPanel.tsx` — auto-fill, snapshot, visibility, decided-wins, mobile layout
- `founder-os_frontend/src/components/SpecificationsSection.tsx` — sales discount display/mobile
- `founder-os_frontend/src/components/management-rates-panel/DiscountAudit.tsx` — new review list
- `founder-os_frontend/src/components/ManagementReview.tsx` — mount DiscountAudit + mobile cards
- `founder-os_frontend/src/components/management-review/ReviewDrawer.tsx`, `StageBoard.tsx`, `ItemDeskTabs.tsx` — mobile layout
- `founder-os_frontend/src/components/ui/Drawer.tsx`, `Table.tsx` / shared mobile utilities — mobile shell
- `founder-os_frontend/src/components/core-quote/*` — mobile board/drawer/edit details/item editor
- `founder-os_frontend/src/components/product-line/*` — mobile cards/drawers
- `founder-os_frontend/src/components/SalesDispatchPanel.tsx`, `crm/OrderPanel.tsx`, `crm/order-panel/*`, `crm/DispatchCash.tsx` — mobile dispatch
- `scripts/guards/*` — discount + responsive guards

### Docs
- `architecture.md` — discount decision behaviour + mobile rules
- `founder-os_backend/src/automations/enquiry-management/README.md` — discount semantics
- This plan file

---

## 5. Rollout order

1. Discount backend + frontend fixes + guards.
2. Data repair for Enquiry No 11 Item 3; Discount review list live for remaining affected items.
3. Mobile Phase 0 + Review Queue.
4. Mobile Phase Quotes.
5. Mobile Phase Product Line.
6. Mobile Phase Dispatch.
7. Each phase: guards/tsc/build/smoke → push staging → staging verification → report (production deploy is human-only).
