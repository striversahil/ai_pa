#!/usr/bin/env node
/**
 * recording-mp3-runner.js — every call recording in the cloud becomes MP3
 * (founder request 2026-12-05, mig 0210).
 *
 * Phones upload their recorder's own format (AMR/AWB, M4A, 3GP, OGG, ...),
 * several of which browsers cannot play. Each 5-min tick (cron-every-5min.yml)
 * this runner asks the Worker for recordings that are not MP3 yet (newest
 * first), converts them with ffmpeg (it probes the real audio, not the file
 * name — some phones' AWB files were stored under .m4a) and hands the MP3 back;
 * the Worker swaps the row to the .mp3 key only if the source is unchanged.
 * A file ffmpeg cannot read is reported once and never retried.
 *
 * Env: WORKER_URL, SHARED_SECRET (same as every runner). No AI.
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WORKER_URL = process.env.WORKER_URL;
const SHARED_SECRET = process.env.SHARED_SECRET;
const BATCH = 40;
const BUDGET_MS = 4 * 60_000; // the next tick picks up the rest

function auth(extra = {}) {
  return { Authorization: `Bearer ${SHARED_SECRET}`, ...extra };
}

function q(job) {
  return `callId=${encodeURIComponent(job.callId)}&key=${encodeURIComponent(job.key)}`;
}

async function call(pathname, init = {}) {
  const res = await fetch(`${WORKER_URL}${pathname}`, { ...init, signal: AbortSignal.timeout(90_000) });
  return res;
}

function ensureFfmpeg() {
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0) return;
  console.log('installing ffmpeg …');
  execFileSync('sudo', ['apt-get', 'update', '-qq'], { stdio: 'inherit' });
  execFileSync('sudo', ['apt-get', 'install', '-y', '-qq', 'ffmpeg'], { stdio: 'inherit' });
}

/** Mono 64 kbit/s MP3: plenty for phone-line speech, ~0.5 MB a minute. */
function toMp3(input, output) {
  const r = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
    '-vn', '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '64k', output,
  ], { encoding: 'utf8', timeout: 120_000 });
  if (r.status !== 0) throw Object.assign(new Error((r.stderr || r.error?.message || 'ffmpeg failed').trim().slice(-300)), { unreadable: true });
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw Object.assign(new Error('ffmpeg produced no audio'), { unreadable: true });
}

async function convert(job, dir) {
  const src = await call(`/api/runner/recordings/source?${q(job)}`, { headers: auth() });
  if (src.status === 409) return 'stale';
  if (src.status === 404) {
    await report(job, 'original object missing in storage');
    return 'failed';
  }
  if (!src.ok) throw new Error(`source HTTP ${src.status}`);
  const input = path.join(dir, 'in.bin');
  const output = path.join(dir, 'out.mp3');
  fs.writeFileSync(input, Buffer.from(await src.arrayBuffer()));
  try {
    toMp3(input, output);
  } catch (e) {
    if (!e.unreadable) throw e;
    await report(job, e.message);
    return 'failed';
  }
  const put = await call(`/api/runner/recordings/mp3?${q(job)}`, {
    method: 'PUT', headers: auth({ 'Content-Type': 'audio/mpeg' }), body: fs.readFileSync(output),
  });
  if (put.status === 409) return 'stale';
  if (!put.ok) throw new Error(`store HTTP ${put.status} ${await put.text().catch(() => '')}`);
  return 'stored';
}

async function report(job, error) {
  await call('/api/runner/recordings/mp3-failed', {
    method: 'POST', headers: auth({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ callId: job.callId, key: job.key, error }),
  }).catch(() => null);
}

async function main() {
  if (!WORKER_URL || !SHARED_SECRET) {
    console.error('Missing required env vars: WORKER_URL, SHARED_SECRET');
    process.exit(1);
  }
  const started = Date.now();
  const res = await call(`/api/runner/recordings/mp3-pending?limit=${BATCH}`, { headers: auth() });
  if (!res.ok) throw new Error(`pending HTTP ${res.status}`);
  const { jobs = [] } = await res.json();
  if (jobs.length === 0) { console.log('recording-mp3: nothing to convert'); return; }
  ensureFfmpeg();
  const tally = { stored: 0, stale: 0, failed: 0, error: 0 };
  for (const job of jobs) {
    if (Date.now() - started > BUDGET_MS) break;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-'));
    try {
      tally[await convert(job, dir)]++;
    } catch (e) {
      tally.error++; // network/Worker hiccup: the next tick retries this one
      console.warn(`recording-mp3: ${job.callId}: ${e.message}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`recording-mp3: ${JSON.stringify(tally)} of ${jobs.length}`);
}

main().catch((e) => {
  console.error(`recording-mp3 failed: ${e.message}`);
  process.exit(1);
});
