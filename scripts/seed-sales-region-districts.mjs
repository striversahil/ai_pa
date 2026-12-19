#!/usr/bin/env node
/**
 * seed-sales-region-districts.mjs — legacy initial-fill entry point.
 *
 * The old route + customer-vote seeding drifted from the India geography map
 * (e.g. Daman landed in R2). It is superseded by the geography-backed
 * reconciliation script, which is idempotent and keeps the existing travel order.
 *
 * Usage still mirrors the reconciliation script:
 *   node scripts/seed-sales-region-districts.mjs
 *   node scripts/seed-sales-region-districts.mjs --apply
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const result = spawnSync(
  process.execPath,
  [join(ROOT, 'scripts', 'reconcile-sales-region-districts.mjs'), ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
