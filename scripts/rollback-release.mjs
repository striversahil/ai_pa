#!/usr/bin/env node
// rollback-release.mjs — roll back a Pages deployment and/or Worker version.
// Never touches D1: schema migrations stay expand-only and data is restored
// via the documented time-travel/backup runbook, not by this script.
//
//   node scripts/rollback-release.mjs --env production [--pages-deployment <uuid>] [--worker-version <id>] [--dry-run]
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND = join(ROOT, 'founder-os_backend');
const CF_API = 'https://api.cloudflare.com/client/v4';
const PROJECTS = { production: 'founder-os-frontend', staging: 'founder-os-frontend-staging' };
const WORKERS = { production: 'founder-os-worker', staging: 'founder-os-worker-staging' };

function arg(flag, fallback = '') {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? (process.argv[i + 1] || fallback) : fallback;
}
const targetEnv = arg('--env', 'production');
const project = PROJECTS[targetEnv];
const workerName = WORKERS[targetEnv];
if (!project) throw new Error(`unknown --env ${targetEnv}`);
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
const dryRun = process.argv.includes('--dry-run');

async function cf(path, init = {}) {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(`Cloudflare API ${res.status}: ${JSON.stringify(body.errors || body).slice(0, 300)}`);
  }
  return body.result;
}

async function main() {
  let deploymentId = arg('--pages-deployment', '');
  if (deploymentId) {
    console.log(`rollback: Pages ${project} → ${deploymentId}${dryRun ? ' (dry-run)' : ''}`);
  } else {
    const list = await cf(`/accounts/${account}/pages/projects/${project}/deployments?per_page=10`);
    const prod = (list || []).filter((d) => d?.environment === 'production' || d?.production_branch);
    const previous = prod.slice(1).find((d) => d?.latest_stage?.status === 'success');
    if (!previous) throw new Error(`no previous successful Pages deployment found for ${project}`);
    deploymentId = previous.id;
    console.log(`rollback: found previous Pages deployment ${previous.short_id || previous.id} (${previous.created_on})`);
  }
  if (!dryRun) {
    await cf(`/accounts/${account}/pages/projects/${project}/deployments/${deploymentId}/rollback`, { method: 'POST' });
    console.log(`rollback: Pages production rolled back → ${deploymentId}`);
  }
  const workerVersion = arg('--worker-version', '');
  const message = arg('--message', `rollback ${new Date().toISOString()}`);
  const args = ['rollback'];
  if (workerVersion) args.push(workerVersion);
  args.push('--name', workerName, '--yes');
  if (targetEnv !== 'production') args.push('--env', targetEnv);
  if (dryRun) {
    console.log(`rollback: would run wrangler ${args.join(' ')} -m ${JSON.stringify(message)}`);
    return;
  }
  console.log(`rollback: rolling back Worker ${workerName}${workerVersion ? ` → ${workerVersion}` : ' to previous version'}…`);
  try {
    execFileSync('npx', ['--yes', 'wrangler@4', ...args, '-m', message], {
      cwd: BACKEND,
      stdio: 'inherit',
    });
  } catch (e) {
    console.error(`rollback: Worker rollback failed: ${String(e?.message || e)}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(`rollback: FAILED: ${String(e?.message || e).slice(0, 400)}`);
  process.exit(1);
});
