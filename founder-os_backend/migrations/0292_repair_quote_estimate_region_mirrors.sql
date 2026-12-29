-- 0292 — repair Estimate mirror regions from their authoritative quotation.
-- syncEnquiryLinkRegion updated core_quote + CrmSalesOrder when an enquiry was
-- linked to Customer Master, but updated Estimate only by Enquiry.estNumber;
-- app quote mirrors (`cq:<quoteId>`) and Zoho quote mirrors stayed on their old
-- blank/wrong region (EST-26120344 stayed blank after its R2 link). The quote
-- region is customer-derived and authoritative; copy it onto every drifting
-- mirror row. Idempotent: only updates rows whose region differs.
UPDATE Estimate
SET region = (
  SELECT q.region
  FROM core_quote q
  WHERE CASE
    WHEN q.zohoEstimateId = '' THEN 'cq:' || q.id
    WHEN q.zohoEstimateId LIKE 'zq-%' THEN substr(q.zohoEstimateId, 4)
    ELSE q.zohoEstimateId
  END = Estimate.estimateId
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1
  FROM core_quote q
  WHERE CASE
    WHEN q.zohoEstimateId = '' THEN 'cq:' || q.id
    WHEN q.zohoEstimateId LIKE 'zq-%' THEN substr(q.zohoEstimateId, 4)
    ELSE q.zohoEstimateId
  END = Estimate.estimateId
    AND q.region <> ''
    AND q.region <> COALESCE(Estimate.region, '')
);
