#!/usr/bin/env node
// backfill-apflow-attribution.mjs — refresh campaign attribution snapshots for
// existing ap_flow digital leads via the Worker runner endpoint.
//
//   WORKER_URL=https://... SHARED_SECRET=... node scripts/backfill-apflow-attribution.mjs
//
// Production promotion/backfill is human-only; this script is safe for staging
// verification (it only calls the authenticated runner endpoint).
const base = String(process.env.WORKER_URL || '').replace(/\/+$/, '');
const secret = String(process.env.SHARED_SECRET || '');
if (!base || !secret) {
  console.error('Set WORKER_URL and SHARED_SECRET.');
  process.exit(1);
}
const res = await fetch(`${base}/api/runner/apflow-attribution-backfill`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
  body: '{}',
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error('Backfill failed:', res.status, body);
  process.exit(1);
}
console.log(JSON.stringify(body));
