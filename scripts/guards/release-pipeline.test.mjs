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
const guardsWf = read('.github/workflows/guards.yml');
const applyMigrations = read('scripts/apply-migrations.mjs');
const stagingClone = read('scripts/staging-clone.mjs');
const verifyRelease = read('scripts/verify-release.mjs');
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
    assert.match(postbuild, /matchValidAsset/);
    assert.match(postbuild, /cache: 'no-store'/);
    assert.match(postbuild, /url\.pathname === '\/version\.json'/);
    assert.match(boundary, /applyUpdate\(true\)/);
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

describe('Deployment Manager cutover + staging clone', () => {
  it('legacy push release/rollback/refresh workflows are retired', () => {
    assert.equal(exists('.github/workflows/release.yml'), false);
    assert.equal(exists('.github/workflows/rollback.yml'), false);
    assert.equal(exists('.github/workflows/refresh-staging-db.yml'), false);
    assert.equal(exists('scripts/rollback-release.mjs'), false);
    assert.match(read('AGENTS.md'), /ai_pa-deployment-manager/);
    assert.match(read('architecture.md'), /ai_pa-deployment-manager/);
    assert.match(read('founder-os_frontend/scripts/postbuild.mjs'), /versionInfo/);
    assert.match(read('founder-os_backend/src/worker/routes/app-update.ts'), /AppUpdate/);
  });

  it('agents can never deploy Founder OS to production (web/** + android/** exempt)', () => {
    const agents = read('AGENTS.md');
    assert.match(agents, /agents: staging only; production is human-only/i);
    assert.match(agents, /Never deploy to production/);
    assert.match(agents, /anything under `web\/\*\*` and `android\/\*\*`.*without human approval/);
    assert.match(agents, /human owner/);
    assert.doesNotMatch(agents, /typed `production` confirmation/);
    assert.doesNotMatch(agents, /deploy every change|deploy \(backend first\)/i);
    const skill = read('.claude/skills/ai-pa-code-discipline/SKILL.md');
    assert.match(skill, /Staging only/i);
    assert.match(skill, /NEVER deploy\/trigger production|never trigger or perform a production deploy/i);
    assert.doesNotMatch(skill, /deploy every change/i);
    assert.match(read('architecture.md'), /AI agents must never deploy or promote to production/i);
    assert.match(read('founder-os_frontend/scripts/deploy.mjs'), /production deploys are human-only/);
    assert.match(read('scripts/apply-migrations.mjs'), /production DB migrations are human-only/);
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

  it('verify script + guards stay compatible with manager control workflows', () => {
    assert.match(guardsWf, /Frontend typecheck/);
    assert.match(verifyRelease, /\/api\/app-version/);
    assert.match(verifyRelease, /accounts\.google\.com/);
  });
});
