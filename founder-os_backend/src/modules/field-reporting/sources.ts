// sources.ts — configured form sources: discovery, validation, persistence.
//
// Sales Controller picks an existing named integration account + a form that
// already delivered once; no provider API call and no second webhook URL. The
// mapping and region owners are stored data, and every draft snapshots them.
import { cached, cacheDelPrefix } from "../../shared/cache";
import { getProviderManifest } from "../integrations/gateway/manifest";
import { listInstances } from "../integrations/gateway/store";
import { listTypeSchemas } from "../master-data/type-bases";
import { listFieldStaff, resolveFieldStaffRow } from "../field-visits/store";
import { extractSubmission, getFormProvider, listFormProviders } from "./providers";
import {
  findSource, insertSource, listSources, parseMapping, sourceDraftCounts, updateSourceRow,
} from "./store";
import {
  DRAFT_FIELDS, MAPPING_TRANSFORMS, REGION_CODES, STANDARD_CUSTOMER_TARGETS,
  isDraftField, isStandardTarget, type FieldMapping, type FieldReportOptions,
  type FieldReportSource, type MappingTransform, type SubmissionField,
} from "./types";

type Db = any;

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
}

function listFrom(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(text(raw) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function extraFieldsOf(schemas: any[]): Array<{ key: string; label: string; type: string; typeKey: string }> {
  const seen = new Set<string>();
  const out: Array<{ key: string; label: string; type: string; typeKey: string }> = [];
  for (const schema of schemas) {
    for (const section of schema.sections ?? []) {
      for (const field of section.fields ?? []) {
        const key = text(field.key);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({ key, label: text(field.label) || key, type: text(field.type) || "text", typeKey: text(schema.typeKey) });
      }
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

export async function fieldReportOptions(db: Db): Promise<FieldReportOptions> {
  return cached("field-reporting:options", 20_000, async () => {
    const [instances, schemas, staff, sources] = await Promise.all([
      listInstances(db).catch(() => []),
      listTypeSchemas().catch(() => []),
      listFieldStaff(db).catch(() => []),
      listSources(db).catch(() => []),
    ]);
    const accountRows = (instances as any[]).filter((row) => listFormProviders().some((p) => p.key === row.provider));
    const accounts = accountRows.map((row) => ({
      provider: text(row.provider),
      providerLabel: text(getProviderManifest(text(row.provider))?.label) || text(row.provider),
      instanceKey: text(row.instanceKey),
      label: text(row.label),
      enabled: !!row.enabled,
    }));
    const byForm = new Map<string, FieldReportOptions["forms"][number]>();
    for (const account of accounts) {
      const sourceName = account.provider + ":" + account.instanceKey;
      const res = await db.prepare(
        'SELECT "rawPayload", "receivedAt" FROM hlp_ingested_data WHERE "source" = ? ' +
        'ORDER BY "receivedAt" DESC LIMIT 80',
      ).bind(sourceName).all().catch(() => null);
      for (const row of ((res?.results ?? []) as any[])) {
        let payload: Record<string, any> = {};
        try { payload = JSON.parse(text(row.rawPayload) || "{}"); } catch { continue; }
        const submission = extractSubmission(account.provider, payload);
        if (!submission?.formId) continue;
        const key = account.provider + "|" + account.instanceKey + "|" + submission.formId;
        let form = byForm.get(key);
        if (!form) {
          form = {
            provider: account.provider, instanceKey: account.instanceKey,
            formId: submission.formId, formName: submission.formName || submission.formId,
            lastSeenAt: text(row.receivedAt), fields: [],
          };
          byForm.set(key, form);
        }
        // A form can hide optional questions per submission; merge keys across
        // the recent deliveries so the Controller can map every column.
        for (const field of submission.fields) {
          if (!form.fields.some((known) => known.key === field.key)) form.fields.push(field);
        }
      }
    }
    const forms = [...byForm.values()];
    const seen = new Set(byForm.keys());
    // A configured form stays editable even when its last delivery has aged
    // out of the staged-data scan; labels come from the saved mapping.
    for (const source of sources) {
      const key = source.provider + "|" + source.instanceKey + "|" + source.formId;
      if (seen.has(key)) continue;
      seen.add(key);
      forms.push({
        provider: source.provider, instanceKey: source.instanceKey,
        formId: source.formId, formName: source.formName || source.formId,
        lastSeenAt: source.lastDeliveryAt,
        fields: source.mapping.map((row) => ({
          key: row.sourceKey, label: row.sourceLabel || row.sourceKey,
          type: row.sourceType || "text", value: "",
        })),
      });
    }
    return {
      accounts,
      forms: forms.sort((a, b) => text(b.lastSeenAt).localeCompare(text(a.lastSeenAt))),
      clientTypes: (schemas as any[]).map((schema) => ({
        base: text(schema.typeKey), segment: "", count: 0,
      })).filter((row) => !!row.base),
      staff: (staff as any[]).map((row) => ({ id: text(row.id), name: text(row.name), region: text(row.region) })),
      extraFields: extraFieldsOf(schemas as any[]),
    };
  }) as Promise<FieldReportOptions>;
}

export interface SourceInput {
  label?: unknown; provider?: unknown; instanceKey?: unknown; formId?: unknown;
  formName?: unknown; clientType?: unknown; active?: unknown; mapping?: unknown;
  regionOwners?: unknown;
}

export interface NormalizedSourceInput {
  label: string; provider: string; instanceKey: string; formId: string;
  formName: string; clientType: string; active: boolean;
  mapping: FieldMapping[]; regionOwners: Record<string, string>;
}

function normalizeTransform(raw: unknown): MappingTransform {
  const value = text(raw) as MappingTransform;
  return MAPPING_TRANSFORMS.includes(value) ? value : "text";
}

export function normalizeMapping(raw: unknown): FieldMapping[] {
  return listFrom(raw).map((row) => ({
    sourceKey: text(row?.sourceKey),
    sourceLabel: text(row?.sourceLabel) || text(row?.sourceKey),
    sourceType: text(row?.sourceType) || "text",
    draftField: isDraftField(row?.draftField) ? row.draftField : "",
    customerTarget: text(row?.customerTarget),
    transform: normalizeTransform(row?.transform),
    required: !!row?.required,
  })).filter((row) => !!row.sourceKey);
}

export function validateMappingShape(mapping: FieldMapping[], extraKeys: Set<string>): string[] {
  const errors: string[] = [];
  if (mapping.length === 0) return ["Map at least one form field"];
  const sourceKeys = new Set<string>();
  const draftFields = new Set<string>();
  const targets = new Set<string>();
  for (const row of mapping) {
    if (!row.sourceKey) errors.push("A mapping row has no form field");
    if (sourceKeys.has(row.sourceKey)) errors.push("Form field mapped twice: " + row.sourceKey);
    sourceKeys.add(row.sourceKey);
    if (row.draftField) {
      if (!(DRAFT_FIELDS as readonly string[]).includes(row.draftField)) errors.push("Unknown draft field: " + row.draftField);
      if (draftFields.has(row.draftField)) errors.push("Draft field mapped twice: " + row.draftField);
      draftFields.add(row.draftField);
    }
    if (!row.customerTarget) continue;
    const isExtra = row.customerTarget.startsWith("extra.");
    if (!isStandardTarget(row.customerTarget) && !isExtra) errors.push("Unknown customer target: " + row.customerTarget);
    if (isExtra && !extraKeys.has(row.customerTarget.slice(6))) errors.push("Additional-information field does not exist: " + row.customerTarget.slice(6));
    const mergeable = row.customerTarget === "phones" || row.customerTarget === "emails";
    if (!mergeable && targets.has(row.customerTarget)) errors.push("Customer field mapped twice: " + row.customerTarget);
    targets.add(row.customerTarget);
  }
  for (const field of ["day", "region", "millName"]) {
    if (!draftFields.has(field)) errors.push("Required draft field is not mapped: " + field);
  }
  if (targets.size === 0) errors.push("Map at least one Customer Master field");
  return [...new Set(errors)];
}

export async function validateSourceInput(
  db: Db, raw: SourceInput, existingId = "",
): Promise<{ input: NormalizedSourceInput; errors: string[] }> {
  const errors: string[] = [];
  const label = text(raw.label);
  const provider = text(raw.provider).toLowerCase();
  const instanceKey = text(raw.instanceKey).toLowerCase();
  const formId = text(raw.formId);
  const formName = text(raw.formName);
  const clientType = text(raw.clientType);
  const active = !!raw.active;
  if (label.length < 2 || label.length > 80) errors.push("Name must be 2–80 characters");
  if (!getFormProvider(provider)) errors.push("Unsupported form provider");
  if (!instanceKey) errors.push("Pick an integration account");
  if (!formId || formId.length > 100) errors.push("Pick a form");
  const instances = await listInstances(db).catch(() => []);
  const account: any = (instances as any[]).find((row) => text(row.provider) === provider && text(row.instanceKey) === instanceKey);
  if (!account) errors.push("That integration account does not exist");
  else if (active && !account.enabled) errors.push("Enable the integration account before activating this form");
  if (!clientType) {
    if (active) errors.push("Pick the client type this form creates");
  } else {
    const schemas = await listTypeSchemas().catch(() => []);
    if (!(schemas as any[]).some((schema) => text(schema.typeKey) === clientType)) errors.push("Unknown client type");
  }
  const schemas = clientType ? await listTypeSchemas().catch(() => []) : [];
  const extraKeys = new Set(extraFieldsOf(schemas as any[]).map((field) => field.key));
  const mapping = normalizeMapping(raw.mapping);
  errors.push(...validateMappingShape(mapping, extraKeys));
  const regionOwnersRaw = record(raw.regionOwners);
  const regionOwners: Record<string, string> = {};
  const staff = await listFieldStaff(db).catch(() => []);
  const staffById = new Map((staff as any[]).map((row) => [text(row.id), row]));
  for (const [region, staffIdRaw] of Object.entries(regionOwnersRaw)) {
    const staffId = text(staffIdRaw);
    if (!(REGION_CODES as readonly string[]).includes(region)) { errors.push("Unknown region owner key: " + region); continue; }
    if (!staffId) continue;
    const member: any = staffById.get(staffId);
    if (!member) { errors.push("Region owner is not an active field staff member"); continue; }
    if (text(member.region) && text(member.region) !== region) errors.push(member.name + " belongs to " + member.region + ", not " + region);
    regionOwners[region] = staffId;
  }
  if (active && staff.length === 0) errors.push("Seat at least one field staff member before activating a form");
  if (!existingId && formId) {
    const duplicate = await findSource(db, provider, instanceKey, formId);
    if (duplicate) errors.push("This form is already configured for that account");
  }
  return {
    input: { label, provider, instanceKey, formId, formName, clientType, active, mapping, regionOwners },
    errors: [...new Set(errors)],
  };
}

export async function createSource(
  db: Db, raw: SourceInput, actor: { id: string; name: string },
): Promise<FieldReportSource> {
  const checked = await validateSourceInput(db, raw);
  if (checked.errors.length > 0) throw Object.assign(new Error(checked.errors.join(" · ")), { status: 400 });
  const now = new Date().toISOString();
  const source: FieldReportSource = {
    id: crypto.randomUUID(), ...checked.input, mappingVersion: 1, lastDeliveryAt: "",
    createdBy: actor.id, createdByName: actor.name, createdAt: now,
    updatedBy: actor.id, updatedByName: actor.name, updatedAt: now,
  };
  await insertSource(db, source, actor, now);
  await cacheDelPrefix("field-reporting:");
  return source;
}

export async function updateSource(
  db: Db, id: string, raw: SourceInput, actor: { id: string; name: string },
): Promise<FieldReportSource> {
  const current = (await listSources(db)).find((source) => source.id === id);
  if (!current) throw Object.assign(new Error("Source not found"), { status: 404 });
  const merged: SourceInput = {
    label: raw.label ?? current.label,
    provider: current.provider, instanceKey: current.instanceKey, formId: current.formId,
    formName: raw.formName ?? current.formName,
    clientType: raw.clientType ?? current.clientType,
    active: raw.active ?? current.active,
    mapping: raw.mapping ?? current.mapping,
    regionOwners: raw.regionOwners ?? current.regionOwners,
  };
  const checked = await validateSourceInput(db, merged, id);
  if (checked.errors.length > 0) throw Object.assign(new Error(checked.errors.join(" · ")), { status: 400 });
  const now = new Date().toISOString();
  const updated: FieldReportSource = {
    ...current, ...checked.input, updatedBy: actor.id,
    updatedByName: actor.name, updatedAt: now,
    mappingVersion: current.mappingVersion + 1,
  };
  await updateSourceRow(db, updated, actor, now);
  await cacheDelPrefix("field-reporting:");
  return updated;
}

export async function deactivateSource(
  db: Db, id: string, actor: { id: string; name: string },
): Promise<FieldReportSource> {
  const current = (await listSources(db)).find((source) => source.id === id);
  if (!current) throw Object.assign(new Error("Source not found"), { status: 404 });
  const now = new Date().toISOString();
  const updated: FieldReportSource = {
    ...current, active: false, updatedBy: actor.id, updatedByName: actor.name,
    updatedAt: now, mappingVersion: current.mappingVersion + 1,
  };
  await updateSourceRow(db, updated, actor, now);
  await cacheDelPrefix("field-reporting:");
  return updated;
}

export async function listSourcesWithCounts(db: Db): Promise<Array<FieldReportSource & { counts: Record<string, number> }>> {
  const [sources, counts] = await Promise.all([listSources(db), sourceDraftCounts(db)]);
  return sources.map((source) => ({ ...source, counts: counts.get(source.id) ?? {} }));
}

export async function sourceLookup(
  db: Db, provider: string, instanceKey: string, formId: string,
): Promise<{ source: FieldReportSource | null; paused: boolean }> {
  if (formId) {
    const found = await findSource(db, provider, instanceKey, formId);
    return found ? { source: found.active ? found : null, paused: !found.active } : { source: null, paused: false };
  }
  const rows = (await listSources(db)).filter((source) => source.provider === provider && source.instanceKey === instanceKey);
  if (rows.length !== 1) return { source: null, paused: rows.some((row) => !row.active) };
  return rows[0].active ? { source: rows[0], paused: false } : { source: null, paused: true };
}

export function mappingFields(source: FieldReportSource): SubmissionField[] {
  return parseMapping(source.mapping).map((row) => ({
    key: row.sourceKey, label: row.sourceLabel || row.sourceKey,
    type: row.sourceType || "text", value: "",
  }));
}

export async function sourceStaffId(db: Db, source: FieldReportSource, region: string): Promise<string> {
  const override = text(source.regionOwners[region]);
  if (override) {
    const member = await resolveFieldStaffRow(db, override).catch(() => null);
    return member ? text((member as any).id) : "";
  }
  const staff = await listFieldStaff(db).catch(() => []);
  const matching = (staff as any[]).filter((row) => text(row.region) === region);
  return matching.length === 1 ? text(matching[0].id) : "";
}

export async function resolveSourceAccountProvider(provider: string): Promise<string> {
  return text(getProviderManifest(provider)?.label) || provider;
}
