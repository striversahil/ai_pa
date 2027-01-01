// field-report-create.ts — the ONE new-customer path for a confirmed field
// report. There is no public create-customer endpoint: the draft is the
// provenance, the id is synthetic (FIELD-<draftId>) because core_customer
// requires a non-empty, unique zohoCustomerId, and the row lands through the
// same prepareUpsert + updateCustomer validation as an import/edit.
import { zoneForRegion } from "../customer-push/pure";
import { regionForCustomer } from "../sales-regions/region-sync";
import { customerTypeLabel, normalizeExtraValues, sectionsForTypes } from "./customer-schema";
import { prepareUpsert, insertAudit, masterDb } from "./store";
import { getAllowedTypeBases, listTypeSchemas } from "./type-bases";
import { invalidateMasterDataCache, MasterDataError, updateCustomer } from "./service";
import type { CustomerPatch, ImportCustomer } from "./types";
import type { FieldReportDraft } from "../field-reporting/types";
import { suggestMillMatch } from "../field-visits/service";

type Actor = { id: string; name: string };

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

export async function assertNewCustomerAllowed(
  draft: FieldReportDraft, clientType: string, allowFuzzy: boolean,
): Promise<void> {
  const name = text(draft.mapped.millName);
  if (!name) throw new MasterDataError("Mill / company name is required to create a customer", 400);
  if (!text(draft.region)) throw new MasterDataError("Choose the region before creating a customer", 400);
  const selfId = "FIELD-" + draft.id;
  const storedKind = draft.match.kind;
  if (storedKind === "exact") {
    throw new MasterDataError("An exact Customer Master match already exists — confirm as an update", 409);
  }
  if (storedKind === "ambiguous") {
    throw new MasterDataError("Close the customer match before creating a new client", 409);
  }
  const storedFuzzy = storedKind === "fuzzy-unique" || storedKind === "fuzzy-best";
  if (draft.match.masterId && !(storedFuzzy && allowFuzzy)) {
    throw new MasterDataError("This report is matched to an existing customer — confirm as an update", 409);
  }
  // Re-check the CURRENT name: clearing a stored match must never turn an exact
  // or ambiguous Customer Master hit into an unchecked new customer.
  const fresh = await suggestMillMatch(name);
  // A retry after a partial insert legitimately matches the row this same draft
  // already created; that is never a reason to refuse the retry.
  const freshSelf = fresh.matchMasterId === selfId;
  if (fresh.matchKind === "exact" && !freshSelf) {
    throw new MasterDataError("An exact Customer Master match already exists — confirm as an update", 409);
  }
  if (fresh.matchKind === "ambiguous") {
    throw new MasterDataError("Close the customer match before creating a new client", 409);
  }
  const freshFuzzy = fresh.matchKind === "fuzzy-unique" || fresh.matchKind === "fuzzy-best";
  if (freshFuzzy && !allowFuzzy && !freshSelf) {
    throw new MasterDataError("A close name match exists — tick the new-customer confirmation first", 409);
  }
  const db = masterDb();
  if (!db) throw new MasterDataError("database not ready", 503);
  const row: any = await db.prepare(
    'SELECT "id" FROM core_customer WHERE LOWER(TRIM("companyName")) = LOWER(TRIM(?)) ' +
    'AND "status" <> \'DELETED\' LIMIT 1',
  ).bind(name).first();
  if (row && text(row.id) !== selfId) throw new MasterDataError("A customer with this name already exists", 409);
  const allowed = await getAllowedTypeBases();
  if (!allowed.some((base) => base.base.toLowerCase() === text(clientType).toLowerCase())) {
    throw new MasterDataError("The source client type is not an allowed client type", 400);
  }
}

function importCustomer(
  draft: FieldReportDraft, clientType: string, patch: CustomerPatch, region: string, district: string,
): ImportCustomer {
  const id = "FIELD-" + draft.id;
  // The selected preview patch is the ONLY source of optional facts. Without
  // this, unchecking a row in the confirmation preview would still write it
  // into a new customer. The company name is identity and always falls back
  // to the report itself.
  const company = text(patch.companyName) || text(draft.mapped.millName);
  const phones = Array.isArray(patch.phones) ? patch.phones : [];
  const emails = Array.isArray(patch.emails) ? patch.emails : [];
  const secondaryContacts = Array.isArray(patch.secondaryContacts) ? patch.secondaryContacts : [];
  const country = text((patch as any).country) || "India";
  return {
    id, zohoCustomerId: id, region, zone: zoneForRegion(region),
    subArea: "", country, state: text(patch.state), district, pincode: text(patch.pincode),
    displayName: company, companyName: company,
    customerType: customerTypeLabel([clientType], ""),
    customerTypes: [clientType], typeBase: clientType, typeTag: "",
    status: "Active", contactPerson: text(patch.contactPerson),
    designation: text(patch.designation),
    phones, emails, secondaryContacts,
    shippingAddress: "", billingAddress: "",
    officeAddress: "", factoryAddress: text(patch.factoryAddress),
    latitude: "", longitude: "", gstin: text(patch.gstin),
    owner: "", pipelineStage: "", estimateCount: 0, lastEstimateDate: "",
    salesOrderCount: 0, lastSalesOrderDate: "",
    cityZoho: "", cityVerified: "", citySource: "",
    locationBasis: "", duplicateGroup: "", duplicateConfidence: "",
    suggestedAction: "", notes: text(patch.notes),
  };
}

export async function createCustomerFromDraft(
  draft: FieldReportDraft, patch: CustomerPatch, clientType: string,
  actor: Actor, isManager: boolean,
): Promise<string> {
  const db = masterDb();
  if (!db) throw new MasterDataError("database not ready", 503);
  const district = text(patch.district) || text(draft.mapped.city) || "";
  if (!district) throw new MasterDataError("District is required to create a customer", 400);
  const region = await regionForCustomer(db, {
    country: text((patch as any).country) || "India",
    state: text(patch.state),
    district,
  });
  const customer = importCustomer(draft, clientType, patch, region || text(draft.region), district);
  const extras = (patch.extra ?? {}) as Record<string, unknown>;
  // Validate the authored additional answers BEFORE the insert: a bad number
  // or option must not leave a half-created FIELD- row behind.
  const schemas = await listTypeSchemas();
  const sections = sectionsForTypes(schemas, [clientType]);
  const checked = normalizeExtraValues(sections, extras, { enforceRequired: false });
  if (checked.errors.length > 0) throw new MasterDataError(checked.errors.join(" · "), 400);
  // A retry after a partial confirm must never re-run the import upsert: it
  // would overwrite fields the operator did not select on the retry. Apply the
  // fresh preview patch through the same validated update path instead.
  const already = await db.prepare('SELECT "id" FROM core_customer WHERE "id" = ? LIMIT 1').bind(customer.id).first();
  if (already) {
    await updateCustomer(customer.id, patch, actor, isManager, "field-report-create");
    return customer.id;
  }
  await db.batch([prepareUpsert(db, customer)]);
  const extraKeys = Object.keys(checked.values);
  if (extraKeys.length > 0) {
    await updateCustomer(customer.id, { extra: checked.values }, actor, isManager, "field-report-create");
  } else {
    await insertAudit({
      actorId: actor.id, actorName: actor.name, action: "field-report-create",
      entityId: customer.id,
      detail: { draftId: draft.id, region: draft.region, sourceId: draft.sourceId },
    });
    await invalidateMasterDataCache();
  }
  return customer.id;
}
