// bootstrap.ts — everything the phone needs to work through a visit offline.
//
// Posted-city client index + per-client-type form sections + active/recent
// sessions. The phone stores this in IndexedDB and falls back to it when the
// network disappears; the server still re-validates every queued write.
import { getAllowedTypeBases, listTypeSchemas } from '../master-data/type-bases';
import { sectionsForTypes } from '../master-data/customer-schema';
import { listCustomerChoicesForCity } from '../field-reporting/customers';
import { allowedDistrictStops, memberRegions } from './district-detect';
import { getFieldLocation } from './location';
import {
  getActiveVisitSession, listVisitSessionsForMember,
} from './sessions';

type Db = any;

export interface FieldSchemaSection {
  key: string;
  title: string;
  fields: Array<{ key: string; label: string; type: string; options: unknown[]; required: boolean }>;
}

export function schemaSections(schemas: any[], clientType: string): FieldSchemaSection[] {
  return sectionsForTypes(schemas, [clientType]).map((s: any) => ({
    key: String(s.key ?? ''),
    title: String(s.title ?? ''),
    fields: (s.fields ?? []).map((f: any) => ({
      key: String(f.key ?? ''),
      label: String(f.label || f.key || ''),
      type: String(f.type ?? 'text'),
      options: Array.isArray(f.options) ? f.options : [],
      required: !!f.required,
    })),
  }));
}

export async function fieldMePayload(db: Db, member: any, device: any, posting: any) {
  const [bases, stops] = await Promise.all([
    getAllowedTypeBases().catch(() => []) as Promise<Array<{ base: string }>>,
    allowedDistrictStops(db, member).catch(() => []),
  ]);
  return {
    device: { id: String(device.id), label: device.label ?? null },
    member: { id: String(member.id), name: member.name ?? '' },
    posting,
    regions: memberRegions(member),
    districts: stops,
    clientTypes: bases.map((b) => String(b.base)),
    today: new Date().toISOString().slice(0, 10),
  };
}

export async function buildFieldBootstrap(db: Db, member: any, device: any, posting: any) {
  const me = await fieldMePayload(db, member, device, posting);
  const [clients, schemas, active, sessions, location] = await Promise.all([
    // Legacy fallback for an existing posting; new phones fetch by detected district.
    posting?.city ? listCustomerChoicesForCity(String(posting.city)) : Promise.resolve([]),
    listTypeSchemas().catch(() => [] as any[]),
    getActiveVisitSession(db, String(member.id)).catch(() => null),
    listVisitSessionsForMember(db, String(member.id), 20).catch(() => []),
    getFieldLocation(db, String(member.id)).catch(() => null),
  ]);
  const byType: Record<string, FieldSchemaSection[]> = {};
  for (const type of me.clientTypes) byType[type] = schemaSections(schemas as any[], type);
  return {
    me,
    clients,
    schemas: byType,
    active,
    sessions,
    location,
    generatedAt: new Date().toISOString(),
  };
}
