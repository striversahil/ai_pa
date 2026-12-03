// customer-schema-service.ts — Controller CRUD for per-client-type
// additional-information schemas, plus the drawer's union read.
//
// Split out of service.ts (400-line rule). The type vocabulary + stored rows
// live in type-bases.ts; validation/normalization is pure in customer-schema.ts.
import {
  normalizeCustomerTypes, normalizeTypeSchema, sectionsForTypes, type CustomerTypeSchema,
} from './customer-schema';
import { cleanText } from './parse';
import { countCustomersWithType, deleteCustomerTypeSchemaRow, insertAudit, upsertCustomerTypeSchemaRow } from './store';
import { getAllowedTypeBases, listTypeSchemas } from './type-bases';
import { invalidateMasterDataCache, MasterDataError, type Actor } from './service';

/** Every authored schema, one per client type (empty when none yet). */
export async function getCustomerTypeSchemas(): Promise<CustomerTypeSchema[]> {
  return listTypeSchemas();
}

/** Drawer schema for a customer's types: the UNION, in the customer's own
 * type order. Unknown/no-schema types simply contribute nothing. */
export async function getCustomerExtraSchema(typeKeys: unknown): Promise<{
  types: string[];
  sections: ReturnType<typeof sectionsForTypes>;
}> {
  const types = normalizeCustomerTypes(typeKeys);
  const schemas = await getCustomerTypeSchemas();
  const known = new Set(schemas.map((s) => s.typeKey.toLowerCase()));
  return {
    types: types.filter((t) => known.has(t.toLowerCase())),
    sections: sectionsForTypes(schemas, types),
  };
}

/** Controller save for ONE client type. The type must exist in the allowed
 * base vocabulary; the schema itself is fully validated (keys, kinds, options,
 * min/max, rows subfields) before it lands. */
export async function saveCustomerTypeSchema(
  typeKeyParam: string,
  body: any,
  actor: Actor,
): Promise<CustomerTypeSchema> {
  const requested = cleanText(typeKeyParam, 80);
  if (!requested) throw new MasterDataError('client type is required', 400);
  const allowed = await getAllowedTypeBases();
  const hit = allowed.find((a) => a.base.toLowerCase() === requested.toLowerCase());
  if (!hit) {
    throw new MasterDataError('unknown client type ' + requested + ' — add it in the Controller first', 400);
  }
  const parsed = normalizeTypeSchema({
    typeKey: hit.base,
    label: cleanText(body?.label, 80) || hit.base,
    sections: body?.sections,
  });
  if (!parsed.schema) {
    throw new MasterDataError(parsed.errors.join(' · ') || 'invalid schema', 400);
  }
  await upsertCustomerTypeSchemaRow(
    parsed.schema.typeKey,
    parsed.schema.label,
    JSON.stringify(parsed.schema.sections),
    actor.id,
  );
  await insertAudit({
    actorId: actor.id, actorName: actor.name, action: 'customer-schema', entityId: parsed.schema.typeKey,
    detail: {
      sections: parsed.schema.sections.length,
      fields: parsed.schema.sections.reduce((n, s) => n + s.fields.length, 0),
    },
  });
  await invalidateMasterDataCache();
  return parsed.schema;
}

/** Controller delete — refused (409) while any live customer carries the type,
 * because their recorded answers would become invisible. */
export async function deleteCustomerTypeSchema(typeKeyParam: string, actor: Actor): Promise<{ typeKey: string }> {
  const requested = cleanText(typeKeyParam, 80);
  if (!requested) throw new MasterDataError('client type is required', 400);
  const schemas = await getCustomerTypeSchemas();
  const hit = schemas.find((s) => s.typeKey.toLowerCase() === requested.toLowerCase());
  if (!hit) throw new MasterDataError('schema not found', 404);
  const inUse = await countCustomersWithType(hit.typeKey);
  if (inUse > 0) {
    throw new MasterDataError(
      String(inUse) + ' client(s) are still of type ' + hit.typeKey + ' — their recorded information needs this schema',
      409,
    );
  }
  await deleteCustomerTypeSchemaRow(hit.typeKey);
  await insertAudit({
    actorId: actor.id, actorName: actor.name, action: 'customer-schema', entityId: hit.typeKey,
    detail: { deleted: true },
  });
  await invalidateMasterDataCache();
  return { typeKey: hit.typeKey };
}
