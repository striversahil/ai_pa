// store.ts — CRUD for hlp_integration_instance. SQL only (raw-SQL table).
//
// An instance IS a named account: (provider, instanceKey) is the address, and
// `label` is the operator's name for it. There is no default account — a call
// either names its account or resolves the provider's single enabled one.
//
// Writes bump the `integrations` cache revision; readers key their cached
// lookups on cacheRevs(['integrations']) so a console edit is visible to the
// very next call() without a deploy.

import { bumpRev } from '../../../shared/cache';
import { IntegrationError, type InstanceRow, type SqlDb } from './types';

const SELECT_ALL = 'SELECT * FROM hlp_integration_instance';

function rows<T>(result: { results?: T[] } | T[] | null): T[] {
  if (!result) return [];
  return Array.isArray(result) ? result : (result.results ?? []);
}

export function newInstanceId(): string {
  return 'ii_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function listInstances(db: SqlDb): Promise<InstanceRow[]> {
  return rows<InstanceRow>(
    (await db.prepare(`${SELECT_ALL} ORDER BY provider ASC, label ASC`).all()) as never,
  );
}

export async function getInstance(db: SqlDb, id: string): Promise<InstanceRow | null> {
  return (await db.prepare(`${SELECT_ALL} WHERE "id" = ?`).bind(id).first()) as InstanceRow | null;
}

export async function getByKey(
  db: SqlDb,
  provider: string,
  instanceKey: string,
): Promise<InstanceRow | null> {
  return (await db
    .prepare(`${SELECT_ALL} WHERE "provider" = ? AND "instanceKey" = ?`)
    .bind(provider, instanceKey)
    .first()) as InstanceRow | null;
}

/** Every account of a provider (enabled or not), newest last. */
export async function listByProvider(db: SqlDb, provider: string): Promise<InstanceRow[]> {
  return rows<InstanceRow>(
    (await db
      .prepare(`${SELECT_ALL} WHERE "provider" = ? ORDER BY "label" ASC`)
      .bind(provider)
      .all()) as never,
  );
}

/** A name is unique per provider (case-insensitive) — it is what the operator
 *  and the Activity filter call this account. */
export async function labelTaken(
  db: SqlDb,
  provider: string,
  label: string,
  exceptId = '',
): Promise<boolean> {
  const hit = (await db
    .prepare(
      `${SELECT_ALL} WHERE "provider" = ? AND LOWER(TRIM("label")) = LOWER(?) AND "id" != ?`,
    )
    .bind(provider, label.trim(), exceptId)
    .first()) as InstanceRow | null;
  return !!hit;
}

export interface InstanceWrite {
  provider: string;
  instanceKey: string;
  label: string;
  enabled: boolean;
  deliveryMode: string;
  baseUrl: string;
  encryptedSecrets: string;
  configJson: string;
}

/** Insert or update the (provider, instanceKey) row. Returns its id. */
export async function upsertInstance(
  db: SqlDb,
  write: InstanceWrite,
  existing: InstanceRow | null,
): Promise<string> {
  const at = nowIso();
  if (existing) {
    const result: any = await db
      .prepare(
        'UPDATE hlp_integration_instance SET "label" = ?, "enabled" = ?, ' +
          '"deliveryMode" = ?, "baseUrl" = ?, "encryptedSecrets" = ?, "configJson" = ?, "updatedAt" = ? ' +
          'WHERE "id" = ? AND (provider <> \'ap_flow\' OR (configJson = ? AND encryptedSecrets = ?))',
      )
      .bind(
        write.label, write.enabled ? 1 : 0,
        write.deliveryMode, write.baseUrl, write.encryptedSecrets, write.configJson, at,
        existing.id, existing.configJson, existing.encryptedSecrets,
      )
      .run();
    if (result?.meta?.changes === 0) throw new IntegrationError(write.provider, 'Account changed. Refresh and retry.', 409);
    await bumpRev('integrations').catch(() => undefined);
    return existing.id;
  }
  const id = newInstanceId();
  await db
    .prepare(
      'INSERT INTO hlp_integration_instance ' +
        '("id","provider","instanceKey","label","enabled","deliveryMode","baseUrl","encryptedSecrets","configJson","createdAt","updatedAt") ' +
        'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    )
    .bind(
      id, write.provider, write.instanceKey, write.label,
      write.enabled ? 1 : 0, write.deliveryMode,
      write.baseUrl, write.encryptedSecrets, write.configJson, at, at,
    )
    .run();
  await bumpRev('integrations').catch(() => undefined);
  return id;
}

/** Merge one provider-owned cursor into an instance's config (no secret change). */
export async function updateInstanceConfig(
  db: SqlDb,
  id: string,
  config: Record<string, unknown>,
): Promise<void> {
  await db
    .prepare('UPDATE hlp_integration_instance SET "configJson" = ?, "updatedAt" = ? WHERE "id" = ?')
    .bind(JSON.stringify(config), nowIso(), id)
    .run();
  await bumpRev('integrations').catch(() => undefined);
}

export async function deleteInstance(db: SqlDb, id: string): Promise<boolean> {
  const result: any = await db.prepare(`DELETE FROM hlp_integration_instance WHERE id = ? AND
    (provider <> 'ap_flow' OR (json_extract(configJson,'$.subscriptionId') IS NULL AND
      COALESCE(json_extract(configJson,'$.busyUntil'),0) < ?))`).bind(id, Date.now()).run();
  if (!result?.meta?.changes) return false;
  await bumpRev('integrations').catch(() => undefined);
  return true;
}
