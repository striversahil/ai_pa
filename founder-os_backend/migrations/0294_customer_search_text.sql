-- 0294 — Customer Master single-column search haystack.
-- Mirrors Enquiry.searchText (mig 0058): list search scans one lowercased
-- column per word instead of 24 columns × words × (page + COUNT), which made
-- pasted/multi-word searches crawl on the full book.
ALTER TABLE core_customer ADD COLUMN searchText TEXT NOT NULL DEFAULT '';

UPDATE core_customer SET searchText = lower(substr(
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
, 1, 6000));
