// locations.ts — warehouses / stores / scrap yards. A location is never
// deleted while balances reference it; deactivate instead.
import { newId, rows, runBatch } from './db';
import { invalidateStock } from './cache';
import type { StockLocationRow, StockLocationSummary } from './types';

export const LOCATION_KINDS = ['warehouse', 'store', 'transit', 'scrap'] as const;

const str = (v: unknown): string => (v == null ? '' : String(v).trim());
const slug = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

export function locationKind(value: unknown): string {
  const k = str(value).toLowerCase() || 'warehouse';
  if (!(LOCATION_KINDS as readonly string[]).includes(k)) throw new Error(`kind must be one of ${LOCATION_KINDS.join(', ')}`);
  return k;
}

export async function listLocations(): Promise<StockLocationSummary[]> {
  const list = await rows<any>(
    'SELECT l.id, l.name, l.code, l.kind, l.notes, l.active, ' +
      'COALESCE(SUM(CASE WHEN b.qty <> 0 THEN 1 ELSE 0 END), 0) AS skus, ' +
      'COALESCE(SUM(b.qty), 0) AS units, ' +
      'COALESCE(SUM(b.qty * i.avgCost), 0) AS value ' +
    'FROM StockLocation l LEFT JOIN StockBalance b ON b.locationId = l.id ' +
    'LEFT JOIN StockItem i ON i.id = b.itemId ' +
    'GROUP BY l.id ORDER BY l.name',
  );
  return list.map((r) => ({
    id: str(r.id), name: str(r.name), code: str(r.code), kind: str(r.kind) || 'warehouse',
    notes: str(r.notes), active: Number(r.active ?? 1) !== 0,
    skus: Number(r.skus ?? 0), units: Number(r.units ?? 0), value: Number(r.value ?? 0),
  }));
}

export async function createLocation(input: any): Promise<StockLocationRow> {
  const name = str(input?.name).toUpperCase();
  if (!name) throw new Error('name is required');
  if (name.length > 40) throw new Error('name is too long');
  const code = (str(input?.code) || slug(name)).toUpperCase().slice(0, 12) || 'LOC';
  const kind = locationKind(input?.kind);
  const clash = await rows<any>('SELECT id FROM StockLocation WHERE name = ? OR code = ?', name, code);
  if (clash.length) throw new Error('a location with this name or code already exists');
  const id = newId('loc');
  const iso = new Date().toISOString();
  await runBatch([{
    sql: 'INSERT INTO StockLocation (id, name, code, kind, notes, active, createdAt) VALUES (?,?,?,?,?,?,?)',
    params: [id, name, code, kind, str(input?.notes).slice(0, 300), input?.active === false ? 0 : 1, iso],
  }]);
  await invalidateStock();
  return { id, name, code, kind, notes: str(input?.notes), active: input?.active !== false };
}

export async function updateLocation(id: string, input: any): Promise<void> {
  const found = await rows<any>('SELECT * FROM StockLocation WHERE id = ?', String(id));
  if (!found.length) throw new Error('location not found');
  const patch: Record<string, unknown> = {};
  if (input?.name !== undefined) {
    const name = str(input.name).toUpperCase();
    if (!name) throw new Error('name is required');
    const clash = await rows<any>('SELECT id FROM StockLocation WHERE name = ? AND id <> ?', name, String(id));
    if (clash.length) throw new Error('a location with this name already exists');
    patch.name = name;
  }
  if (input?.code !== undefined) patch.code = (str(input.code) || slug(String(input?.name ?? found[0].name))).toUpperCase().slice(0, 12);
  if (input?.kind !== undefined) patch.kind = locationKind(input.kind);
  if (input?.notes !== undefined) patch.notes = str(input.notes).slice(0, 300);
  if (input?.active !== undefined) patch.active = input.active !== false ? 1 : 0;
  if (!Object.keys(patch).length) return;
  const keys = Object.keys(patch);
  await runBatch([{
    sql: `UPDATE StockLocation SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    params: [...keys.map((k) => patch[k]), String(id)],
  }]);
  await invalidateStock();
}

/** Refuse to deactivate the last active location (movements need a default). */
export async function assertLocationUsable(id: string): Promise<void> {
  const r = await rows<any>('SELECT COUNT(*) AS n FROM StockLocation WHERE active = 1');
  if (Number(r[0]?.n ?? 0) <= 1) throw new Error('at least one active location is required');
  const own = await rows<any>('SELECT active FROM StockLocation WHERE id = ?', String(id));
  if (!own.length) throw new Error('location not found');
}
