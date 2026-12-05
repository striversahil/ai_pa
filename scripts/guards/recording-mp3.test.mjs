// recording-mp3.test.mjs — Guard: every cloud call recording is MP3 (2026-12-05, mig 0210)
// and the Auto Dialer app requires every permission (1.2.8).
//
//   pure     → mp3Key swaps only the extension (same folder = same R2 lifecycle);
//              needsMp3 skips .mp3 / empty keys
//   store    → the swap is compare-and-set on the SOURCE key (a phone re-upload
//              mid-conversion is never overwritten) and a fresh upload clears a
//              previous conversion error
//   runner   → the 5-min workflow runs scripts/recording-mp3-runner.js serially;
//              ffmpeg probes the real audio and encodes libmp3lame
//   app      → PermissionGate wraps the whole app and lists every runtime permission
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const mp3 = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'device-calls', 'mp3.ts')));
const read = (...p) => readFileSync(join(...p), 'utf8');
const APP = join(REPO_ROOT, 'android', 'Auto-Dialer', 'app', 'src', 'main', 'java', 'com', 'miniautodialer', 'app');

describe('cloud recordings become MP3', () => {
  it('mp3Key replaces only the extension', () => {
    assert.equal(mp3.mp3Key('calls/2026-12/tc_1/dev-c5-0.amr'), 'calls/2026-12/tc_1/dev-c5-0.mp3');
    assert.equal(mp3.mp3Key('calls/2026-12/tc_1/dev-c5@ab12-0.m4a'), 'calls/2026-12/tc_1/dev-c5@ab12-0.mp3');
    assert.equal(mp3.mp3Key('calls/a.b/noext'), 'calls/a.b/noext.mp3');
  });
  it('needsMp3 skips MP3 and empty keys', () => {
    assert.equal(mp3.needsMp3('x/y.amr'), true);
    assert.equal(mp3.needsMp3('x/y.M4A'), true);
    assert.equal(mp3.needsMp3('x/y.mp3'), false);
    assert.equal(mp3.needsMp3('x/y.MP3'), false);
    assert.equal(mp3.needsMp3(''), false);
    assert.equal(mp3.needsMp3(null), false);
  });
  it('the row swap is compare-and-set on the source key', () => {
    const src = read(BACKEND_DIR, 'src', 'modules', 'device-calls', 'mp3.ts');
    assert.match(src, /WHERE id = \? AND recordingKey = \?/);
    assert.match(src, /if \(now !== sourceKey\) return 'stale'/);
  });
  it('a fresh phone upload clears a previous conversion error', () => {
    assert.match(read(BACKEND_DIR, 'src', 'modules', 'device-calls', 'store.ts'),
      /recordingMp3Error=CASE WHEN \? IS NOT NULL THEN '' ELSE recordingMp3Error END/);
  });
  it('runner endpoints are registered and secret-gated', () => {
    const routes = read(BACKEND_DIR, 'src', 'worker', 'routes', 'recording-mp3.ts');
    for (const p of ['mp3-pending', 'source', 'mp3', 'mp3-failed']) assert.ok(routes.includes(`/api/runner/recordings/${p}'`), p);
    assert.equal((routes.match(/if \(!requireSecret\(c\)\) return c\.text\('Unauthorized', 401\);/g) ?? []).length, 4);
    assert.match(read(BACKEND_DIR, 'src', 'worker.ts'), /registerRecordingMp3Routes\(app\);/);
  });
  it('the 5-min workflow converts serially with ffmpeg → libmp3lame', () => {
    const wf = read(REPO_ROOT, '.github', 'workflows', 'cron-every-5min.yml');
    assert.match(wf, /recording-mp3:[\s\S]*group: recording-mp3[\s\S]*node scripts\/recording-mp3-runner\.js/);
    const runner = read(REPO_ROOT, 'scripts', 'recording-mp3-runner.js');
    assert.match(runner, /'-codec:a', 'libmp3lame'/);
  });
});

describe('Auto Dialer requires every permission (1.2.8)', () => {
  const gate = read(APP, 'ui', 'PermissionGate.kt');
  it('the gate wraps the whole app', () => {
    assert.match(read(APP, 'ui', 'MainActivity.kt'), /PermissionGate \{ AppRoot\(intents\) \}/);
  });
  it('every runtime permission in the manifest is required', () => {
    for (const p of ['CALL_PHONE', 'READ_CALL_LOG', 'READ_PHONE_STATE', 'READ_CONTACTS', 'POST_NOTIFICATIONS']) {
      assert.ok(gate.includes(`Manifest.permission.${p}`), p);
    }
    assert.ok(gate.includes('RecordingImporter.audioPermission'));
  });
  it('asks again after every answer and sends a blocked agent to Settings', () => {
    assert.match(gate, /LaunchedEffect\(tick\)/);
    assert.match(gate, /shouldShowRequestPermissionRationale/);
    assert.match(gate, /ACTION_APPLICATION_DETAILS_SETTINGS/);
  });
});
