// The subscription belongs to one named gateway instance. A short provisioning
// lease serializes remote mutations, including two first-time setup requests.
import { bumpRev } from '../../shared/cache';
import { subscriptionAudit } from '../integrations/gateway/audit';
import { getByKey, listByProvider } from '../integrations/gateway/store';
import { apflowError } from '../integrations/gateway/adapters/ap-flow';
import { decryptSecrets, encryptSecrets, vaultKey } from '../integrations/gateway/vault';
import type { InstanceRow, SqlDb } from '../integrations/gateway/types';

export async function webhookAccount(db: SqlDb, env: Record<string, unknown>, key?: string) {
  const row = key ? await getByKey(db, 'ap_flow', key) :
    (await listByProvider(db, 'ap_flow')).find(r => JSON.parse(r.configJson).legacy);
  if (!row) return key ? null : { secret: String(env.AP_FLOW_WEBHOOK_SECRET || ''), source: 'ap_flow', key: 'default' };
  const cfg = JSON.parse(row.configJson);
  if (!row.enabled || !cfg.subscriptionId) return null;
  const secrets = await decryptSecrets(row.encryptedSecrets, vaultKey(env));
  return {
    secret: secrets.signingSecret, key: row.instanceKey,
    source: cfg.legacy || row.instanceKey === 'default' ? 'ap_flow' : `ap_flow:${row.instanceKey}`,
  };
}

export async function lockSubscription(db: SqlDb, row: InstanceRow) {
  const config = JSON.parse(row.configJson);
  const now = Date.now();
  if (config.busyUntil > now) apflowError('Webhook setup in progress. Refresh in a moment.');
  const busyUntil = now + 180000;
  const locked = JSON.stringify({ ...config, busyUntil });
  const result: any = await db.prepare(`UPDATE hlp_integration_instance SET configJson = ?
    WHERE id = ? AND configJson = ? AND encryptedSecrets = ? AND enabled = 1
    AND NOT EXISTS (SELECT 1 FROM hlp_integration_instance WHERE provider = 'ap_flow' AND id <> ?
      AND (json_extract(configJson,'$.subscriptionId') IS NOT NULL OR json_extract(configJson,'$.busyUntil') > ?))`)
    .bind(locked, row.id, row.configJson, row.encryptedSecrets, row.id, now).run();
  if (!result.meta?.changes) apflowError('Another account manages Global Inbox or the connection changed. Refresh and retry.');
  let current = locked;
  delete config.busyUntil;
  let cipher = row.encryptedSecrets;
  return async (next = config, secrets?: Record<string, string>, env?: Record<string, unknown>, actorId = '') => {
    // A credential checkpoint leaves the lease in place until remote testing finishes.
    const json = JSON.stringify(secrets ? { ...next, busyUntil } : next);
    const nextCipher = secrets ? await encryptSecrets(secrets, vaultKey(env)) : cipher;
    const update = db.prepare(`UPDATE hlp_integration_instance SET configJson = ?, encryptedSecrets = ?, updatedAt = ?
      WHERE id = ? AND configJson = ?`).bind(json, nextCipher, new Date().toISOString(), row.id, current);
    const saved: any = secrets ? await subscriptionAudit(db, update, row.id, actorId, !!config.subscriptionId) : await update.run();
    if (!saved.meta?.changes) apflowError('Webhook setup changed concurrently. Refresh before retrying.');
    current = json;
    cipher = nextCipher;
    Object.assign(config, next);
    await bumpRev('integrations').catch(() => undefined);
  };
}
