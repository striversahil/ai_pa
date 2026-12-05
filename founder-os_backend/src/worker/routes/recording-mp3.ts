// ── Runner API: convert every cloud call recording to MP3 (mig 0210) ────────
//   GET  /api/runner/recordings/mp3-pending?limit=   → { jobs: [{callId,key,bytes}] }
//   GET  /api/runner/recordings/source?callId=&key=  → the original audio bytes
//   PUT  /api/runner/recordings/mp3?callId=&key=     ← MP3 bytes (audio/mpeg)
//   POST /api/runner/recordings/mp3-failed           { callId, key, error }
// Bearer SHARED_SECRET only (scripts/recording-mp3-runner.js, 5-min workflow).
// Query params, not path segments: call ids carry '|'/'@' and keys carry '/'.
import type { Hono } from 'hono';
import { requireSecret, type Bindings } from '../context';
import { readBody } from '../http';
import { currentKey, markMp3Failed, pendingMp3, storeMp3 } from '../../modules/device-calls/mp3';
import { MAX_RECORDING_BYTES } from '../../modules/device-calls/types';

function args(c: any): { callId: string; key: string } {
  return { callId: String(c.req.query('callId') ?? '').slice(0, 200), key: String(c.req.query('key') ?? '').slice(0, 300) };
}

export function registerRecordingMp3Routes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/runner/recordings/mp3-pending', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    if (!c.env.CALL_RECORDINGS) return c.json({ jobs: [] });
    return c.json({ jobs: await pendingMp3(c.env.DB, Number(c.req.query('limit') ?? 20)) });
  });

  app.get('/api/runner/recordings/source', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    if (!c.env.CALL_RECORDINGS) return c.json({ error: 'recording storage is not configured' }, 501);
    const { callId, key } = args(c);
    if ((await currentKey(c.env.DB, callId)) !== key) return c.json({ error: 'stale' }, 409);
    const obj = await c.env.CALL_RECORDINGS.get(key);
    if (!obj) return c.json({ error: 'object missing' }, 404);
    return c.body(obj.body, 200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(obj.size) });
  });

  app.put('/api/runner/recordings/mp3', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    if (!c.env.CALL_RECORDINGS) return c.json({ error: 'recording storage is not configured' }, 501);
    const { callId, key } = args(c);
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength === 0) return c.json({ error: 'empty body' }, 400);
    if (bytes.byteLength > MAX_RECORDING_BYTES) return c.json({ error: 'recording too large' }, 413);
    const result = await storeMp3(c.env.DB, c.env.CALL_RECORDINGS, callId, key, bytes);
    return c.json({ result }, result === 'stored' ? 200 : 409);
  });

  app.post('/api/runner/recordings/mp3-failed', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    await markMp3Failed(c.env.DB, String(body?.callId ?? ''), String(body?.key ?? ''), String(body?.error ?? ''));
    return c.json({ ok: true });
  });
}
