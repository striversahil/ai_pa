// service.ts — read/write lifecycles for the customer master.
//
// Reads are paged in SQL (list-query.ts, founder paging standard 2026-11-21):
// one page of customers + COUNT totals, and a KV-cached summary (region tabs,
// KPI tiles, filter options). Writes are narrow (a record patch, a
// duplicate-group review, a JSON re-import) and every one of them invalidates
// the summaries + audits the actor.
import { cacheDelPrefix } from '../../shared/cache';
import type { CustomerPatch, DuplicateReview, MasterCustomerDetail, MasterImportResult, MasterSummary } from './types';
import { isDuplicateReview } from './types';
import { canonicalCountry } from './countries';
import {
  cleanText, toCustomerDetail, parseImportPayload, normalizePhone,
  normalizeEmail, normalizeGstin, normalizeCustomerType, cleanBlock,
} from './parse';
import {
  countCustomers, getCustomerRow, insertAudit, lastAuditAt,
  upsertCustomers, upsertRegions, updateCustomerRow, patchToColumns,
  MANAGER_ONLY_FIELDS, markDuplicateGroupRow, deleteCustomerRow, PATCH_COLUMNS, listCustomerIds,
  masterDb,
} from './store';
import { getMasterSummary, invalidateMasterSummaries } from './list-query';
import {
  customerTypeLabel, customerTypesFromRow, mergeExtraValues, normalizeCustomerTypes,
  normalizeExtraValues, sectionsForTypes,
} from './customer-schema';
import { getAllowedTypeBases, listTypeSchemas } from './type-bases';
import { regionForCustomer, recomputeCustomerRegion, loadRegionCatalog } from '../sales-regions/region-sync';
import { loadGeoIndex } from '../sales-regions/geography-store';
import { zoneForRegion } from '../customer-push/pure';
import { recomputeAllRegions } from '../sales-regions/region-all';
import { regionForCustomer as resolveCustomerRegion } from '../sales-regions/region-policy';
import { composeCustomerSearchText } from './search-text';
import { listUnitsForCustomer } from './units';
import { importCustomerUnits } from './unit-service';

export { getAllowedTypeBases } from './type-bases';

export { MASTER_CACHE_KEY, invalidateMasterDataCache } from './invalidate';
import { invalidateMasterDataCache } from './invalidate';

export class MasterDataError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Workspace data payload: the whole-book summary (no rows — customers page
 *  via GET /api/master-data/customers). */
export async function getMasterDataPayload(): Promise<MasterSummary> {
  return getMasterSummary('', '', '');
}

/** Header stamp: last import or edit. Cheap enough to sit outside the payload
 *  cache (single-row read) but folded into it to keep the route to one call. */
export async function getMasterDataStamp(): Promise<{ updatedAt: string; count: number }> {
  const [updatedAt, count] = await Promise.all([lastAuditAt(), countCustomers()]);
  return { updatedAt, count };
}


export async function getCustomerDetail(id: string): Promise<MasterCustomerDetail> {
  const key = cleanText(id, 60);
  if (!key) throw new MasterDataError('customer id is required', 400);
  const row = await getCustomerRow(key);
  if (!row) throw new MasterDataError('customer not found', 404);
  const units = await listUnitsForCustomer(key);
  return { ...toCustomerDetail(row), units };
}

// ── Writes ──────────────────────────────────────────────────────────────────

import { sanitizePatch } from './sanitize';
export { sanitizePatch };

export interface Actor {
  id: string;
  name: string;
}

export async function updateCustomer(
  id: string,
  patch: CustomerPatch,
  actor: Actor,
  isManager: boolean,
  auditAction: 'customer-edit' | 'field-report-update' | 'field-report-create' = 'customer-edit',
  /** Extra trail facts — e.g. the approved change request and who asked. */
  audit?: { note?: string | null; meta?: Record<string, unknown> },
): Promise<MasterCustomerDetail> {
  const key = cleanText(id, 60);
  if (!key) throw new MasterDataError('customer id is required', 400);
  const existing = await getCustomerRow(key);
  if (!existing) throw new MasterDataError('customer not found', 404);
  const { clean, changed } = sanitizePatch(patch ?? {});
  // Region always follows the client's district (domestic) / state (non-domestic)
  // via the live Sales region catalog — editing location inside Customer Master
  // re-derives it and (below) propagates to linked Estimate / Quote / Order.
  const locationTouched = 'country' in clean || 'state' in clean || 'district' in clean || 'pincode' in clean;
  const nextCountry = 'country' in clean ? String(clean.country ?? '') : String((existing as any).country ?? '');
  const nextState = 'state' in clean ? String(clean.state ?? '') : String((existing as any).state ?? '');
  const nextDistrict = 'district' in clean ? String(clean.district ?? '') : String((existing as any).district ?? '');
  const nextPincode = 'pincode' in clean ? String(clean.pincode ?? '') : String((existing as any).pincode ?? '');
  const derivedRegion = await regionForCustomer(masterDb(), { country: nextCountry, state: nextState, district: nextDistrict, pincode: nextPincode });
  delete clean.region;
  const ri = changed.indexOf('region');
  if (ri >= 0) changed.splice(ri, 1);
  if (String(existing.region ?? '') !== derivedRegion) {
    clean.region = derivedRegion;
    changed.push('region');
  }
  // Zone is never user-selected — it follows the derived region on location edits.
  const derivedZone = zoneForRegion(derivedRegion);
  if (locationTouched || String(existing.region ?? '') !== derivedRegion) {
    if (String(existing.zone ?? '') !== derivedZone) {
      clean.zone = derivedZone;
      if (!changed.includes('zone')) changed.push('zone');
    }
  }
  // Resolve any type touch into the full customerType/base/tag triple AND the
  // multi-type list. Every base must be one of the sales-head's allowed bases;
  // the tag stays a free qualifier on the primary (first) type.
  const typeTouched = 'customerType' in clean || 'customerTypes' in clean || 'customerTypeTag' in clean;
  let effectiveTypes = customerTypesFromRow(existing);
  if (typeTouched) {
    const requested = 'customerTypes' in clean
      ? normalizeCustomerTypes(clean.customerTypes)
      : 'customerType' in clean
        ? normalizeCustomerTypes(clean.customerType)
        : effectiveTypes;
    const allowed = await getAllowedTypeBases();
    const canonical: string[] = [];
    for (const base of requested) {
      const hit = allowed.find((a) => a.base.toLowerCase() === base.toLowerCase());
      if (!hit) {
        throw new MasterDataError(
          `unknown client type "${base}" — ask the sales-head to add it in the Controller`,
          400,
        );
      }
      if (!canonical.some((b) => b.toLowerCase() === hit.base.toLowerCase())) canonical.push(hit.base);
    }
    if (canonical.length === 0) throw new MasterDataError('pick at least one client type', 400);
    const tagInput = 'customerTypeTag' in clean
      ? String(clean.customerTypeTag ?? '')
      : String((existing as any).customerTypeTag ?? '');
    const norm = normalizeCustomerType(`${canonical[0]} ${tagInput}`.trim());
    clean.customerTypes = canonical;
    clean.customerType = customerTypeLabel(canonical, norm.tag);
    clean.customerTypeBase = norm.base;
    clean.customerTypeTag = norm.tag;
    for (const k of ['customerTypes', 'customerType', 'customerTypeBase', 'customerTypeTag']) {
      if (!changed.includes(k)) changed.push(k);
    }
    effectiveTypes = canonical;
  }
  // Additional information: merge the submitted answers over the stored ones,
  // then typecheck against the UNION of the selected types' schemas. A
  // violation is a 400 naming the field — never a silent drop.
  if ('extra' in clean) {
    let stored: Record<string, unknown> = {};
    try { stored = mergeExtraValues(JSON.parse(String((existing as any).extraJson ?? '') || '{}')); } catch { stored = {}; }
    const schemas = await listTypeSchemas();
    const sections = sectionsForTypes(schemas, effectiveTypes);
    const merged = { ...stored, ...(clean.extra as Record<string, unknown>) };
    const { values, errors } = normalizeExtraValues(sections, merged, { enforceRequired: false });
    if (errors.length > 0) throw new MasterDataError(errors.join(' · '), 400);
    // Answers for a type this client left are KEPT (never silently destroyed);
    // only the union's fields are re-typechecked here.
    clean.extra = { ...stored, ...values };
  }
  if (changed.length === 0) throw new MasterDataError('nothing to update', 400);
  const managerOnly = changed.filter((k) => k !== 'region' && MANAGER_ONLY_FIELDS.has(k));
  if (managerOnly.length > 0 && !isManager) {
    throw new MasterDataError(
      `only the sales-head can change ${managerOnly.join(', ')}`,
      403,
    );
  }
  const { columns, values } = patchToColumns(clean);
  // Keep the single-column search haystack in step with the row (mig 0294).
  columns.push('searchText');
  values.push(composeCustomerSearchText({ ...(existing as any), ...clean }));
  await updateCustomerRow(key, columns, values, { id: actor.id, reason: auditAction });
  // The trail stores before AND after per field so the drawer's audit log can
  // print "old → new" without diffing snapshots (core_log, mig 0218).
  const afterRow: Record<string, unknown> = {};
  columns.forEach((col, i) => { afterRow[col] = values[i]; });
  await insertAudit({
    actorId: actor.id, actorName: actor.name, action: auditAction, entityId: key,
    label: String((existing as any).displayName || (existing as any).companyName || ''),
    note: audit?.note ?? null,
    detail: {
      fields: changed,
      before: Object.fromEntries(changed.map((k) => [k, (existing as any)[PATCH_COLUMNS[k]] ?? ''])),
      after: Object.fromEntries(changed.map((k) => [k, afterRow[PATCH_COLUMNS[k]] ?? ''])),
      ...(audit?.meta ?? {}),
    },
  });
  await invalidateMasterDataCache();
  if (locationTouched || String(existing.region ?? '') !== derivedRegion) {
    await recomputeCustomerRegion(masterDb(), key).catch(() => null);
  }
  // A type change re-maps the leaderboard's consumer/reseller split, which is
  // cached separately — bust it so the Controller re-reads immediately.
  if (typeTouched) {
    try { await cacheDelPrefix('telecalling:dashboard'); } catch { /* non-fatal */ }
  }
  return getCustomerDetail(key);
}

export async function setDuplicateReview(
  group: string,
  review: DuplicateReview,
  actor: Actor,
): Promise<{ group: string; review: DuplicateReview; changed: number }> {
  const g = cleanText(group, 20);
  if (!g) throw new MasterDataError('duplicate group is required', 400);
  if (!isDuplicateReview(review)) throw new MasterDataError('review must be open, keep-master or ignored', 400);
  const changed = await markDuplicateGroupRow(g, review, actor.name);
  if (changed === 0) throw new MasterDataError('duplicate group not found', 404);
  await insertAudit({
    actorId: actor.id, actorName: actor.name, action: 'duplicate-review', entityId: g,
    detail: { review, rows: changed },
  });
  await invalidateMasterDataCache();
  return { group: g, review, changed };
}

/** Tombstone delete — sales-head only (root as system owner). Pipeline rows (any
 *  estimate or sales order on file) are refused: set Inactive instead so
 *  history survives. The row stays with `status='DELETED'` (never row-deleted);
 *  book reads exclude tombstones, so the served book is unchanged. Busts the
 *  telecalling dashboard cache too — a deleted client un-maps from the
 *  Controller's auto-match immediately. */
export async function deleteCustomer(
  id: string,
  actor: Actor,
  canDelete: boolean,
): Promise<{ id: string; name: string }> {
  if (!canDelete) {
    throw new MasterDataError('only the sales-head can delete clients', 403);
  }
  const key = cleanText(id, 60);
  if (!key) throw new MasterDataError('customer id is required', 400);
  const existing = await getCustomerRow(key);
  if (!existing) throw new MasterDataError('customer not found', 404);
  const estCount = Number((existing as any).estimateCount ?? 0) || 0;
  const soCount = Number((existing as any).salesOrderCount ?? 0) || 0;
  // `displayName` is blank on a few imported clients; name them the way the
  // record does (company), never “”.
  const label = cleanText((existing as any).displayName, 200) || cleanText((existing as any).companyName, 200) || key;
  if (estCount > 0 || soCount > 0) {
    throw new MasterDataError(
      `“${label}” has ${estCount} estimate${estCount === 1 ? '' : 's'} and ${soCount} sales order${soCount === 1 ? '' : 's'} — set it Inactive instead of deleting`,
      400,
    );
  }
  const name = label;
  await deleteCustomerRow(key, { id: actor.id, reason: 'customer-delete' });
  await insertAudit({
    actorId: actor.id, actorName: actor.name, action: 'customer-delete', entityId: key,
    detail: { name },
  });
  await invalidateMasterDataCache();
  try { await cacheDelPrefix('telecalling:dashboard'); } catch { /* non-fatal */ }
  return { id: key, name };
}

/** Re-import the master extract (same shape as data/master_data.json) OR a
 *  Customer Master JSON download. Upsert-only: rows missing from the file are
 *  never deleted — a partial extract must not wipe the book. A matching id
 *  OVERWRITES every field the file carries (empty values included); keys absent
 *  from the file keep stored values. Business history, call logs and
 *  receivables are never written by this path (founder decision 2026-12-10).
 *
 *  NO size limit of our own (founder decision 2026-11-27: the 12 MB cap is
 *  gone). The old check re-serialized the whole body just to measure it — a
 *  full extra copy of a multi-MB object on a 128 MB isolate. Cloudflare is
 *  the only ceiling: a request body is capped at 100 MB at the edge, and the
 *  writes are already chunked (upsert.ts#upsertCustomers, 50 rows a batch),
 *  and the UI slices a full book into ~1000-row POSTs, so a large file costs
 *  requests, not a single timed-out one — and never memory beyond the parse. */
export async function importMasterData(json: unknown, actor: Actor): Promise<MasterImportResult> {
  if (!json || typeof json !== 'object') throw new MasterDataError('expected a JSON object', 400);
  const parsed = parseImportPayload(json);
  if (parsed.customers.length === 0) {
    throw new MasterDataError('no customers found — expected { summary, regions: { R1: [...] } }', 400);
  }
  // Region is always derived from the client's district / geography map (domestic) / state.
  const catalog = await loadRegionCatalog(masterDb());
  const geo = await loadGeoIndex(masterDb()).catch(() => null);
  for (const c of parsed.customers) {
    c.region = resolveCustomerRegion({ country: (c as any).country, state: c.state, district: c.district, pincode: c.pincode }, catalog, geo ?? undefined);
    c.present = [...new Set([...(c.present ?? []), 'region'])];
  }
  // Additional information is typechecked against the selected client types'
  // union schema, exactly like a drawer save (unknown keys dropped, violations
  // reported per row). Only rows that CARRY the column are validated.
  const extraErrors: string[] = [];
  if (parsed.customers.some((c) => c.present?.includes('extra'))) {
    const schemas = await listTypeSchemas();
    for (const customer of parsed.customers) {
      if (!customer.present?.includes('extra')) continue;
      const cleaned = normalizeExtraValues(sectionsForTypes(schemas, customer.customerTypes), customer.extra ?? {}, { enforceRequired: false });
      customer.extra = cleaned.values;
      if (cleaned.errors.length) {
        extraErrors.push(`"${customer.displayName}": ${cleaned.errors.slice(0, 3).join('; ')}`);
      }
    }
  }
  const existing = await listCustomerIds();
  let inserted = 0;
  let updated = 0;
  // What the file actually carried, per contact column. A column that reads 0
  // here is EMPTY IN THE FILE, not silently dropped by the parser — the report
  // the operator needs when an import turns up blank fields.
  const fields = {
    contactPerson: 0, phones: 0, emails: 0, gstin: 0, city: 0,
    secondaryContacts: 0, shippingAddress: 0, billingAddress: 0,
    officeAddress: 0, factoryAddress: 0, latitude: 0, longitude: 0, units: 0,
  };
  for (const c of parsed.customers) {
    if (existing.has(c.zohoCustomerId)) updated++;
    else inserted++;
    if (c.contactPerson) fields.contactPerson++;
    if (c.phones.length) fields.phones++;
    if (c.emails.length) fields.emails++;
    if (c.gstin) fields.gstin++;
    if (c.district) fields.city++;
    if (c.secondaryContacts.length > 0) fields.secondaryContacts++;
    if (c.shippingAddress) fields.shippingAddress++;
    if (c.billingAddress) fields.billingAddress++;
    if (c.officeAddress) fields.officeAddress++;
    if (c.factoryAddress) fields.factoryAddress++;
    if (c.latitude) fields.latitude++;
    if (c.longitude) fields.longitude++;
  }
  await upsertRegions(parsed.regions);
  await upsertCustomers(parsed.customers);
  // Nested Units: upsert-only per customer (missing units stay untouched).
  let unitsCreated = 0;
  let unitsUpdated = 0;
  let unitsCarried = 0;
  const unitErrors: string[] = [];
  for (const c of parsed.customers) {
    if (!Array.isArray(c.units)) continue;
    unitsCarried += c.units.length;
    const res = await importCustomerUnits(c.id, c.units);
    unitsCreated += res.created;
    unitsUpdated += res.updated;
    if (res.errors.length) unitErrors.push(`"${c.displayName}" ${res.errors.slice(0, 3).join('; ')}`);
  }
  fields.units = unitsCarried;
  // Propagate state-derived regions to linked estimates/quotes/orders.
  await recomputeAllRegions(masterDb()).catch(() => null);
  const errors = parsed.skipped
    ? [`${parsed.skipped} record(s) skipped — ${parsed.skippedNoId} without a Zoho customer id, ${parsed.skippedNoName} without a name`]
    : [];
  if (extraErrors.length) {
    errors.push(`${extraErrors.length} row(s) had invalid additional information: ${extraErrors.slice(0, 5).join(' · ')}`);
  }
  if (unitErrors.length) {
    errors.push(`${unitErrors.length} customer row(s) had invalid units: ${unitErrors.slice(0, 5).join(' · ')}`);
  }
  await insertAudit({
    actorId: actor.id, actorName: actor.name, action: 'import', entityId: 'master',
    detail: {
      received: parsed.customers.length, inserted, updated,
      skipped: parsed.skipped, skippedNoId: parsed.skippedNoId, skippedNoName: parsed.skippedNoName,
      regions: parsed.regions.length, fields,
      units: { carried: unitsCarried, created: unitsCreated, updated: unitsUpdated },
    },
  });
  await invalidateMasterDataCache();
  return {
    received: parsed.customers.length,
    inserted,
    updated,
    skipped: parsed.skipped,
    regions: parsed.regions.length,
    fields,
    errors,
  };
}
