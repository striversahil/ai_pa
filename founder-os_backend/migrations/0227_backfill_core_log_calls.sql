-- 0227 — backfill call events into core_log from DeviceCall.
--
-- The dialer only starts emitting call.logged / call.dispositioned on 2026-12-13
-- (when the audit wiring shipped); every earlier call exists only in DeviceCall.
-- This copies the full history in ONCE, idempotently: eventId = 'call:'||id and
-- the partial unique index (ux_core_log_eventId) + the NOT EXISTS make a re-run a
-- no-op, so the migration is safe to apply twice.
--
-- "Connected" mirrors the ONE report rule (dialer/report.ts#reached): a real
-- disposition's own `connected` flag wins, else the raw call-log status is
-- CONNECTED. It is stored in `toValue` ('connected' | 'not_connected') so
-- "connected calls in a day" is a plain WHERE count, not a per-read derivation.
--
-- source='LEGACY' is honest: these rows are reconstructed, not emitted live. No
-- DeviceCall row is modified and no actor is invented (actorId = telecallerId).

INSERT OR IGNORE INTO core_log (
  id, domain, entityType, entityId, refId, refLabel, action, actorId, actorName,
  note, fromValue, toValue, qty, day, changesJson, createdAt,
  eventId, eventType, actorType, source, correlationId, causationId, schemaVersion
)
SELECT
  lower(hex(randomblob(16))),
  'call', 'call', d.id,
  NULLIF(d.customerId, ''),
  COALESCE(d.numberE164, ''),
  CASE WHEN d.disposition <> '' AND d.disposition <> 'NOT_DISPOSED' THEN 'dispositioned' ELSE 'logged' END,
  COALESCE(d.telecallerId, ''), '',
  NULLIF(d.disposition, ''),
  NULL,
  CASE
    WHEN d.disposition <> '' AND d.disposition <> 'NOT_DISPOSED' THEN
      CASE WHEN EXISTS (
        SELECT 1 FROM json_each(COALESCE(
          (SELECT json_extract(value, '$.dispositions') FROM Setting
            WHERE key = 'dialer:config' AND json_valid(value)), '[]')) je
        WHERE json_extract(je.value, '$.key') = d.disposition
          AND json_extract(je.value, '$.connected') = 1
      ) THEN 'connected' ELSE 'not_connected' END
    ELSE CASE WHEN d.status = 'CONNECTED' THEN 'connected' ELSE 'not_connected' END
  END,
  d.durationSec,
  COALESCE(d.day, ''),
  json_object(
    'number', COALESCE(d.numberE164, ''),
    'disposition', COALESCE(d.disposition, ''),
    'telecallerId', COALESCE(d.telecallerId, ''),
    'origin', COALESCE(d.origin, '')
  ),
  COALESCE(NULLIF(d.attemptAt, ''), d.createdAt, CURRENT_TIMESTAMP),
  'call:' || d.id,
  CASE WHEN d.disposition <> '' AND d.disposition <> 'NOT_DISPOSED' THEN 'call.dispositioned' ELSE 'call.logged' END,
  'USER', 'LEGACY',
  COALESCE(NULLIF(d.customerId, ''), d.id),
  NULL, 1
FROM DeviceCall d
WHERE NOT EXISTS (SELECT 1 FROM core_log cl WHERE cl.eventId = 'call:' || d.id);