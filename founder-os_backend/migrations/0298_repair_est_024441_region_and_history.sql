-- 0298 — repair EST-024441 (Maa Annapurna Roller Flour Mill, North R1).
--
-- The open-estimate fuzzy matcher linked estimate 1584229000024283162 to the
-- wrong duplicate client "Shri Annapurna Roller Flour Mill" (Hyderabad, R4):
-- ClientLink was fuzzy/0.76 → 1584229000000334352 and syncEstimateLinkRegion
-- copied R4 onto Estimate.region. The enquiry link, the Zoho customer id and
-- core_quote all point to the correct R1 account 1584229000000411213. The
-- accepted estimate therefore landed in R4 on the leaderboard, and its
-- business-history close was appended to the wrong customer.
--
-- Also fold the manual R1 duplicate (MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549)
-- into the canonical Zoho-linked row: copy its GSTIN / Ferozepur address and
-- tombstone the manual row. Idempotent: every update matches only the drifted
-- value / missing item.
UPDATE ClientLink
SET customerId = '1584229000000411213',
    unitId = '',
    matchKind = 'picked',
    score = 1,
    candidatesJson = '[]',
    linkedBy = '',
    linkedByName = 'repair-est-024441',
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE kind = 'estimate'
  AND refId = '1584229000024283162'
  AND customerId <> '1584229000000411213';

UPDATE "Estimate"
SET region = 'R1'
WHERE estimateId = '1584229000024283162'
  AND COALESCE(region, '') <> 'R1';

-- Remove the wrongly appended EST-024441 close from Shri Annapurna (R4).
UPDATE core_customer
SET business_history = json_set(
      business_history,
      '$.years."2026".accepted.plansifter_accessories.valuePaise',
      MAX(0, COALESCE(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.valuePaise'), 0) - 2640000),
      '$.years."2026".accepted.plansifter_accessories.items',
      json((
        SELECT json_group_array(value)
        FROM json_each(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.items'))
        WHERE value NOT IN (
          '9 XXX - 150 Width 115 cm Milling Fabrics',
          'Oval Ball PVC',
          'Paper Gum Tape 1.5 inches',
          'Gun tacker'
        )
      ))
    ),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000334352'
  AND EXISTS (
    SELECT 1
    FROM json_each(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.items'))
    WHERE value = 'Gun tacker'
  );

UPDATE core_customer
SET business_history = json_set(
      business_history,
      '$.years."2026".accepted.miscellaneous_mill_spares.valuePaise',
      MAX(0, COALESCE(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.valuePaise'), 0) - 770000),
      '$.years."2026".accepted.miscellaneous_mill_spares.items',
      json((
        SELECT json_group_array(value)
        FROM json_each(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.items'))
        WHERE value NOT IN ('Stapel Pin', 'Plansifter Frame Plain', 'Packaging & Forwarding')
      ))
    ),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000334352'
  AND EXISTS (
    SELECT 1
    FROM json_each(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.items'))
    WHERE value = 'Stapel Pin'
  );

UPDATE core_customer
SET business_history = json_remove(business_history, '$.years."2026".accepted.plansifter_accessories'),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000334352'
  AND COALESCE(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.valuePaise'), 0) <= 0
  AND json_array_length(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.items')) = 0;

UPDATE core_customer
SET business_history = json_remove(business_history, '$.years."2026".accepted.miscellaneous_mill_spares'),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000334352'
  AND COALESCE(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.valuePaise'), 0) <= 0
  AND json_array_length(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.items')) = 0;

UPDATE core_customer
SET business_history = json_remove(business_history, '$.years."2026"'),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000334352'
  AND json_type(business_history, '$.years."2026".accepted') IS NOT NULL
  AND (SELECT COUNT(*) FROM json_each(json_extract(business_history, '$.years."2026".accepted'))) = 0
  AND (SELECT COUNT(*) FROM json_each(COALESCE(json_extract(business_history, '$.years."2026".declined'), '{}'))) = 0;

-- Append the same close to the correct R1 customer.
UPDATE core_customer
SET business_history = json_set(
      business_history,
      '$.v', 1,
      '$.years."2026".declined', json(COALESCE(json_extract(business_history, '$.years."2026".declined'), '{}')),
      '$.years."2026".accepted.plansifter_accessories.valuePaise',
      COALESCE(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.valuePaise'), 0) + 2640000,
      '$.years."2026".accepted.plansifter_accessories.items',
      json((
        SELECT json_group_array(value)
        FROM (
          SELECT value
          FROM json_each(COALESCE(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.items'), '[]'))
          UNION
          SELECT '9 XXX - 150 Width 115 cm Milling Fabrics'
          UNION SELECT 'Oval Ball PVC'
          UNION SELECT 'Paper Gum Tape 1.5 inches'
          UNION SELECT 'Gun tacker'
        )
      )),
      '$.years."2026".accepted.miscellaneous_mill_spares.valuePaise',
      COALESCE(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.valuePaise'), 0) + 770000,
      '$.years."2026".accepted.miscellaneous_mill_spares.items',
      json((
        SELECT json_group_array(value)
        FROM (
          SELECT value
          FROM json_each(COALESCE(json_extract(business_history, '$.years."2026".accepted.miscellaneous_mill_spares.items'), '[]'))
          UNION
          SELECT 'Stapel Pin'
          UNION SELECT 'Plansifter Frame Plain'
          UNION SELECT 'Packaging & Forwarding'
        )
      ))
    ),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000411213'
  AND NOT EXISTS (
    SELECT 1
    FROM json_each(COALESCE(json_extract(business_history, '$.years."2026".accepted.plansifter_accessories.items'), '[]'))
    WHERE value = 'Gun tacker'
  );

-- Merge the manual duplicate's missing registration/address into the canonical
-- Maa Annapurna row; keep its history, links and contacts.
UPDATE core_customer
SET gstin = CASE
      WHEN COALESCE(gstin, '') = '' THEN COALESCE((SELECT gstin FROM core_customer WHERE id = 'MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549'), '')
      ELSE gstin
    END,
    district = CASE
      WHEN COALESCE(TRIM(district), '') IN ('', 'Ludhiana')
        THEN COALESCE((SELECT NULLIF(TRIM(district), '') FROM core_customer WHERE id = 'MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549'), district)
      ELSE district
    END,
    pincode = CASE
      WHEN COALESCE(pincode, '') IN ('', '0')
        THEN COALESCE((SELECT NULLIF(TRIM(pincode), '') FROM core_customer WHERE id = 'MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549'), pincode)
      ELSE pincode
    END,
    shippingAddress = CASE
      WHEN COALESCE(TRIM(shippingAddress), '') IN ('', 'Punjab, India')
        THEN COALESCE(NULLIF((SELECT shippingAddress FROM core_customer WHERE id = 'MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549'), ''), shippingAddress)
      ELSE shippingAddress
    END,
    billingAddress = CASE
      WHEN COALESCE(TRIM(billingAddress), '') IN ('', 'Punjab, India')
        THEN COALESCE(NULLIF((SELECT billingAddress FROM core_customer WHERE id = 'MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549'), ''), billingAddress)
      ELSE billingAddress
    END,
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '1584229000000411213';

UPDATE core_customer
SET searchText = lower(substr(
  COALESCE(displayName, '') || ' ' ||
  COALESCE(companyName, '') || ' ' ||
  COALESCE(contactPerson, '') || ' ' ||
  COALESCE(designation, '') || ' ' ||
  COALESCE(country, '') || ' ' ||
  COALESCE(state, '') || ' ' ||
  COALESCE(district, '') || ' ' ||
  COALESCE(subArea, '') || ' ' ||
  COALESCE(pincode, '') || ' ' ||
  COALESCE(gstin, '') || ' ' ||
  COALESCE(owner, '') || ' ' ||
  COALESCE(customerType, '') || ' ' ||
  COALESCE(customerTypeBase, '') || ' ' ||
  COALESCE(customerTypeTag, '') || ' ' ||
  COALESCE(duplicateGroup, '') || ' ' ||
  COALESCE(suggestedAction, '') || ' ' ||
  COALESCE(zohoCustomerId, '') || ' ' ||
  COALESCE(cityZoho, '') || ' ' ||
  COALESCE(cityVerified, '') || ' ' ||
  COALESCE(notes, '') || ' ' ||
  COALESCE(shippingAddress, '') || ' ' ||
  COALESCE(billingAddress, '') || ' ' ||
  COALESCE(officeAddress, '') || ' ' ||
  COALESCE(factoryAddress, '') || ' ' ||
  COALESCE(customerTypesJson, '') || ' ' ||
  COALESCE(phonesJson, '') || ' ' ||
  COALESCE(emailsJson, '') || ' ' ||
  COALESCE(secondaryContactsJson, '') || ' ' ||
  COALESCE(extraJson, '')
, 1, 6000))
WHERE id = '1584229000000411213';

UPDATE core_customer
SET status = 'DELETED',
    tombstonedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    actorId = '',
    actorReason = 'duplicate of 1584229000000411213 (repaired EST-024441)',
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'MANUAL-7f487e9d-cd8b-446a-987e-e6cadaf4d549'
  AND COALESCE(status, '') <> 'DELETED';

-- Abandon cached leaderboard / estimate payloads so the corrected region shows
-- without waiting for TTL (same generations the worker write paths bump).
INSERT INTO CacheGen (k, gen) VALUES ('rev:est', 1)
  ON CONFLICT(k) DO UPDATE SET gen = gen + 1;
INSERT INTO CacheGen (k, gen) VALUES ('telecalling:', 1)
  ON CONFLICT(k) DO UPDATE SET gen = gen + 1;
INSERT INTO CacheGen (k, gen) VALUES ('sales_copilot:estimates_cache', 1)
  ON CONFLICT(k) DO UPDATE SET gen = gen + 1;
