-- 0271_unify_packaging_forwarding.sql — one Packaging & Forwarding charge.
--
-- Quote stage already had the header charge (`shippingCharge` base +
-- `shippingGstPct`) while dispatch had a second manual charge
-- (`packagingCharge`/`packagingBase`/`packagingGstPct`, mig 0268/0269). They
-- both printed on the SO and collided. From 2026-12-22 the header charge IS
-- Packaging & Forwarding everywhere; the manual dispatch component is gone.
--
-- Fold every legacy order's packaging amount into that unified charge so the
-- payable total does not move:
--   old payable = value + packagingCharge - packagingBase
--   goods + old shipping gross = value - packagingBase
--   new shipping gross must cover (old shipping gross + packagingCharge)
--   new value    = old payable (the order value IS the payable total)
-- Legacy packaging columns stay dormant for history (no code reads them).
UPDATE "CrmSalesOrder"
SET
  "value" = ROUND("value" + "packagingCharge" - "packagingBase", 2),
  "shippingCharge" = ROUND(
    ("shippingCharge" * (1 + "shippingGstPct" / 100.0) + "packagingCharge")
    / (1 + (CASE WHEN "packagingCharge" > 0 THEN "packagingGstPct" ELSE "shippingGstPct" END) / 100.0),
  2),
  "shippingGstPct" = CASE WHEN "packagingCharge" > 0 THEN "packagingGstPct" ELSE "shippingGstPct" END
WHERE "packagingCharge" <> 0 OR "packagingBase" <> 0;
