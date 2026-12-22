// release-pipeline.test.mjs — versioned client updates + Actions release flow.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const root = (...p) => join(REPO_ROOT, ...p);
const read = (p) => readFileSync(root(...p.split('/')), 'utf8');
const exists = (p) => existsSync(root(...p.split('/')));

const postbuild = read('founder-os_frontend/scripts/postbuild.mjs');
const proxy = read('founder-os_frontend/functions/api/[[path]].ts');
const headers = read('founder-os_frontend/public/_headers');
const appVersion = read('founder-os_frontend/src/api/app-version.ts');
const updater = read('founder-os_frontend/src/lib/app-update.ts');
const banner = read('founder-os_frontend/src/components/AppUpdateBanner.tsx');
const pwa = read('founder-os_frontend/src/components/PwaRegister.tsx');
const liveHook = read('founder-os_frontend/src/hooks/useLiveData.ts');
const boundary = read('founder-os_frontend/src/components/ErrorBoundary.tsx');
const workerCtx = read('founder-os_backend/src/worker/context.ts');
const live = read('founder-os_backend/src/live.ts');
const appUpdateRoute = read('founder-os_backend/src/worker/routes/app-update.ts');
const release = read('.github/workflows/release.yml');
const refresh = read('.github/workflows/refresh-staging-db.yml');
const rollbackWf = read('.github/workflows/rollback.yml');
const guardsWf = read('.github/workflows/guards.yml');
const applyMigrations = read('scripts/apply-migrations.mjs');
const stagingClone = read('scripts/staging-clone.mjs');
const verifyRelease = read('scripts/verify-release.mjs');
const rollback = read('scripts/rollback-release.mjs');
const wrangler = read('founder-os_backend/wrangler.toml');

describe('build identity + version endpoint', () => {
  it('prebuild/postbuild/client share one build id and emit version.json', () => {
    assert.ok(exists('founder-os_frontend/scripts/build-meta.mjs'));
    assert.match(read('founder-os_frontend/scripts/prebuild.mjs'), /createBuildMeta/);
    assert.match(postbuild, /versionInfo/);
    assert.match(postbuild, /out\/version\.json|\.\.\/out\/version\.json/);
    assert.match(read('founder-os_frontend/next.config.ts'), /NEXT_PUBLIC_BUILD_ID/);
    assert.match(appVersion, /CURRENT_BUILD_ID/);
    assert.match(appVersion, /\/api\/app-version/);
  });

  it('Pages Function serves app-version from this deployment with no-store', () => {
    assert.match(proxy, /url\.pathname === '\/api\/app-version'/);
    assert.match(proxy, /env\.ASSETS\.fetch/);
    assert.match(proxy, /Cache-Control', 'no-store'/);
    assert.match(proxy, /x-fos-proxy-secret/);
  });

  it('cache headers keep hashed assets immutable and HTML/version fresh', () => {
    assert.match(headers, /\/_next\/static\/\*\s*\n\s*Cache-Control: public, max-age=31536000, immutable/);
    assert.match(headers, /\/version\.json\s*\n\s*Cache-Control: no-store/);
    assert.match(headers, /\/\s*\n\s*Cache-Control: no-cache/);
  });
});

describe('service worker + client update manager', () => {
  it('SW waits for SKIP_WAITING, retains old caches, and never caches HTML as JS', () => {
    assert.match(postbuild, /addEventListener\('message'/);
    assert.match(postbuild, /SKIP_WAITING/);
    assert.doesNotMatch(postbuild, /cache\.addAll\(PRECACHE\)\)\.then\(\(\) => self\.skipWaiting\(\)\)/);
    assert.match(postbuild, /MAX_CACHE_AGE_MS/);
    assert.match(postbuild, /cacheableAsset/);
    assert.match(postbuild, /text\/html/);
    assert.match(postbuild, /url\.pathname === '\/version\.json'/);
  });

  it('PwaRegister only registers the worker (no reload on controllerchange)', () => {
    assert.match(pwa, /serviceWorker/);
    assert.doesNotMatch(pwa, /\.reload\(/);
    assert.doesNotMatch(pwa, /addEventListener\(["']controllerchange/);
  });

  it('update manager polls, protects dirty/in-flight work, and gates auto reloads', () => {
    assert.match(updater, /POLL_MS = 60_000/);
    assert.match(updater, /IDLE_MS = 10 \* 60_000/);
    assert.match(updater, /beforeunload/);
    assert.match(updater, /setUnsavedWork/);
    assert.match(updater, /MUTATING = new Set\(\['POST', 'PUT', 'PATCH', 'DELETE'\]\)/);
    assert.match(updater, /document\.hidden/);
    assert.match(updater, /applyUpdate\(true\)/);
    assert.match(updater, /SKIP_WAITING/);
    assert.match(updater, /unhandledrejection/);
    assert.match(banner, /Update now/);
    assert.match(banner, /Reload anyway/);
    assert.match(banner, /app-update/);
    assert.match(liveHook, /e\.type !== APP_UPDATE_EVENT/);
    assert.match(boundary, /isChunkErrorMessage/);
    assert.ok(exists('founder-os_frontend/src/hooks/useUnsavedWork.ts'));
    for (const f of [
      'founder-os_frontend/src/components/core-quote/QuoteEditDetails.tsx',
      'founder-os_frontend/src/crm/order-panel/EditDetails.tsx',
      'founder-os_frontend/src/components/core-quote/CreateQuoteDrawer.tsx',
      'founder-os_frontend/src/components/EnquiryModal.tsx',
      'founder-os_frontend/src/components/my-leave/LeaveApplyModal.tsx',
    ]) assert.match(read(f), /useUnsavedWork/, `${f} must register unsaved work`);
  });

  it('worker broadcasts the reserved app-update event behind requireSecret', () => {
    assert.match(live, /AppUpdate: "app-update"/);
    assert.match(appUpdateRoute, /requireSecret/);
    assert.match(appUpdateRoute, /broadcastLive\(c, LiveEvent\.AppUpdate/);
    assert.match(workerCtx, /'\/api\/internal\/'/);
    assert.match(workerCtx, /STAGING_PROXY_SECRET/);
    assert.match(workerCtx, /x-fos-proxy-secret/);
  });
});

describe('Actions release pipeline + staging clone', () => {
  it('release workflow builds once, clones staging DB, deploys staging then gated production', () => {
    assert.match(release, /push:\s*\n\s*branches: \[main\]/);
    assert.match(release, /environment: staging/);
    assert.match(release, /environment: production/);
    assert.match(release, /node scripts\/staging-clone\.mjs/);
    assert.match(release, /wrangler@4 deploy --env staging/);
    assert.match(release, /node scripts\/apply-migrations\.mjs --db waba-worker-staging/);
    assert.match(release, /node scripts\/apply-migrations\.mjs --db waba-worker/);
    assert.match(release, /node scripts\/verify-release\.mjs/);
    assert.match(release, /\/api\/internal\/app-update/);
    assert.match(release, /upload-artifact/);
  });

  it('staging is isolated and its DB clone keeps login tables but clears sessions', () => {
    assert.match(wrangler, /\[env\.staging\]/);
    assert.match(wrangler, /name = "founder-os-worker-staging"/);
    assert.match(wrangler, /database_name = "waba-worker-staging"/);
    assert.match(wrangler, /\[env\.staging\.triggers\]\s*\n\s*crons = \[\]/);
    assert.match(wrangler, /AUTH_PUBLIC_ORIGIN = "https:\/\/founder-os-frontend-staging\.pages\.dev"/);
    assert.match(stagingClone, /latest\.sql\.gz/);
    assert.match(stagingClone, /reorderDump/);
    assert.match(stagingClone, /auth_session/);
    assert.match(stagingClone, /applyPendingMigrations/);
    assert.match(stagingClone, /hlp_integration_instance/);
  });

  it('migration ledger applies only files newer than the baseline', () => {
    assert.match(applyMigrations, /_applied_migrations/);
    assert.match(applyMigrations, /ledger-baseline\.txt/);
    assert.match(applyMigrations, /DESTRUCTIVE/);
    const baseline = read('founder-os_backend/migrations/ledger-baseline.txt').trim().split('\n');
    assert.ok(baseline.length >= 250, `baseline has ${baseline.length} migrations`);
    assert.ok(baseline.at(-1).endsWith('.sql'));
  });

  it('rollback + staging refresh workflows exist and never auto-revert data', () => {
    assert.match(refresh, /workflow_run:/);
    assert.match(refresh, /node scripts\/staging-clone\.mjs/);
    assert.match(rollbackWf, /node scripts\/rollback-release\.mjs/);
    assert.match(rollback, /deployments\/\$\{deploymentId\}\/rollback/);
    assert.match(rollback, /wrangler@4/);
    assert.doesNotMatch(rollback, /wrangler['"]?,\s*['"]d1|d1 execute|d1 restore/i);
    assert.match(guardsWf, /Frontend typecheck/);
    assert.match(verifyRelease, /\/api\/app-version/);
    assert.match(verifyRelease, /accounts\.google\.com/);
  });
});
