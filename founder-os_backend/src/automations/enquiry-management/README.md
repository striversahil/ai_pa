# Management Review

Pending-only rate review for management. Shows ONLY rated items awaiting a
markup decision + finalize — never the daily sales pipeline.

End-to-end position: **end of the loop**. Sales logs (`enquiry-tracker`),
Procurement quotes (`enquiry-procurement` → `rates[]`), THIS review decides
per-item margin (`selectedVendor` + `markup` → `finalRate`, ceil5) and
finalizes (`rateStatus=finalized`); Sales then marks `sent` (needs EST No.).
All three read the SAME row via `/api/enquiries/*`; EventHub `enquiries`
summaries keep them live.

```
Sales ──▶ Procurement (rates[]) ──▶ THIS REVIEW (markup → finalRate, finalize) ──▶ Sales (sent)
```

Queue predicate (see `modules/enquiries/queues.ts` ↔ frontend
`src/enquiry/queue.ts` — keep in sync): an enquiry is pending while ANY item
`itemNeedsDecision` (unavailable, undisputed spec, quoted or internal, no
`finalRate` yet). NO submit gate — management sees live vendor rates the
moment procurement adds them. History = every quotable item finalized;
partial finalizes stay active.

Data is served live from `/api/enquiries/*` (full view; markup + finalize
actions are MIS-only, API-enforced — non-privileged readers get final rates
but never `selectedVendor`/`markup`). The frontend `ManagementReview`
dashboard subscribes to EventHub live events.

Display-only: `rule.json` trigger is `manual` (no scheduled scan — the
registry entry exists for the dashboard + scope). Pending and history are
disjoint: an enquiry is either awaiting a decision or decided, never both.

## Flagging procurement (rate requests)
**Flag procurement sends IMMEDIATELY** — the request PATCHes straight away,
so it works on locked (finalized/sent) enquiries too and can never be lost
by closing the panel (the old staged-then-save flow dropped flags where Save
was disabled). A fresh request reopens the procurement handoff server-side;
procurement answering with a new rate clears it. Unanswered
requests can be withdrawn (explicit `""` clears + trails `withdrawn`).
Flagging NEVER deletes: previous vendor rates and decisions stay intact —
procurement edits or replaces quotes against the visible context.

## Handle internally — removed
Marking NEW items internal is removed from all UI (management panel +
procurement queue); everything flows through procurement. Legacy rows
already flagged internal keep rendering (badges, entry form, return path);
the backend still honors stored flags so old rows never brick.

## Decision rules (server-enforced, `update.ts` + `scopes.ts`)
- Only MIS/admin writes `selectedVendor/markup/finalRate/finalDiscountPercent`
  (+ `finalizedAt` stamp); other writers' values are ignored AND preserved
  (never wiped).
- **Direct final (no vendor quote):** management may set `finalRate` (+ optional
  markup) with a blank vendor on unquoted or spec-flagged items — the save
  stamps a `Direct final set without vendor quote…` thread remark and counts
  as decided for the finalize gate + auto-advance. Flagged items keep their
  hold (sales still fixes the spec) but no longer strand the enquiry.
- `finalize`/`sent` require 100% of loop items decided (completeness gate).
- Fresh `ratesRequested` reopens the procurement handoff (never wipes quotes
  or decisions); late quotes on `finalized` keep the committed rate + `quoted`
  thread note.
- Pricing math: `final = ceil5(rate × (1−discount%) × (1+markup%))` — see
  frontend `src/enquiry/pricing.ts` (`finalFromMargin`, `splitBulkTotal`).
- **Rates are append-only (Oct-2026 Greaves incident):** every save merges
  `rates[]` by `vendor|rate` identity in `normalizeItemWrites` — a stale
  snapshot save can never delete another writer's quotes; reinstatements and
  explicit removals stamp the item `thread`. Deleting a quote requires the
  explicit `removedRates: ["vendor|rate"]` marker (both rate-delete buttons
  send it); a filtered array alone removes nothing. Guard test:
  `scripts/guards/enquiry-rates-union.test.mjs` (stale saves × all 3 roles).

## Customer discount + vendor discount (2026-12-23)
- The selected quote's **vendor discount** (`rates[].discountPercent`) is a
  Procurement/Management input, never shown to Sales. It does **not** auto-fill
  the customer discount; the two are independent. `buildItems` still snapshots
  the selected vendor discount as `finalVendorDiscountPercent` for internal
  history.
- The **customer discount** (`finalDiscountPercent`) is disclosure-only and
  never reduces the vendor base or feeds markup math. Entering it in Management
  automatically switches the row to `Final ₹` (focus stays in the discount field
  so multi-digit typing is uninterrupted), disables `% Markup`, and makes a
  positive `finalRate` mandatory (UI save block + `validateRatesInput`); shared
  alternates also require `sharedFinalRate`. Management's `finalRate` IS the
  Sales rate/list — never inflated into a derived list: the quote line gets
  `rate = finalRate` and `discountPct = finalDiscountPercent`, and the discount
  applies directly to that rate. Sales sees `Final ₹F · d% off`.
- A privileged save that omits `finalDiscountPercent` keeps the stored value;
  explicit `0` clears it. `finalVendorDiscountPercent` and
  `discountReviewSkippedAt` are management-only and stripped from Sales
  payloads (`stripMarginFields`).
- **Decided wins over bypass:** a line with `finalRate > 0` can never stay
  `rateAvailable: true`; normalize clears the bypass note/time.
- The old discount-review module/endpoints and discounted-base workflow are
  retired. Decided cards/closed summary show vendor discount internally and
  `Final ₹F · d% off (list ₹L)` for the customer discount. Guards
  `scripts/guards/enquiry-discount-audit.test.mjs` + `quote-discount.test.mjs`.

## Code map (maintainability)
Backend: `modules/enquiries/queues.ts` (predicates), `scopes.ts`
(`canManageRates`, `stripMarginFields`, `validateRatesInput`),
`update.ts` (`applyRateLifecycles`, `applyLateQuoteReopen`), `routes.ts`
(`enquiryUpdate` privileged path).
Frontend: `src/enquiry/queue.ts` (predicates), `src/enquiry/pricing.ts`
(`ceil5`, `finalFromMargin`, `splitBulkTotal`, `shareKey`),
`components/ManagementReview.tsx` (queue table),
`components/ManagementRatesPanel.tsx` (staged decision UI — pure math
imported from pricing), `hooks/useEnquiryData.ts` (`view="sales"` privileged).
