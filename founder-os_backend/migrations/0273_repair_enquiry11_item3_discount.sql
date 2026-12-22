-- 0273 — repair Enquiry No 11 (22 DEC, Sourcewell Flours Pvt Ltd) Item 3:
-- the selected quote carried a 31% vendor discount, but the decision recorded
-- no customer discount and a later stale save set rateAvailable=true beside
-- finalRate=105. Restore the 31% customer discount, snapshot the vendor
-- discount, recompute markup over the discounted base (108 × 0.69 = 74.52;
-- 105 − 74.52 = 30.48) and clear the bypass. Idempotent: only updates the
-- known row/item when it still carries finalRate 105.
UPDATE Enquiry
SET items = json_set(
  json_remove(items, '$[2].rateAvailableNote', '$[2].rateAvailableAt'),
  '$[2].finalDiscountPercent', 31,
  '$[2].finalVendorDiscountPercent', 31,
  '$[2].markup', 30.48,
  '$[2].rateAvailable', json('false')
)
WHERE id = '435d0102-9f89-42ee-809c-28a8121b9cd4'
  AND dailyNo = 11
  AND json_extract(items, '$[2].finalRate') = 105;
