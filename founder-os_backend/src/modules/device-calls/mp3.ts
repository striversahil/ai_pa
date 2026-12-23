// ── Cloud recordings are MP3 (2026-12-05, mig 0210) ─────────────────────────
// Phones upload their recorder's own format (AMR/AWB, M4A, 3GP, ...). The 5-min
// GitHub runner (scripts/recording-mp3-runner.js) converts each non-MP3 object
// with ffmpeg; this module hands it the work and swaps the row to the MP3 key.
// The swap is compare-and-set on the source key, so a phone re-upload that lands
// mid-conversion is never overwritten by an MP3 of the older audio.

type Db = D1Database;
/** The slice of the R2 binding this module uses (structural, like dialer/reset.ts). */
type Bucket = {
  put(key: string, value: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
};

/** Max conversions handed to one runner tick. */
export const MP3_BATCH_MAX = 40;

/** Pure: storage key with its extension replaced by .mp3 (same folder = same R2 lifecycle). */
export function mp3Key(key: string): string {
  const k = String(key ?? '');
  const slash = k.lastIndexOf('/');
  const dot = k.lastIndexOf('.');
  return (dot > slash ? k.slice(0, dot) : k) + '.mp3';
}

/** Pure: does this stored key still need converting? */
export function needsMp3(key: string | null | undefined): boolean {
  const k = String(key ?? '').trim();
  return k !== '' && !k.toLowerCase().endsWith('.mp3');
}

export interface Mp3Job { callId: string; key: string; bytes: number }

/** Newest first: today's calls are the ones people are about to play. */
export async function pendingMp3(db: Db, limit: number): Promise<Mp3Job[]> {
  const n = Math.max(1, Math.min(Number(limit) || 20, MP3_BATCH_MAX));
  const res: any = await db.prepare(
    `SELECT id, recordingKey, recordingBytes FROM DeviceCall
      WHERE recordingState = 'uploaded' AND recordingKey <> '' AND recordingMp3Error = ''
        AND substr(lower(recordingKey), -4) <> '.mp3'
      ORDER BY attemptAt DESC LIMIT ?`,
  ).bind(n).all();
  return ((res?.results ?? []) as any[]).map((r) => ({
    callId: String(r.id), key: String(r.recordingKey), bytes: Number(r.recordingBytes ?? 0),
  }));
}

/** The row's current key — the runner's source must still be it. */
export async function currentKey(db: Db, callId: string): Promise<string | null> {
  const row: any = await db.prepare('SELECT recordingKey FROM DeviceCall WHERE id = ? LIMIT 1').bind(callId).first();
  return row ? String(row.recordingKey ?? '') : null;
}

export type StoreMp3Result = 'stored' | 'stale' | 'missing';

/**
 * Write the MP3 next to the original, point the row at it, then delete the
 * original. Nothing changes when the row moved on (`stale`) or is gone.
 */
export async function storeMp3(
  db: Db, bucket: Bucket, callId: string, sourceKey: string, mp3: ArrayBuffer,
): Promise<StoreMp3Result> {
  const now = await currentKey(db, callId);
  if (now === null) return 'missing';
  if (now !== sourceKey) return 'stale';
  const key = mp3Key(sourceKey);
  await bucket.put(key, mp3, {
    httpMetadata: { contentType: 'audio/mpeg' },
    customMetadata: { callId, convertedFrom: sourceKey.split('.').pop() ?? '' },
  });
  const { meta } = await db.prepare(
    `UPDATE DeviceCall SET recordingKey = ?, recordingBytes = ?, recordingMp3Error = '', updatedAt = ?
      WHERE id = ? AND recordingKey = ?`,
  ).bind(key, mp3.byteLength, new Date().toISOString(), callId, sourceKey).run();
  if (!meta?.changes) {
    await bucket.delete(key).catch(() => null); // lost the race: never leave an orphan
    return 'stale';
  }
  if (key !== sourceKey) await bucket.delete(sourceKey).catch(() => null);
  return 'stored';
}

/** ffmpeg could not read it: stop retrying; the original stays downloadable. */
export async function markMp3Failed(db: Db, callId: string, sourceKey: string, error: string): Promise<void> {
  await db.prepare(
    `UPDATE DeviceCall SET recordingMp3Error = ?, updatedAt = ? WHERE id = ? AND recordingKey = ?`,
  ).bind(String(error || 'conversion failed').slice(0, 300), new Date().toISOString(), callId, sourceKey).run();
}
